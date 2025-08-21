import { v4 as uuidv4 } from 'uuid';
import type { 
  AnyNode, 
  StoredNode, 
  TaskNode, 
  ListNode,
  NodeType,
  NodeLevel,
  AddNode,
  DBNode
} from '@/types';
import { MAX_NODES_HOME, MAX_NODES_SUBLEVEL } from '@/types';
import { db } from './db';

// ============================================
// ID & Position Utilities
// ============================================

/**
 * Generiert eine neue UUID für Nodes
 */
export function generateNodeId(): string {
  return uuidv4();
}

/**
 * Sortiert Nodes nach Position
 */
export function sortNodesByPosition<T extends { position: number }>(
  nodes: T[]
): T[] {
  return [...nodes].sort((a, b) => a.position - b.position);
}

/**
 * Berechnet die nächste freie Position (immer am Ende, lückenlos)
 */
export function calculateNextPosition(nodes: { position: number }[]): number {
  return nodes.length;
}

// ============================================
// Node Path & Navigation
// ============================================

/**
 * Holt den kompletten Pfad einer Node (von Root bis Node)
 */
export async function getNodePath(nodeId: string): Promise<StoredNode[]> {
  const path: StoredNode[] = [];
  let currentId: string | null = nodeId;

  while (currentId) {
    const node = await db.nodes.get(currentId);
    if (!node || node.deletedAt) break;

    path.unshift(node as StoredNode);
    currentId = node.parentId;
  }

  return path;
}

/**
 * Generiert Breadcrumb-Text aus Node-Path
 */
export async function getBreadcrumbs(nodeId: string): Promise<string> {
  const path = await getNodePath(nodeId);
  return path.map(node => node.title).join(' > ');
}

// ============================================
// Completion Status
// ============================================

/**
 * Prüft ob eine Node als "erledigt" gilt
 */
export function isNodeCompleted(node: AnyNode): boolean {
  switch (node.type) {
    case 'task':
      return (node as TaskNode).completed;
    case 'list':
      const list = node as ListNode;
      return list.content.items.length > 0 && 
             list.content.items.every(item => item.completed);
    default:
      return false;
  }
}

/**
 * Berechnet den Fortschritt einer Liste (0-100%)
 */
export function calculateListProgress(list: ListNode): number {
  if (list.content.items.length === 0) return 0;

  const completed = list.content.items.filter(item => item.completed).length;
  return Math.round((completed / list.content.items.length) * 100);
}

/**
 * Zählt erledigte vs. offene Tasks in einem Subtree
 */
export async function countTasksInSubtree(
  nodeId: string
): Promise<{ total: number; completed: number }> {
  let total = 0;
  let completed = 0;

  async function traverse(id: string) {
    const node = await db.nodes.get(id);
    if (!node || node.deletedAt) return;

    if (node.type === 'task') {
      total++;
      // Expliziter Type-Check
      if (node.completed === true) {
        completed++;
      }
    }

    // Rekursiv für Kinder - GEFIXT!
    const children = await db.nodes
      .where('parentId')
      .equals(id)
      .filter(child => child.deletedAt === null)
      .toArray();

    for (const child of children) {
      if (child.id) {  // Expliziter Check
        await traverse(child.id);
      }
    }
  }

  await traverse(nodeId);
  return { total, completed };
}

// ============================================
// Position Management
// ============================================

/**
 * Stellt sicher, dass Positions lückenlos sind
 */
export async function compactPositions(parentId: string | null): Promise<void> {
  await db.transaction('rw', db.nodes, async () => {
    // Spezialbehandlung für Home Level (parentId === null)
    let siblings;

    if (parentId === null) {
      siblings = await db.nodes
        .filter(node => node.parentId === null && node.deletedAt === null)
        .sortBy('position');
    } else {
      siblings = await db.nodes
        .where('parentId')
        .equals(parentId)
        .filter(node => node.deletedAt === null)
        .sortBy('position');
    }

    // Neu durchnummerieren (0, 1, 2, ...)
    for (let i = 0; i < siblings.length; i++) {
      if (siblings[i].position !== i) {
        await db.nodes.update(siblings[i].id!, {
          position: i
        });
      }
    }
  });
}

// ============================================
// UI Helper
// ============================================

/**
 * Erstellt eine virtuelle Add-Node für die UI
 */
export function createAddNode(
  parentId: string | null,
  level: NodeLevel,
  position: number
): AddNode {
  return {
    id: `add-${parentId || 'home'}`,
    parentId,
    type: 'add',
    level,
    position,
    title: 'Hinzufügen',
    createdAt: new Date(),
    updatedAt: new Date(),
    lastUsed: new Date(),
    deletedAt: null
  };
}

/**
 * Fügt Add-Node zu einer Node-Liste hinzu (für UI)
 */
export function insertAddNode(
  nodes: StoredNode[],
  parentId: string | null,
  level: NodeLevel
): AnyNode[] {
  const result: AnyNode[] = [...nodes];
  const maxNodes = parentId === null ? (MAX_NODES_HOME - 1) : (MAX_NODES_SUBLEVEL - 1);

  // Nur hinzufügen wenn noch Platz ist
  if (nodes.length < maxNodes) {
    const addNode = createAddNode(parentId, level, nodes.length);
    result.push(addNode);
  }

  return result;
}

// ============================================
// Formatting & Display
// ============================================

/**
 * Formatiert Node-Titel für Anzeige (mit Truncation)
 */
export function formatNodeTitle(title: string, maxLength: number = 20): string {
  if (title.length <= maxLength) return title;
  return title.substring(0, maxLength - 3) + '...';
}

/**
 * Generiert Emoji basierend auf Node-Type
 */
export function getNodeEmoji(type: NodeType): string {
  const emojiMap: Record<NodeType, string> = {
    task: '✓',
    note: '📝',
    list: '📋',
    group: '📁',
    add: '➕'
  };
  return emojiMap[type];
}

/**
 * Formatiert Datum relativ ("vor 5 Minuten", "gestern", etc.)
 */
export function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} Minute${minutes !== 1 ? 'n' : ''}`;
  if (hours < 24) return `vor ${hours} Stunde${hours !== 1 ? 'n' : ''}`;
  if (days < 7) return `vor ${days} Tag${days !== 1 ? 'en' : ''}`;
  if (days < 30) return `vor ${Math.floor(days / 7)} Woche${Math.floor(days / 7) !== 1 ? 'n' : ''}`;

  return date.toLocaleDateString('de-DE');
}

// ============================================
// Validation Helpers
// ============================================

/**
 * Validiert einen Node-Titel
 */
export function validateNodeTitle(title: string): {
  valid: boolean;
  error?: string;
} {
  if (!title || title.trim().length === 0) {
    return { valid: false, error: 'Titel darf nicht leer sein' };
  }
  if (title.length > 100) {
    return { valid: false, error: 'Titel darf maximal 100 Zeichen lang sein' };
  }
  return { valid: true };
}

/**
 * Sanitized Markdown-Content (Basic)
 */
export function sanitizeContent(content: string): string {
  // Basis-Sanitization für V1
  return content
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
}

// ============================================
// Statistics & Analytics
// ============================================

/**
 * Sammelt Statistiken über die Node-Struktur
 */
export async function getNodeStatistics(): Promise<{
  totalNodes: number;
  nodesByType: Record<NodeType, number>;
  nodesByLevel: Record<number, number>;
  deletedNodes: number;
  averageDepth: number;
}> {
  const allNodes = await db.nodes.toArray();
  const activeNodes = allNodes.filter(n => !n.deletedAt);
  const deletedNodes = allNodes.filter(n => n.deletedAt);

  const nodesByType: Record<string, number> = {};
  const nodesByLevel: Record<number, number> = {};
  let totalDepth = 0;

  for (const node of activeNodes) {
    // By Type
    nodesByType[node.type] = (nodesByType[node.type] || 0) + 1;

    // By Level
    nodesByLevel[node.level] = (nodesByLevel[node.level] || 0) + 1;

    // Depth
    totalDepth += node.level;
  }

  return {
    totalNodes: activeNodes.length,
    nodesByType: nodesByType as Record<NodeType, number>,
    nodesByLevel,
    deletedNodes: deletedNodes.length,
    averageDepth: activeNodes.length > 0 ? totalDepth / activeNodes.length : 0
  };
}
