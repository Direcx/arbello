import { db, createNode, initDatabase, clearDatabase } from '@/lib/db';
import type { ListContent } from '@/types';

// ============================================
// Mock Data Templates
// ============================================

const mockListContent: ListContent = {
  items: [
    {
      id: 'mock-item-1',
      text: '🚧 V2 Feature: Echte ToDo Items kommen hier',
      completed: false,
      createdAt: new Date()
    }
  ],
  v2Note: 'In Version 2 werden hier interaktive ToDo-Listen implementiert'
};

const mockNoteContent = `# Beispiel Notiz

Dies ist eine **Markdown** Notiz mit:
- Aufzählungen
- *Kursivem* Text
- Und mehr...

> V2 wird erweiterte Markdown Features unterstützen`;

// ============================================
// Generator Functions
// ============================================

/**
 * Generiert eine realistische Beispiel-Struktur
 */
export async function generateMockTree(): Promise<void> {
  console.log('🌱 Generating mock data...');

  try {
    // Home Level - Hauptgruppen
    const arbeitId = await createNode(null, 'group', 'Arbeit');
    const privatId = await createNode(null, 'group', 'Privat');
    const ideenId = await createNode(null, 'note', 'Ideen', mockNoteContent);
    const quickTaskId = await createNode(null, 'task', 'Beispiel-Aufgabe');

    // Arbeit → Unterebene
    const projektId = await createNode(arbeitId, 'list', 'Projekt Alpha', mockListContent);
    const meetingId = await createNode(arbeitId, 'note', 'Meeting Notes', 
      'Notizen vom letzten Meeting:\n- Punkt 1\n- Punkt 2');
    const emailId = await createNode(arbeitId, 'task', 'Email an Chef schreiben');
    const teamId = await createNode(arbeitId, 'group', 'Team Dokumente');

    // Team Dokumente → Noch eine Ebene
    await createNode(teamId, 'note', 'Onboarding Guide', 'Willkommen im Team!');
    await createNode(teamId, 'list', 'Team TODOs', mockListContent);

    // Privat → Unterebene
    const einkaufId = await createNode(privatId, 'list', 'Einkaufsliste', {
      items: [
        { id: '1', text: 'Milch (V2: ✓ abhakbar)', completed: false, createdAt: new Date() },
        { id: '2', text: 'Brot (V2: ✓ abhakbar)', completed: false, createdAt: new Date() },
        { id: '3', text: 'Käse (V2: ✓ abhakbar)', completed: true, createdAt: new Date() }
      ],
      v2Note: 'Drag & Drop kommt in V2'
    });

    const urlaubId = await createNode(privatId, 'group', 'Urlaub planen');

    // Urlaub → Unterebene (Level 2)
    await createNode(urlaubId, 'task', 'Hotels recherchieren');
    await createNode(urlaubId, 'task', 'Flüge buchen');
    await createNode(urlaubId, 'note', 'Reiseziele', 
      '## Mögliche Ziele:\n1. Italien\n2. Spanien\n3. Griechenland');
    const checklisteId = await createNode(urlaubId, 'group', 'Packlisten');

    // Packlisten → Level 3
    await createNode(checklisteId, 'list', 'Kleidung', mockListContent);
    await createNode(checklisteId, 'list', 'Technik', mockListContent);
    await createNode(checklisteId, 'task', 'Reisepass prüfen');

    console.log('✅ Mock data generated successfully!');

  } catch (error) {
    console.error('❌ Error generating mock data:', error);
    throw error;
  }
}

/**
 * Löscht alle Daten und generiert neue Mock-Daten
 */
export async function clearAndSeedDatabase(): Promise<void> {
  console.log('🗑️ Clearing database...');
  await clearDatabase();

  console.log('🌱 Seeding with mock data...');
  await generateMockTree();

  console.log('✅ Database reset and seeded!');
}

/**
 * Generiert zufälligen Content für Tests
 */
export function generateRandomContent(type: 'note' | 'list'): any {
  if (type === 'note') {
    const templates = [
      'Dies ist eine zufällige Notiz',
      '# Überschrift\n\nMit etwas Text darunter',
      '- Punkt 1\n- Punkt 2\n- Punkt 3',
      'TODO: Hier könnte Ihre Notiz stehen'
    ];
    return templates[Math.floor(Math.random() * templates.length)];
  }

  if (type === 'list') {
    const itemCount = Math.floor(Math.random() * 5) + 1;
    return {
      items: Array.from({ length: itemCount }, (_, i) => ({
        id: `random-${i}`,
        text: `Aufgabe ${i + 1} (V2 Feature)`,
        completed: Math.random() > 0.5,
        createdAt: new Date()
      })),
      v2Note: 'Interaktive Listen kommen in V2'
    };
  }

  return '';
}

/**
 * Generiert Stress-Test Daten (viele Nodes)
 */
export async function generateStressTestData(): Promise<void> {
  console.log('🔥 Generating stress test data...');

  // 5 Hauptgruppen (Home Level)
  for (let i = 0; i < 5; i++) {
    const groupId = await createNode(null, 'group', `Hauptgruppe ${i + 1}`);

    // 9 Nodes pro Gruppe
    for (let j = 0; j < 9; j++) {
      const types: Array<'task' | 'note' | 'list' | 'group'> = ['task', 'note', 'list', 'group'];
      const type = types[Math.floor(Math.random() * types.length)];

      if (type === 'group') {
        const subGroupId = await createNode(groupId, type, `Untergruppe ${i}-${j}`);

        // Ein paar Nodes in der Untergruppe
        for (let k = 0; k < 3; k++) {
          await createNode(subGroupId, 'task', `Aufgabe ${i}-${j}-${k}`);
        }
      } else {
        const content = type === 'note' ? generateRandomContent('note') : 
                       type === 'list' ? generateRandomContent('list') : undefined;
        await createNode(groupId, type, `${type} ${i}-${j}`, content);
      }
    }
  }

  console.log('✅ Stress test data generated!');
}
