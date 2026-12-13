import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { Hono } from 'hono';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectRoutes } from './projects.js';
import { closeDatabase, initializeDatabase, getDatabase } from '../db/index.js';
import { getBaseDir, setBaseDir } from '../config/paths.js';
import { syncSkillFiles } from '../services/exec-context.js';

vi.mock('../services/exec-context.js', () => ({ syncSkillFiles: vi.fn() }));

describe('New project defaults', () => {
  let tmpDir: string;
  let originalBaseDir: string;
  let app: Hono;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-defaults-'));
    originalBaseDir = getBaseDir();
    setBaseDir(tmpDir);
    closeDatabase();
    await initializeDatabase();
    for (const name of ['co-scientist', 'research-planner']) {
      getDatabase()
        .prepare(
          "INSERT INTO skills (id, name, source_type, skill_path, status) VALUES (?, ?, 'local', ?, 'available')",
        )
        .run(name, name, path.join(tmpDir, name));
    }
    app = new Hono();
    app.route('/', projectRoutes);
    vi.clearAllMocks();
  });

  afterEach(() => {
    closeDatabase();
    setBaseDir(originalBaseDir);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function create(body: { name: string; skillSetId?: string }) {
    return app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('assigns co-scientist by default and seeds the requested MCP states', async () => {
    const response = await create({ name: 'Default project' });
    expect(response.status).toBe(201);
    const project = await response.json();
    expect(
      getDatabase()
        .prepare('SELECT skill_id FROM project_skills WHERE project_id = ?')
        .all(project.id),
    ).toEqual([{ skill_id: 'co-scientist' }]);
    expect(
      getDatabase()
        .prepare('SELECT name, enabled FROM project_mcp_configs WHERE project_id = ? ORDER BY name')
        .all(project.id),
    ).toEqual([
      { name: 'azure-mcp', enabled: 0 },
      { name: 'jupyter', enabled: 1 },
      { name: 'microsoft-learn', enabled: 0 },
      { name: 'tooluniverse', enabled: 1 },
    ]);
    expect(syncSkillFiles).toHaveBeenCalledWith(project.id);
  });

  it('preserves an explicitly selected Agent instead of adding co-scientist', async () => {
    const response = await create({ name: 'Planning project', skillSetId: 'research-planner' });
    expect(response.status).toBe(201);
    const project = await response.json();
    expect(
      getDatabase()
        .prepare('SELECT skill_id FROM project_skills WHERE project_id = ?')
        .all(project.id),
    ).toEqual([{ skill_id: 'research-planner' }]);
  });

  it('reports a missing default Agent without creating a partial project', async () => {
    getDatabase().prepare("DELETE FROM skills WHERE name = 'co-scientist'").run();
    const response = await create({ name: 'Missing Agent' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Default Agent co-scientist is not available' });
    expect(getDatabase().prepare('SELECT id FROM projects').all()).toEqual([]);
  });
});
