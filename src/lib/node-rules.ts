import { db, getActiveNodesByParent } from './db';
import type { NodeType, NodeLevel, AnyNode, StoredNode } from '@/types';
import { MAX_NODES_HOME, MAX_NODES_SUBLEVEL, MAX_LEVEL_DEPTH } from '@/types';

// ============================================
// Validation Rules
// ============================================

/**
 * Prüft ob eine neue Node hinzugefügt werden kann
 */
export async function canAddNode(
  parentId: string | null,
  nodeType: NodeType
): Promise<{ allowed: boolean; reason?: string }> {
  // Add-Nodes werden nie in DB gespeichert
  if (nodeType === 'add') {
    return { allowed: false, reason: 'Add nodes are UI-only elements' };
  }

  // Level-Tiefe prüfen
  const level = await getNodeLevel(parentId);
  if (level > MAX_LEVEL_DEPTH) {
    return { 
      allowed: false, 
      reason: `Maximum depth of ${MAX_LEVEL_DEPTH} levels reached` 
    };
  }

  // Parent-Validierung
  if (parentId) {
    const parent = await db.nodes.get(parentId);
    if (!parent || parent.deletedAt) {
      return { allowed: false, reason: 'Parent node not found or deleted' };
    }
    if (parent.type !== 'group') {
      return { allowed: false, reason: 'Parent must be a group node' };
    }
  }

  // Anzahl der Geschwister prüfen (Add-Node abziehen!)
  const siblings = await getActiveNodesByParent(parentId);
  const maxNodes = parentId === null ? (MAX_NODES_HOME - 1) : (MAX_NODES_SUBLEVEL - 1);

  if (siblings.length >= maxNodes) {
    return { 
      allowed: false, 
      reason: `Maximum of ${maxNodes} nodes reached at this level` 
    };
  }

  return { allowed: true };
}

/**
 * Validiert ob eine Position gültig ist (keine Lücken!)
 */
export async function validateNodePosition(
  parentId: string | null,
  position: number
): Promise<boolean> {
  const siblings = await getActiveNodesByParent(parentId);

  // Position muss zwischen 0 und Anzahl der Nodes sein
  return position >= 0 && position <= siblings.length;
}

/**
 * Ordnet Positionen neu nach einer Änderung (garantiert lückenlos)
 */
export async function reorderPositions(
  parentId: string | null,
  fromPosition: number,
  toPosition: number
): Promise<void> {
  if (fromPosition === toPosition) return;

  await db.transaction('rw', db.nodes, async () => {
    const siblings = await getActiveNodesByParent(parentId);

    // Node die verschoben wird
    const movingNode = siblings.find(n => n.position === fromPosition);
    if (!movingNode) {
      throw new Error('Node to move not found');
    }

    // Neu ordnen
    if (fromPosition < toPosition) {
      // Nach unten verschieben
      for (const node of siblings) {
        if (node.position > fromPosition && node.position <= toPosition) {
          await db.nodes.update(node.id, {
            position: node.position - 1
          });
        }
      }
    } else {
      // Nach oben verschieben
      for (const node of siblings) {
        if (node.position >= toPosition && node.position < fromPosition) {
          await db.nodes.update(node.id, {
            position: node.position + 1
          });
        }
      }
    }

    // Moving Node an neue Position
    await db.nodes.update(movingNode.id, {
      position: toPosition,
      updatedAt: new Date()
    });
  });
}

/**
 * Prüft ob eine Node Children haben kann
 */
export function canHaveChildren(nodeType: NodeType): boolean {
  return nodeType === 'group';
}

/**
 * Prüft ob ein Parent gültig ist
 */
export async function isValidParent(
  nodeId: string | null
): Promise<boolean> {
  if (nodeId === null) return true; // Home level ist immer valid

  const node = await db.nodes.get(nodeId);
  return !!(node && !node.deletedAt && node.type === 'group');
}

/**
 * Berechnet das Level einer neuen Node
 */
export async function getNodeLevel(
  parentId: string | null
): Promise<NodeLevel> {
  if (parentId === null) return 0;

  const parent = await db.nodes.get(parentId);
  if (!parent) return 0;

  return Math.min(parent.level + 1, MAX_LEVEL_DEPTH) as NodeLevel;
}

/**
 * Holt alle verfügbaren Positionen für eine neue Node
 */
export async function getAvailablePositions(
  parentId: string | null
): Promise<number[]> {
  const siblings = await getActiveNodesByParent(parentId);
  const maxNodes = parentId === null ? (MAX_NODES_HOME - 1) : (MAX_NODES_SUBLEVEL - 1);

  if (siblings.length >= maxNodes) {
    return []; // Keine Positionen verfügbar
  }

  // Alle Positionen von 0 bis aktuelle Anzahl (für Einfügen am Ende)
  return Array.from({ length: siblings.length + 1 }, (_, i) => i);
}

/**
 * Prüft ob eine Node verschoben werden kann
 */
export async function canMoveNode(
  nodeId: string,
  newParentId: string | null
): Promise<{ allowed: boolean; reason?: string }> {
  const node = await db.nodes.get(nodeId);
  if (!node || node.deletedAt) {
    return { allowed: false, reason: 'Node not found or deleted' };
  }

  // Kann nicht in sich selbst verschoben werden
  if (nodeId === newParentId) {
    return { allowed: false, reason: 'Cannot move node into itself' };
  }

  // Kann nicht in eigene Kinder verschoben werden
  if (newParentId && await isDescendantOf(newParentId, nodeId)) {
    return { allowed: false, reason: 'Cannot move node into its own descendants' };
  }

  // Ziel-Parent validieren
  if (newParentId) {
    const valid = await isValidParent(newParentId);
    if (!valid) {
      return { allowed: false, reason: 'Target parent is not valid' };
    }
  }

  // Level-Tiefe prüfen
  const newLevel = await getNodeLevel(newParentId);
  if (newLevel > MAX_LEVEL_DEPTH) {
    return { allowed: false, reason: 'Would exceed maximum depth' };
  }

  // Platz im Ziel prüfen
  const targetSiblings = await getActiveNodesByParent(newParentId);
  const maxNodes = newParentId === null ? (MAX_NODES_HOME - 1) : (MAX_NODES_SUBLEVEL - 1);

  if (targetSiblings.length >= maxNodes) {
    return { allowed: false, reason: 'Target location is full' };
  }

  return { allowed: true };
}

/**
 * Prüft ob eine Node Nachfahre einer anderen ist
 */
async function isDescendantOf(
  nodeId: string,
  ancestorId: string
): Promise<boolean> {
  let currentId: string | null = nodeId;

  while (currentId) {
    const node = await db.nodes.get(currentId);
    if (!node) return false;

    if (node.parentId === ancestorId) return true;
    currentId = node.parentId;
  }

  return false;
}

/**
 * Validiert die gesamte Baumstruktur (für Debugging)
 */
export async function validateTreeIntegrity(): Promise<{
  valid: boolean;
  errors: string[];
}> {
  const errors: string[] = [];

  // Filter verwenden statt where().equals(null)
  const allNodes = await db.nodes
    .filter(node => node.deletedAt === null)
    .toArray();

  // Gruppiere nach Parent
  const nodesByParent = new Map<string | null, typeof allNodes>();
  for (const node of allNodes) {
    const key = node.parentId;
    if (!nodesByParent.has(key)) {
      nodesByParent.set(key, []);
    }
    nodesByParent.get(key)!.push(node);
  }

  // Prüfe jede Gruppe
  for (const [parentId, nodes] of nodesByParent) {
    // Sortiere nach Position
    nodes.sort((a, b) => a.position - b.position);

    // Prüfe auf Lücken
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].position !== i) {
        errors.push(
          `Position gap found: Node ${nodes[i].id} has position ${nodes[i].position} but should be ${i}`
        );
      }
    }

    // Prüfe maximale Anzahl (ohne Add-Node!)
    const maxAllowed = parentId === null ? (MAX_NODES_HOME - 1) : (MAX_NODES_SUBLEVEL - 1);
    if (nodes.length > maxAllowed) {
      errors.push(
        `Too many nodes under parent ${parentId}: ${nodes.length} > ${maxAllowed}`
      );
    }

    // Prüfe Level
    for (const node of nodes) {
      const parent = parentId ? await db.nodes.get(parentId) : null;
      const expectedLevel = parentId === null ? 0 : 
        (parent ? parent.level + 1 : 0);

      if (node.level !== expectedLevel) {
        errors.push(
          `Level mismatch: Node ${node.id} has level ${node.level} but should be ${expectedLevel}`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
