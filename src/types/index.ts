// ============================================
// Base Types & Enums
// ============================================

export type NodeType = 'task' | 'note' | 'list' | 'group' | 'add';
export type NodeLevel = 0 | 1 | 2 | 3 | 4;

// ============================================
// List Item Type (V2 Vorbereitung)
// ============================================

export interface ListItem {
  id: string;
  text: string;
  completed: boolean;
  createdAt: Date;
}

export interface ListContent {
  items: ListItem[];
  v2Note?: string; // Hinweis für zukünftige Features
}

// ============================================
// Base Node Interface
// ============================================

export interface BaseNode {
  id: string;
  parentId: string | null; // null = Home Level
  type: NodeType;
  level: NodeLevel;
  position: number; // 0-based, keine Lücken!
  title: string;
  createdAt: Date;
  updatedAt: Date; // Letzte Änderung
  lastUsed: Date; // Letzter Zugriff
  deletedAt: Date | null; // Soft-Delete
}

// ============================================
// Spezifische Node Types
// ============================================

export interface TaskNode extends BaseNode {
  type: 'task';
  completed: boolean;
  content?: string; // Optionale Notizen zur Aufgabe
}

export interface NoteNode extends BaseNode {
  type: 'note';
  content: string; // Markdown-Text
}

export interface ListNode extends BaseNode {
  type: 'list';
  content: ListContent;
  completed: boolean; // True wenn alle Items completed
}

export interface GroupNode extends BaseNode {
  type: 'group';
  childCount?: number; // Cache für Performance
}

export interface AddNode extends BaseNode {
  type: 'add';
  // Spezial-Node, wird nicht in DB gespeichert
  // Wird dynamisch in UI eingefügt
}

// ============================================
// Union Types & Helpers
// ============================================

export type AnyNode = TaskNode | NoteNode | ListNode | GroupNode | AddNode;
export type StoredNode = TaskNode | NoteNode | ListNode | GroupNode; // Ohne AddNode
export type NodeMap = Map<string, AnyNode>;

// ============================================
// Validation Constants
// ============================================

export const MAX_NODES_HOME = 6; // Inklusive Add-Node = 5 echte Nodes
export const MAX_NODES_SUBLEVEL = 10; // Inklusive Add-Node = 9 echte Nodes
export const MAX_LEVEL_DEPTH = 4;

// ============================================
// Helper Type Guards
// ============================================

export const isTaskNode = (node: AnyNode): node is TaskNode => 
  node.type === 'task';

export const isNoteNode = (node: AnyNode): node is NoteNode => 
  node.type === 'note';

export const isListNode = (node: AnyNode): node is ListNode => 
  node.type === 'list';

export const isGroupNode = (node: AnyNode): node is GroupNode => 
  node.type === 'group';

export const isAddNode = (node: AnyNode): node is AddNode => 
  node.type === 'add';

export const canHaveChildren = (node: AnyNode): boolean => 
  isGroupNode(node);

// ============================================
// Database Schema Type (für Dexie)
// ============================================

export interface DBNode {
  id?: string; // Optional für auto-generation
  parentId: string | null;
  type: NodeType;
  level: number;
  position: number;
  title: string;
  content?: any; // Flexibel für verschiedene Node-Types
  completed?: boolean;
  childCount?: number;
  createdAt: Date;
  updatedAt: Date;
  lastUsed: Date;
  deletedAt: Date | null;
}
