import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { initDatabase, clearDatabase, getActiveNodesByParent, getRecentNodes } from '@/lib/db';
import { generateMockTree, clearAndSeedDatabase, generateStressTestData } from '@/mock/generate-mock-data';
import { getNodeStatistics } from '@/lib/node-utils';
import { validateTreeIntegrity } from '@/lib/node-rules';
import type { StoredNode } from '@/types';

function App() {
  const [isInitialized, setIsInitialized] = useState(false);
  const [homeNodes, setHomeNodes] = useState<StoredNode[]>([]);
  const [recentNodes, setRecentNodes] = useState<StoredNode[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [integrity, setIntegrity] = useState<any>(null);

  useEffect(() => {
    initDatabase().then(() => {
      setIsInitialized(true);
      loadData();
    });
  }, []);

  const loadData = async () => {
    const home = await getActiveNodesByParent(null);
    const recent = await getRecentNodes(4);
    const statistics = await getNodeStatistics();
    const integrityCheck = await validateTreeIntegrity();

    setHomeNodes(home);
    setRecentNodes(recent);
    setStats(statistics);
    setIntegrity(integrityCheck);
  };

  const handleGenerateMock = async () => {
    await generateMockTree();
    await loadData();
  };

  const handleClearAndSeed = async () => {
    await clearAndSeedDatabase();
    await loadData();
  };

  const handleStressTest = async () => {
    await clearDatabase();
    await generateStressTestData();
    await loadData();
  };

  if (!isInitialized) {
    return <div className="p-8">Initializing database...</div>;
  }

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <h1 className="text-3xl font-bold">Node App - Test Interface</h1>

        {/* Control Buttons */}
        <div className="flex gap-4 flex-wrap">
          <Button onClick={handleGenerateMock}>Generate Mock Data</Button>
          <Button onClick={handleClearAndSeed} variant="outline">Clear & Seed</Button>
          <Button onClick={handleStressTest} variant="outline">Stress Test</Button>
          <Button onClick={loadData} variant="secondary">Refresh</Button>
        </div>

        {/* Statistics */}
        {stats && (
          <div className="bg-card p-6 rounded-lg border">
            <h2 className="text-xl font-semibold mb-4">📊 Statistics</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">Total Nodes</p>
                <p className="text-2xl font-bold">{stats.totalNodes}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Deleted</p>
                <p className="text-2xl font-bold">{stats.deletedNodes}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Avg Depth</p>
                <p className="text-2xl font-bold">{stats.averageDepth.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Integrity</p>
                <p className="text-2xl font-bold">{integrity?.valid ? '✅' : '❌'}</p>
              </div>
            </div>
          </div>
        )}

        {/* Home Nodes */}
        <div className="bg-card p-6 rounded-lg border">
          <h2 className="text-xl font-semibold mb-4">🏠 Home Level Nodes</h2>
          <div className="space-y-2">
            {homeNodes.length === 0 ? (
              <p className="text-muted-foreground">No nodes yet. Generate some mock data!</p>
            ) : (
              homeNodes.map(node => (
                <div key={node.id} className="flex items-center gap-3 p-3 bg-secondary rounded">
                  <span className="text-2xl">
                    {node.type === 'group' ? '📁' : 
                     node.type === 'task' ? '✓' : 
                     node.type === 'note' ? '📝' : '📋'}
                  </span>
                  <div className="flex-1">
                    <p className="font-medium">{node.title}</p>
                    <p className="text-sm text-muted-foreground">
                      Type: {node.type} | Position: {node.position} | Level: {node.level}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Nodes */}
        <div className="bg-card p-6 rounded-lg border">
          <h2 className="text-xl font-semibold mb-4">⏱️ Recent Nodes</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recentNodes.map(node => (
              <div key={node.id} className="p-3 bg-secondary rounded">
                <p className="font-medium">{node.title}</p>
                <p className="text-sm text-muted-foreground">
                  Last used: {new Date(node.lastUsed).toLocaleString('de-DE')}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Integrity Errors */}
        {integrity && !integrity.valid && (
          <div className="bg-destructive/10 border border-destructive p-6 rounded-lg">
            <h2 className="text-xl font-semibold mb-4 text-destructive">⚠️ Integrity Errors</h2>
            <ul className="space-y-1">
              {integrity.errors.map((error: string, i: number) => (
                <li key={i} className="text-sm">{error}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
