import Dexie from 'dexie';
import type { Table } from 'dexie';
import { v4 as uuidv4 } from 'uuid';
import type { 
  DBNode, 
  StoredNode, 
  NodeType, 
  NodeLevel,
  ListContent 
} from '@/types';
import { canAddNode, canMoveNode } from './node-rules';

// ============================================
// Database Class Definition
// ============================================

class NodeDatabase extends Dexie {
  nodes!: Table<DBNode>;

  constructor() {
    super('NodeAppDB');

    this.version(1).stores({
      // Indizes für effiziente Queries
      nodes: 'id, parentId, level, type, lastUsed, deletedAt, updatedAt, position'
    });
  }
}

// Singleton Instance
export const db = new NodeDatabase();

// ============================================
// CRUD Operations
// ============================================

/**
 * Erstellt eine neue Node und updated den Parent
 */
export async function createNode(
  parentId: string | null,
  type: NodeType,
  title: string,
  content?: any
): Promise<string> {
  const now = new Date();
  const nodeId = uuidv4();

  // Level bestimmen
  let level: NodeLevel = 0;
  if (parentId) {
    const parent = await db.nodes.get(parentId);
    if (!parent || parent.deletedAt) {
      throw new Error('Parent node not found or deleted');
    }
    level = Math.min(parent.level + 1, 4) as NodeLevel;
  }

  // Position berechnen (lückenlos!)
  const position = await getNextPosition(parentId);

  // Node erstellen
  const node: DBNode = {
    id: nodeId,
    parentId,
    type,
    level,
    position,
    title,
    content: content || (type === 'list' ? { items: [], v2Note: 'ToDo Items kommen in V2' } : ''),
    completed: type === 'task' || type === 'list' ? false : undefined,
    createdAt: now,
    updatedAt: now,
    lastUsed: now,
    deletedAt: null
  };

  await db.transaction('rw', db.nodes, async () => {
    await db.nodes.add(node);

    // Parent updatedAt aktualisieren
    if (parentId) {
      await updateParentTimestamp(parentId);
    }
  });

  return nodeId;
}

/**
 * Aktualisiert eine existierende Node
 */
export async function updateNode(
  nodeId: string, 
  updates: Partial<DBNode>
): Promise<void> {
  const now = new Date();

  await db.transaction('rw', db.nodes, async () => {
    const node = await db.nodes.get(nodeId);
    if (!node || node.deletedAt) {
      throw new Error('Node not found or deleted');
    }

    // Update mit neuem Timestamp
    await db.nodes.update(nodeId, {
      ...updates,
      updatedAt: now
    });

    // Parent updatedAt aktualisieren wenn es eine Task oder List ist
    if (node.parentId && (node.type === 'task' || node.type === 'list')) {
      await updateParentTimestamp(node.parentId);
    }
  });
}

/**
 * Soft-Delete einer Node
 */
export async function softDeleteNode(nodeId: string): Promise<void> {
  const now = new Date();

  await db.transaction('rw', db.nodes, async () => {
    const node = await db.nodes.get(nodeId);
    if (!node) {
      throw new Error('Node not found');
    }

    // Node als gelöscht markieren
    await db.nodes.update(nodeId, {
      deletedAt: now,
      updatedAt: now
    });

    // Kinder auch löschen (rekursiv)
    const children = await db.nodes
      .where('parentId')
      .equals(nodeId)
      .filter(child => child.deletedAt === null)
      .toArray();

    for (const child of children) {
      if (child.id) {
        await softDeleteNode(child.id);
      }
    }

    // Positions der Geschwister neu ordnen (lückenlos!)
    await reorderPositionsAfterDelete(node.parentId, node.position);

    // Parent updatedAt aktualisieren
    if (node.parentId) {
      await updateParentTimestamp(node.parentId);
    }
  });
}

/**
 * Node wiederherstellen (Undo Delete)
 */
export async function restoreNode(nodeId: string): Promise<void> {
  const now = new Date();

  await db.transaction('rw', db.nodes, async () => {
    const node = await db.nodes.get(nodeId);
    if (!node || !node.deletedAt) {
      throw new Error('Node not found or not deleted');
    }

    // Position am Ende einfügen
    const newPosition = await getNextPosition(node.parentId);

    // Node wiederherstellen
    await db.nodes.update(nodeId, {
      deletedAt: null,
      position: newPosition,
      updatedAt: now
    });

    // Parent updatedAt aktualisieren
    if (node.parentId) {
      await updateParentTimestamp(node.parentId);
    }
  });
}

/**
 * Holt alle aktiven Nodes eines Parents
 */
export async function getActiveNodesByParent(
  parentId: string | null
): Promise<StoredNode[]> {
  // Spezialbehandlung für Home Level (parentId === null)
  if (parentId === null) {
    const allNodes = await db.nodes
      .filter(node => node.parentId === null && node.deletedAt === null)
      .sortBy('position');
    return allNodes as StoredNode[];
  }

  // Normale Query für Nodes mit Parent
  const nodes = await db.nodes
    .where('parentId')
    .equals(parentId)
    .filter(node => node.deletedAt === null)
    .sortBy('position');

  return nodes as StoredNode[];
}

/**
 * Holt die zuletzt verwendeten Nodes (für Recent-Bar)
 */
export async function getRecentNodes(limit: number = 4): Promise<StoredNode[]> {
  // Filter verwenden statt where().equals(null)
  const nodes = await db.nodes
    .filter(node => node.deletedAt === null)
    .toArray();

  // Manuell nach lastUsed sortieren (neueste zuerst)
  nodes.sort((a, b) => {
    const timeA = a.lastUsed ? new Date(a.lastUsed).getTime() : 0;
    const timeB = b.lastUsed ? new Date(b.lastUsed).getTime() : 0;
    return timeB - timeA; // Absteigende Sortierung (neueste zuerst)
  });

  // Nur die gewünschte Anzahl zurückgeben
  return nodes.slice(0, limit) as StoredNode[];
}

/**
 * Markiert eine Node als "verwendet"
 */
export async function markNodeAsUsed(nodeId: string): Promise<void> {
  await db.nodes.update(nodeId, {
    lastUsed: new Date()
  });
}

// ============================================
// Move & Reorder Operations 🆕
// ============================================

/**
 * Verschiebt eine Node zu einem neuen Parent
 */
export async function moveNode(
  nodeId: string,
  newParentId: string | null,
  newPosition?: number
): Promise<void> {
  await db.transaction('rw', db.nodes, async () => {
    const node = await db.nodes.get(nodeId);
    if (!node || node.deletedAt) {
      throw new Error('Node not found or deleted');
    }

    // Validierung über node-rules
    const canMove = await canMoveNode(nodeId, newParentId);
    if (!canMove) {
      throw new Error('Cannot move node');
    }

    const oldParentId = node.parentId;
    const oldPosition = node.position;

    // Neues Level berechnen
    let newLevel: NodeLevel = 0;
    if (newParentId) {
      const newParent = await db.nodes.get(newParentId);
      if (!newParent || newParent.deletedAt) {
        throw new Error('New parent not found or deleted');
      }
      newLevel = Math.min(newParent.level + 1, 4) as NodeLevel;
    }

    // Position bestimmen
    const targetPosition = newPosition ?? await getNextPosition(newParentId);

    // Wenn im selben Parent verschoben wird
    if (oldParentId === newParentId) {
      await reorderNode(nodeId, targetPosition);
      return;
    }

    // 1. Lücke im alten Parent schließen
    await reorderPositionsAfterDelete(oldParentId, oldPosition);

    // 2. Platz im neuen Parent machen
    await makeSpaceForPosition(newParentId, targetPosition);

    // 3. Node verschieben
    await db.nodes.update(nodeId, {
      parentId: newParentId,
      level: newLevel,
      position: targetPosition,
      updatedAt: new Date()
    });

    // 4. Level aller Kinder rekursiv updaten
    await updateChildrenLevels(nodeId, newLevel);

    // 5. Timestamps updaten
    if (oldParentId) {
      await updateParentTimestamp(oldParentId);
    }
    if (newParentId) {
      await updateParentTimestamp(newParentId);
    }
  });
}

/**
 * Ändert die Position einer Node innerhalb des gleichen Parents
 */
export async function reorderNode(
  nodeId: string,
  newPosition: number
): Promise<void> {
  await db.transaction('rw', db.nodes, async () => {
    const node = await db.nodes.get(nodeId);
    if (!node || node.deletedAt) {
      throw new Error('Node not found or deleted');
    }

    const oldPosition = node.position;
    if (oldPosition === newPosition) return;

    // Siblings holen
    let siblings: DBNode[];
    if (node.parentId === null) {
      siblings = await db.nodes
        .filter(n => n.parentId === null && n.deletedAt === null && n.id !== nodeId)
        .sortBy('position');
    } else {
      siblings = await db.nodes
        .where('parentId')
        .equals(node.parentId)
        .filter(n => n.deletedAt === null && n.id !== nodeId)
        .sortBy('position');
    }

    // Positions anpassen
    if (newPosition < oldPosition) {
      // Nach oben verschieben
      for (const sibling of siblings) {
        if (sibling.position >= newPosition && sibling.position < oldPosition) {
          await db.nodes.update(sibling.id!, {
            position: sibling.position + 1
          });
        }
      }
    } else {
      // Nach unten verschieben
      for (const sibling of siblings) {
        if (sibling.position > oldPosition && sibling.position <= newPosition) {
          await db.nodes.update(sibling.id!, {
            position: sibling.position - 1
          });
        }
      }
    }

    // Node selbst verschieben
    await db.nodes.update(nodeId, {
      position: newPosition,
      updatedAt: new Date()
    });

    // Parent updaten
    if (node.parentId) {
      await updateParentTimestamp(node.parentId);
    }
  });
}

// ============================================
// Test Data Generator 🆕
// ============================================

/**
 * Erstellt Test-Daten für Development
 */
export async function createTestData(): Promise<void> {
  console.log('🔨 Creating test data...');

  // Clear existing data
  await clearDatabase();

  // Home Level Nodes
  const projectId = await createNode(null, 'group', '🚀 Mein erstes Projekt', 
    'Ein spannendes Projekt mit vielen Aufgaben');

  const areaId = await createNode(null, 'group', '📚 Lernen', 
    'Alles rund um Weiterbildung und Kurse');

  const resourceId = await createNode(null, 'group', '💡 Ideen-Sammlung', 
    'Kreative Einfälle und Inspirationen');

  // Projekt Sub-Nodes
  const taskId1 = await createNode(projectId, 'task', 'Konzept erstellen', 
    'Grundlegende Struktur und Ziele definieren');

  const taskId2 = await createNode(projectId, 'task', 'Design entwerfen', 
    'Mockups und Wireframes erstellen');

  const listId = await createNode(projectId, 'list', 'Einkaufsliste', {
    items: [],
    v2Note: 'List Items kommen in V2'
  });

  // Area Sub-Nodes
  const courseProject = await createNode(areaId, 'task', '🎓 React Kurs', 
    'Advanced React Patterns lernen');

  const noteId = await createNode(areaId, 'note', 'Wichtige Konzepte', 
    '## Hooks\n- useState\n- useEffect\n- useContext\n\n## Performance\n- React.memo\n- useMemo\n- useCallback');

  // Nested Tasks im Kurs-Projekt
  await createNode(courseProject, 'task', 'Videos anschauen', 'Kapitel 1-5 durcharbeiten');
  await createNode(courseProject, 'task', 'Übungen machen', 'Praktische Aufgaben lösen');

  // Resource Sub-Nodes
  await createNode(resourceId, 'note', 'App-Ideen', 
    '- Habit Tracker\n- Expense Manager\n- Recipe Collection\n- Workout Planner');

  await createNode(resourceId, 'note', 'Tech Stack Research', 
    '## Frontend\n- React + TypeScript\n- Tailwind CSS\n- Zustand\n\n## Backend\n- Supabase\n- Prisma\n- tRPC');

  // Ein paar Tasks als erledigt markieren
  await updateNode(taskId1, { completed: true });

  // Recent Nodes simulieren
  await markNodeAsUsed(projectId);
  await new Promise(r => setTimeout(r, 100));
  await markNodeAsUsed(noteId);
  await new Promise(r => setTimeout(r, 100));
  await markNodeAsUsed(courseProject);

  console.log('✅ Test data created successfully!');
}

// ============================================
// Export/Import (V2 Placeholder) 🆕
// ============================================

/**
 * Exportiert die gesamte Datenbank als JSON
 * @returns JSON String für Backup/Export
 */
export async function exportDatabase(): Promise<string> {
  // TODO V2: Implementierung
  console.log('📦 Export feature coming in V2');

  const allNodes = await db.nodes.toArray();
  const exportData = {
    version: '1.0.0',
    exportDate: new Date().toISOString(),
    nodes: allNodes,
    metadata: {
      totalNodes: allNodes.length,
      activeNodes: allNodes.filter(n => !n.deletedAt).length
    }
  };

  return JSON.stringify(exportData, null, 2);
}

/**
 * Importiert Daten aus einem JSON Export
 * @param jsonData - JSON String vom Export
 */
export async function importDatabase(jsonData: string): Promise<void> {
  // TODO V2: Implementierung mit Validierung, Merge-Strategien, etc.
  console.log('📥 Import feature coming in V2');

  try {
    const data = JSON.parse(jsonData);
    console.log(`Would import ${data.metadata?.totalNodes || 0} nodes`);
    // V2: Hier würde der echte Import stattfinden
  } catch (error) {
    console.error('Import error:', error);
    throw new Error('Invalid import data');
  }
}

// ============================================
// Helper Functions
// ============================================

/**
 * Berechnet die nächste Position (lückenlos!)
 */
async function getNextPosition(parentId: string | null): Promise<number> {
  // Spezialbehandlung für Home Level
  if (parentId === null) {
    const siblings = await db.nodes
      .filter(node => node.parentId === null && node.deletedAt === null)
      .toArray();
    return siblings.length;
  }

  // Normale Query für Nodes mit Parent
  const siblings = await db.nodes
    .where('parentId')
    .equals(parentId)
    .filter(node => node.deletedAt === null)
    .toArray();

  return siblings.length;
}

/**
 * Schließt Lücken nach dem Löschen
 */
async function reorderPositionsAfterDelete(
  parentId: string | null, 
  deletedPosition: number
): Promise<void> {
  // Spezialbehandlung für Home Level
  if (parentId === null) {
    const siblings = await db.nodes
      .filter(node => 
        node.parentId === null && 
        node.deletedAt === null && 
        node.position > deletedPosition
      )
      .toArray();

    for (const sibling of siblings) {
      if (sibling.id) {
        await db.nodes.update(sibling.id, {
          position: sibling.position - 1
        });
      }
    }
    return;
  }

  // Normale Query für Nodes mit Parent
  const siblings = await db.nodes
    .where('parentId')
    .equals(parentId)
    .filter(node => node.deletedAt === null && node.position > deletedPosition)
    .toArray();

  for (const sibling of siblings) {
    if (sibling.id) {
      await db.nodes.update(sibling.id, {
        position: sibling.position - 1
      });
    }
  }
}

/**
 * Macht Platz für eine neue Position
 */
async function makeSpaceForPosition(
  parentId: string | null,
  position: number
): Promise<void> {
  // Spezialbehandlung für Home Level
  if (parentId === null) {
    const siblings = await db.nodes
      .filter(node => 
        node.parentId === null && 
        node.deletedAt === null && 
        node.position >= position
      )
      .toArray();

    for (const sibling of siblings) {
      if (sibling.id) {
        await db.nodes.update(sibling.id, {
          position: sibling.position + 1
        });
      }
    }
    return;
  }

  // Normale Query
  const siblings = await db.nodes
    .where('parentId')
    .equals(parentId)
    .filter(node => node.deletedAt === null && node.position >= position)
    .toArray();

  for (const sibling of siblings) {
    if (sibling.id) {
      await db.nodes.update(sibling.id, {
        position: sibling.position + 1
      });
    }
  }
}

/**
 * Updated Level aller Kinder rekursiv
 */
async function updateChildrenLevels(
  parentId: string,
  parentLevel: NodeLevel
): Promise<void> {
  const children = await db.nodes
    .where('parentId')
    .equals(parentId)
    .filter(node => node.deletedAt === null)
    .toArray();

  const newChildLevel = Math.min(parentLevel + 1, 4) as NodeLevel;

  for (const child of children) {
    if (child.id) {
      await db.nodes.update(child.id, {
        level: newChildLevel
      });

      // Rekursiv für Kindeskinder
      await updateChildrenLevels(child.id, newChildLevel);
    }
  }
}

/**
 * Aktualisiert den Parent Timestamp (rekursiv)
 */
async function updateParentTimestamp(parentId: string): Promise<void> {
  const now = new Date();
  const parent = await db.nodes.get(parentId);

  if (parent && !parent.deletedAt) {
    await db.nodes.update(parentId, {
      updatedAt: now
    });

    // Rekursiv nach oben
    if (parent.parentId) {
      await updateParentTimestamp(parent.parentId);
    }
  }
}

/**
 * Löscht alte Soft-Deleted Nodes permanent (Cleanup)
 */
export async function permanentlyDeleteOldNodes(daysOld: number = 30): Promise<void> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysOld);

  await db.nodes
    .where('deletedAt')
    .below(cutoffDate)
    .delete();
}

// ============================================
// Database Initialization
// ============================================

/**
 * Initialisiert die Datenbank (wird beim App-Start aufgerufen)
 */
export async function initDatabase(): Promise<void> {
  try {
    await db.open();
    console.log('✅ Database initialized successfully');
  } catch (error) {
    console.error('❌ Failed to initialize database:', error);
    throw error;
  }
}

/**
 * Löscht alle Daten (für Development/Testing)
 */
export async function clearDatabase(): Promise<void> {
  await db.nodes.clear();
  console.log('🗑️ Database cleared');
}
