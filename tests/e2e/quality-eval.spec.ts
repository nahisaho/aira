import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';

/**
 * E2E Quality Evaluation Tests for AIRA
 *
 * Tests cover: API integrity, input validation, security,
 * project lifecycle, RAG, MCP, file management, and UI rendering.
 */

const API = 'http://localhost:3000/api';

async function csrf(page: Page): Promise<string> {
  const res = await page.request.get(`${API}/csrf-token`);
  return (await res.json()).token;
}

async function createProject(page: Page, name: string): Promise<string> {
  const token = await csrf(page);
  const res = await page.request.post(`${API}/projects`, {
    headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
    data: { name },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

async function deleteProject(page: Page, id: string): Promise<void> {
  const token = await csrf(page);
  await page.request.delete(`${API}/projects/${id}`, {
    headers: { 'X-AIRA-Token': token },
  });
}

// ─── Health & CSRF ──────────────────────────────────────────────

test.describe('Health & CSRF', () => {
  test('GET /api/health returns ok', async ({ page }) => {
    const res = await page.request.get(`${API}/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  test('CSRF token is returned and required', async ({ page }) => {
    const res = await page.request.get(`${API}/csrf-token`);
    expect(res.status()).toBe(200);
    const { token } = await res.json();
    expect(token).toBeTruthy();
    expect(typeof token).toBe('string');

    // POST without CSRF should fail
    const bad = await page.request.post(`${API}/projects`, {
      headers: { 'Content-Type': 'application/json' },
      data: { name: 'no-csrf' },
    });
    expect(bad.status()).toBe(403);
  });
});

// ─── Project CRUD ───────────────────────────────────────────────

test.describe('Project CRUD', () => {
  let projectId: string;

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
    projectId = '';
  });

  test('create, read, update, delete project', async ({ page }) => {
    const token = await csrf(page);
    // Create
    const createRes = await page.request.post(`${API}/projects`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { name: `e2e-crud-${Date.now()}` },
    });
    expect(createRes.status()).toBe(201);
    const project = await createRes.json();
    projectId = project.id;
    expect(project.name).toContain('e2e-crud-');

    // Read
    const getRes = await page.request.get(`${API}/projects/${projectId}`);
    expect(getRes.status()).toBe(200);
    expect((await getRes.json()).id).toBe(projectId);

    // Update
    const token2 = await csrf(page);
    const patchRes = await page.request.patch(`${API}/projects/${projectId}`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token2 },
      data: { name: `e2e-updated-${Date.now()}` },
    });
    expect(patchRes.status()).toBe(200);

    // Delete
    const token3 = await csrf(page);
    const delRes = await page.request.delete(`${API}/projects/${projectId}`, {
      headers: { 'X-AIRA-Token': token3 },
    });
    expect(delRes.status()).toBe(204);
    projectId = '';
  });

  test('create project with empty name returns 400', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { name: '' },
    });
    expect(res.status()).toBe(400);
  });

  test('create duplicate project name returns 409', async ({ page }) => {
    const name = `e2e-dup-${Date.now()}`;
    projectId = await createProject(page, name);

    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { name },
    });
    expect(res.status()).toBe(409);
  });

  test('get non-existent project returns 404', async ({ page }) => {
    const fakeId = '00000000-0000-0000-0000-000000000000';
    const res = await page.request.get(`${API}/projects/${fakeId}`);
    expect(res.status()).toBe(404);
  });

  test('list projects returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/projects`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
  });
});

// ─── UUID Validation (Security) ─────────────────────────────────

test.describe('UUID Validation', () => {
  test('non-UUID project ID returns 400', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/not-a-uuid`);
    expect(res.status()).toBe(400);
  });

  test('SQL injection in project ID returns 400', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/'; DROP TABLE projects; --`);
    expect(res.status()).toBe(400);
  });

  test('unicode project ID returns 400', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/日本語テスト`);
    expect(res.status()).toBe(400);
  });
});

// ─── Messages ───────────────────────────────────────────────────

test.describe('Messages', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-msg-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('create and list messages', async ({ page }) => {
    const token = await csrf(page);
    const createRes = await page.request.post(`${API}/projects/${projectId}/messages`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { content: 'Hello from E2E test' },
    });
    expect(createRes.status()).toBe(201);
    const msg = await createRes.json();
    expect(msg.content).toBe('Hello from E2E test');

    // List
    const listRes = await page.request.get(`${API}/projects/${projectId}/messages`);
    expect(listRes.status()).toBe(200);
    const messages = await listRes.json();
    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(messages.some((m: { content: string }) => m.content === 'Hello from E2E test')).toBe(true);
  });

  test('create message with empty content returns 400', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects/${projectId}/messages`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { content: '' },
    });
    expect(res.status()).toBe(400);
  });

  test('messages since returns filtered results', async ({ page }) => {
    const token = await csrf(page);
    const before = new Date().toISOString();

    await page.request.post(`${API}/projects/${projectId}/messages`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { content: 'Before marker' },
    });

    // Wait a moment
    await page.waitForTimeout(100);
    const after = new Date().toISOString();

    const token2 = await csrf(page);
    await page.request.post(`${API}/projects/${projectId}/messages`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token2 },
      data: { content: 'After marker' },
    });

    const sinceRes = await page.request.get(
      `${API}/projects/${projectId}/messages?since=${encodeURIComponent(after)}`
    );
    expect(sinceRes.status()).toBe(200);
    const filtered = await sinceRes.json();
    expect(filtered.every((m: { content: string }) => m.content !== 'Before marker')).toBe(true);
  });

  test('invalid since parameter returns 400', async ({ page }) => {
    const res = await page.request.get(
      `${API}/projects/${projectId}/messages?since=not-a-date`
    );
    expect(res.status()).toBe(400);
  });

  test('clear messages returns 204', async ({ page }) => {
    const token = await csrf(page);
    await page.request.post(`${API}/projects/${projectId}/messages`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { content: 'To be cleared' },
    });

    const token2 = await csrf(page);
    const delRes = await page.request.delete(`${API}/projects/${projectId}/messages`, {
      headers: { 'X-AIRA-Token': token2 },
    });
    expect(delRes.status()).toBe(204);

    const listRes = await page.request.get(`${API}/projects/${projectId}/messages`);
    const messages = await listRes.json();
    expect(messages.length).toBe(0);
  });
});

// ─── Files ──────────────────────────────────────────────────────

test.describe('Files', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-files-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('list files returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/files`);
    expect(res.status()).toBe(200);
    const files = await res.json();
    expect(Array.isArray(files)).toBe(true);
  });

  test('upload file with path traversal name is rejected', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects/${projectId}/files/upload`, {
      headers: { 'X-AIRA-Token': token },
      multipart: {
        file: {
          name: '../../../etc/passwd',
          mimeType: 'text/plain',
          buffer: Buffer.from('test content'),
        },
      },
    });
    expect(res.status()).toBe(400);
  });

  test('download-all archive returns zip', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/files/download-all`);
    // Even if no files, it should return a valid response (empty zip or the zip header)
    expect([200, 204].includes(res.status()) || res.headers()['content-type']?.includes('zip')).toBeTruthy();
  });
});

test('files are sorted without directory entries or .gitignore paths, including live additions', async ({ page }) => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const files = [
    { id: '1', file_path: 'zeta.md', source: 'agent' },
    { id: '2', file_path: 'z/alpha.md', source: 'agent' },
    { id: '3', file_path: 'b/zeta.md', source: 'agent' },
    { id: '4', file_path: 'uploads/input.txt', source: 'upload' },
    { id: '6', file_path: 'b/nested/beta.md', source: 'agent' },
    { id: '7', file_path: 'alpha.md', source: 'agent' },
    { id: '8', file_path: 'b/alpha.md', source: 'agent' },
    { id: '9', file_path: '.gitignore', source: 'agent' },
    { id: '10', file_path: 'b/.gitignore', source: 'agent' },
    { id: '11', file_path: '.gitignore/hidden.md', source: 'agent' },
    { id: '12', file_path: 'uploads/.gitignore', source: 'upload' },
    { id: '13', file_path: '.gitignore-example', source: 'agent' },
  ];
  await page.route(/\/api\/projects(?:[/?]|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/projects' ? [{ id: projectId, name: 'Sorting test' }]
      : path === `/api/projects/${projectId}/files` ? files
        : path.endsWith('/runs/current') ? { status: 'idle' } : [];
    return route.fulfill({ json });
  });
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(`**/ws/projects/${projectId}/chat`, ws => { socket = ws; });

  await page.goto('/');
  await page.getByText('Sorting test', { exact: true }).click();
  const output = page.locator('section').filter({ has: page.locator('h3', { hasText: /^(出力ファイル|Files)/ }) });
  const paths = output.locator('[title]');
  await expect.poll(() => paths.evaluateAll(elements => elements.map(el => el.getAttribute('title'))))
    .toEqual(['.gitignore-example', 'alpha.md', 'b/alpha.md', 'z/alpha.md', 'b/nested/beta.md', 'b/zeta.md', 'zeta.md']);
  await expect.poll(() => socket !== undefined).toBe(true);
  socket!.send(JSON.stringify({ type: 'file_added', file: { id: '14', file_path: 'new/.gitignore', size_bytes: 0 } }));
  socket!.send(JSON.stringify({ type: 'file_added', file: { id: '5', file_path: 'm/beta.md', size_bytes: 0 } }));
  await expect.poll(() => paths.evaluateAll(elements => elements.map(el => el.getAttribute('title'))))
    .toEqual(['.gitignore-example', 'alpha.md', 'b/alpha.md', 'z/alpha.md', 'b/nested/beta.md', 'm/beta.md', 'b/zeta.md', 'zeta.md']);
  await expect(page.locator('[title="uploads/input.txt"]')).toHaveCount(1);
  await expect(page.locator('[title="uploads/.gitignore"]')).toHaveCount(0);
});

test('project rows can be reordered and retain their order after reload', async ({ page }) => {
  const projects = [
    { id: '00000000-0000-4000-8000-000000000001', name: 'Project A' },
    { id: '00000000-0000-4000-8000-000000000002', name: 'Project B' },
    { id: '00000000-0000-4000-8000-000000000003', name: 'Project C' },
  ];
  await page.route(/\/api\/projects(?:[/?]|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/api/projects' ? projects : path.endsWith('/runs/current') ? { status: 'idle' } : [] });
  });
  await page.routeWebSocket('**/ws/projects/*/chat', () => {});
  await page.goto('/');
  const items = page.getByTestId('project-item');
  const row = (name: string) => page.getByTestId('project-row').filter({ has: items.filter({ hasText: name }) });
  const names = () => items.evaluateAll(elements => elements.map(el => el.querySelector('span')?.textContent));
  await expect.poll(names).toEqual(['Project A', 'Project B', 'Project C']);
  await items.filter({ hasText: 'Project B' }).click();
  await row('Project A').dragTo(row('Project C'));
  await expect.poll(names).toEqual(['Project B', 'Project C', 'Project A']);
  await expect(row('Project B')).toHaveClass(/bg-blue/);
  await row('Project A').dragTo(row('Project B'));
  await expect.poll(names).toEqual(['Project A', 'Project B', 'Project C']);
  await row('Project C').dragTo(row('Project A'));
  await expect.poll(names).toEqual(['Project C', 'Project A', 'Project B']);
  await page.reload();
  await expect.poll(names).toEqual(['Project C', 'Project A', 'Project B']);
  projects.splice(0, 1);
  projects.unshift({ id: '00000000-0000-4000-8000-000000000004', name: 'Project D' });
  await page.reload();
  await expect.poll(names).toEqual(['Project D', 'Project C', 'Project B']);
  await page.evaluate(() => localStorage.setItem('aira-project-order', '{'));
  await page.reload();
  await expect.poll(names).toEqual(['Project D', 'Project B', 'Project C']);
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'aira-project-order') throw new Error('Storage unavailable');
      setItem.call(this, key, value);
    };
  });
  await row('Project D').dragTo(row('Project C'));
  await expect.poll(names).toEqual(['Project B', 'Project C', 'Project D']);
  await expect(page.getByRole('alert')).toContainText(/並び順|project order/);
});

test('center tabs keep chat fixed and allow opening, reordering and closing files', async ({ page }) => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const otherProjectId = '00000000-0000-4000-8000-000000000002';
  const files = [
    { id: 'one', file_path: 'one.md', source: 'agent' },
    { id: 'two', file_path: 'two.txt', source: 'agent' },
    { id: 'three', file_path: 'three.txt', source: 'upload' },
  ];
  await page.route(/\/api\/projects(?:[/?]|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/projects'
      ? [{ id: projectId, name: 'Tab project' }, { id: otherProjectId, name: 'Other project' }]
      : path === `/api/projects/${projectId}/files` ? files
        : path.endsWith('/one/view') ? { content: '# First document', path: 'one.md' }
          : path.endsWith('/two/view') ? { content: 'Second document', path: 'two.txt' }
            : path.endsWith('/three/view') ? { content: 'Third document', path: 'three.txt' }
              : path.endsWith('/runs/current') ? { status: 'idle' } : [];
    return route.fulfill({ json });
  });
  await page.routeWebSocket('**/ws/projects/*/chat', () => {});
  await page.goto('/');
  await page.getByText('Tab project', { exact: true }).click();

  const tablist = page.getByRole('tablist', { name: /チャットとファイル|Chat and files/ });
  const chat = tablist.getByRole('tab', { name: /チャット|Chat/ });
  const input = page.locator('textarea').first();
  await input.fill('draft message');
  const fileRow = (name: string) => page.locator('section').locator(`[title="${name}"]`).locator('..');
  for (const name of ['one.md', 'two.txt', 'three.txt']) {
    await fileRow(name).getByRole('button', { name: /表示|View/ }).click();
  }
  await expect(page.getByText('Third document', { exact: true })).toBeVisible();
  await expect(tablist.getByRole('tab')).toHaveText([/チャット|Chat/, 'one.md', 'two.txt', 'three.txt']);
  await fileRow('one.md').getByRole('button', { name: /表示|View/ }).click();
  await expect(tablist.getByRole('tab')).toHaveCount(4);
  await expect(page.getByText('First document', { exact: true })).toBeVisible();

  await tablist.getByRole('tab', { name: 'three.txt' }).dragTo(tablist.getByRole('tab', { name: 'one.md' }));
  await expect(tablist.getByRole('tab')).toHaveText([/チャット|Chat/, 'three.txt', 'one.md', 'two.txt']);
  await tablist.getByRole('tab', { name: 'three.txt' }).dragTo(tablist.getByRole('tab', { name: 'two.txt' }));
  await expect(tablist.getByRole('tab')).toHaveText([/チャット|Chat/, 'one.md', 'two.txt', 'three.txt']);
  await tablist.getByRole('button', { name: /閉じる.*two\.txt|Close.*two\.txt/ }).click();
  await expect(page.getByText('First document', { exact: true })).toBeVisible();
  await tablist.getByRole('button', { name: /閉じる.*one\.md|Close.*one\.md/ }).click();
  await expect(tablist.getByRole('tab', { name: 'three.txt' })).toHaveAttribute('aria-selected', 'true');
  await chat.click();
  await expect(input).toHaveValue('draft message');
  await chat.press('ArrowRight');
  await expect(tablist.getByRole('tab', { name: 'three.txt' })).toHaveAttribute('aria-selected', 'true');
  await chat.click();
  await page.getByText('Other project', { exact: true }).click();
  await expect(tablist.getByRole('tab')).toHaveCount(1);
  await expect(chat).toHaveAttribute('aria-selected', 'true');
  await page.getByText('Tab project', { exact: true }).click();
  await tablist.getByRole('tab', { name: 'three.txt' }).click();
  await tablist.getByRole('button', { name: /閉じる.*three\.txt|Close.*three\.txt/ }).click();
  await expect(tablist.getByRole('tab')).toHaveCount(1);
  await expect(chat).toHaveAttribute('aria-selected', 'true');
});

test('file tabs preserve viewer types and live markdown refresh', async ({ page }) => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const files = [
    { id: 'markdown', file_path: 'report.md', source: 'agent' },
    { id: 'image', file_path: 'figure.svg', source: 'agent' },
    { id: 'pdf', file_path: 'paper.pdf', source: 'agent' },
    { id: 'sheet', file_path: 'table.csv', source: 'agent' },
  ];
  let content = '# Initial report';
  let socket: WebSocketRoute | undefined;
  await page.route(/\/api\/projects(?:[/?]|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/sheet/download')) return route.fulfill({ contentType: 'text/csv', body: 'name,value\nsample,42' });
    if (path.endsWith('/image/download')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    if (path.endsWith('/pdf/download')) return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4' });
    const json = path === '/api/projects' ? [{ id: projectId, name: 'Viewer project' }]
      : path.endsWith('/files') ? files
        : path.endsWith('/markdown/view') ? { content, path: 'report.md' }
          : path.endsWith('/runs/current') ? { status: 'idle' } : [];
    return route.fulfill({ json });
  });
  await page.routeWebSocket('**/ws/projects/*/chat', ws => { socket = ws; });
  await page.goto('/');
  await page.getByText('Viewer project', { exact: true }).click();
  const open = async (name: string) => {
    await page.locator('section').locator(`[title="${name}"]`).locator('..').getByRole('button', { name: /表示|View/ }).click();
  };
  await open('report.md');
  await expect(page.getByRole('heading', { name: 'Initial report' })).toBeVisible();
  await open('figure.svg');
  await expect(page.getByRole('img', { name: 'figure.svg' })).toBeVisible();
  await open('paper.pdf');
  await expect(page.locator('iframe[title="paper.pdf"]')).toBeVisible();
  await open('table.csv');
  await expect(page.getByText('sample', { exact: true })).toBeVisible();
  await expect(page.getByText('42', { exact: true })).toBeVisible();
  content = '# Updated report';
  await expect.poll(() => socket !== undefined).toBe(true);
  socket!.send(JSON.stringify({ type: 'file_modified', file: { id: 'markdown', file_path: 'report.md', size_bytes: 0 } }));
  await page.getByRole('tab', { name: 'report.md' }).click();
  await expect(page.getByRole('heading', { name: 'Updated report' })).toBeVisible();
});

test('chat and file markdown render SMILES and mhchem with invalid SMILES feedback', async ({ page }) => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const markdown = 'Reaction: $\\ce{2H2 + O2 -> 2H2O}$.\n\n```smiles\nCCO\n```\n\n```smiles\nc1ccccc1\n```\n\n```smiles\nnot-a-smiles <img onerror="alert(1)">\n```\n\n```mermaid\ngraph LR\nA --> B\n```';
  let fileContent = markdown;
  let socket: WebSocketRoute | undefined;
  await page.addInitScript(() => localStorage.setItem('aira-theme', 'dark'));
  await page.route(/\/api\/projects(?:[/?]|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/projects' ? [{ id: projectId, name: 'Chemistry project' }]
      : path.endsWith('/files') ? [{ id: 'report', file_path: 'chemistry.md', source: 'agent' }]
        : path.endsWith('/messages') ? [{ id: 'message', role: 'assistant', content: markdown }]
          : path.endsWith('/report/view') ? { content: fileContent, path: 'chemistry.md' }
            : path.endsWith('/runs/current') ? { status: 'idle' } : [];
    return route.fulfill({ json });
  });
  await page.routeWebSocket('**/ws/projects/*/chat', ws => { socket = ws; });
  await page.goto('/');
  await page.getByText('Chemistry project', { exact: true }).click();
  const chat = page.locator('#center-chat-panel');
  await expect(chat.locator('math msub').first()).toBeVisible();
  const molecule = chat.getByRole('img', { name: 'SMILES: CCO' });
  await expect(molecule).toBeVisible();
  await expect(chat.getByRole('img', { name: 'SMILES: c1ccccc1' })).toBeVisible();
  await expect.poll(() => molecule.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext('2d')!.getImageData(0, 0, element.width, element.height).data;
    for (let i = 4; i < data.length; i += 4) {
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2] || data[i + 3] !== data[3]) return true;
    }
    return false;
  })).toBe(true);
  await expect(chat.getByRole('alert')).toContainText(/SMILES/);
  await expect(chat.locator('pre').filter({ hasText: 'not-a-smiles' })).toBeVisible();
  await expect(chat.locator('pre img')).toHaveCount(0);
  await expect(chat.locator('pre.mermaid-rendered svg')).toBeVisible();
  const darkImage = await molecule.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  await page.getByRole('button', { name: /⚙.*(設定|Settings)/ }).click();
  await page.getByRole('button', { name: /ライト|Light/ }).click();
  await page.getByRole('heading', { name: /^(設定|Settings)$/ }).locator('..').getByRole('button', { name: '✕' }).click();
  await expect.poll(() => molecule.evaluate((element: HTMLCanvasElement) => element.toDataURL())).not.toBe(darkImage);
  await expect(chat.locator('canvas')).toHaveCount(2);

  await page.locator('section').locator('[title="chemistry.md"]').locator('..').getByRole('button', { name: /表示|View/ }).click();
  const file = page.getByRole('tabpanel', { name: 'chemistry.md' });
  await expect(file.locator('math msub').first()).toBeVisible();
  await expect(file.getByRole('img', { name: 'SMILES: CCO' })).toBeVisible();
  await expect(file.getByRole('img', { name: 'SMILES: c1ccccc1' })).toBeVisible();
  await expect(file.getByRole('alert')).toContainText(/SMILES/);
  fileContent = '```smiles\nCC(=O)O\n```';
  await expect.poll(() => socket !== undefined).toBe(true);
  socket!.send(JSON.stringify({ type: 'file_modified', file: { id: 'report', file_path: 'chemistry.md', size_bytes: 0 } }));
  await expect(file.getByRole('img', { name: 'SMILES: CC(=O)O' })).toBeVisible();
  await expect(file.locator('canvas')).toHaveCount(1);
  await expect(file.getByRole('alert')).toHaveCount(0);
});

// ─── RAG ────────────────────────────────────────────────────────

test.describe('RAG', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-rag-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('get RAG settings and stats', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/rag`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('settings');
    expect(body).toHaveProperty('stats');
    expect(typeof body.settings.enabled).toBe('boolean');
    expect(typeof body.settings.max_context_chars).toBe('number');
  });

  test('update RAG settings', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.put(`${API}/projects/${projectId}/rag`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { enabled: true, max_context_chars: 5000 },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.settings.enabled).toBe(true);
    expect(body.settings.max_context_chars).toBe(5000);
  });

  test('RAG search without query returns 400', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/rag/search`);
    expect(res.status()).toBe(400);
  });

  test('RAG search with query returns results', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/rag/search?q=test`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('results');
    expect(body).toHaveProperty('context');
    expect(Array.isArray(body.results)).toBe(true);
  });

  test('clear RAG index', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.delete(`${API}/projects/${projectId}/rag/index`, {
      headers: { 'X-AIRA-Token': token },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('cleared');
  });

  test('max_context_chars validation rejects negative', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.put(`${API}/projects/${projectId}/rag`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { max_context_chars: -100 },
    });
    expect(res.status()).toBe(400);
  });

  test('max_context_chars validation rejects over 200000', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.put(`${API}/projects/${projectId}/rag`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { max_context_chars: 300000 },
    });
    expect(res.status()).toBe(400);
  });
});

// ─── MCP ────────────────────────────────────────────────────────

test.describe('MCP', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-mcp-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('list MCP configs returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/mcp`);
    expect(res.status()).toBe(200);
    const configs = await res.json();
    expect(Array.isArray(configs)).toBe(true);
  });

  test('create, toggle, and delete MCP config', async ({ page }) => {
    const token = await csrf(page);
    // Create
    const createRes = await page.request.post(`${API}/projects/${projectId}/mcp`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: {
        name: 'test-mcp',
        type: 'stdio',
        config: { command: 'echo', args: ['hello'] },
      },
    });
    expect(createRes.status()).toBe(201);
    const config = await createRes.json();
    expect(config.name).toBe('test-mcp');
    const configId = config.id;

    // Toggle off
    const token2 = await csrf(page);
    const toggleRes = await page.request.put(`${API}/projects/${projectId}/mcp/${configId}/toggle`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token2 },
      data: { enabled: false },
    });
    expect(toggleRes.status()).toBe(200);

    // Delete
    const token3 = await csrf(page);
    const delRes = await page.request.delete(`${API}/projects/${projectId}/mcp/${configId}`, {
      headers: { 'X-AIRA-Token': token3 },
    });
    expect(delRes.status()).toBe(204);
  });

  test('create MCP with invalid schema returns 400', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects/${projectId}/mcp`, {
      headers: { 'Content-Type': 'application/json', 'X-AIRA-Token': token },
      data: { name: 'bad', type: 'invalid-type', config: {} },
    });
    expect(res.status()).toBe(400);
  });
});

// ─── Skills ─────────────────────────────────────────────────────

test.describe('Skills', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-skills-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('list all skills returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/skills`);
    expect(res.status()).toBe(200);
    const skills = await res.json();
    expect(Array.isArray(skills)).toBe(true);
  });

  test('get project skills returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/skills`);
    expect(res.status()).toBe(200);
    const skills = await res.json();
    expect(Array.isArray(skills)).toBe(true);
  });
});

// ─── Runs ───────────────────────────────────────────────────────

test.describe('Runs', () => {
  let projectId: string;

  test.beforeEach(async ({ page }) => {
    projectId = await createProject(page, `e2e-runs-${Date.now()}`);
  });

  test.afterEach(async ({ page }) => {
    if (projectId) await deleteProject(page, projectId).catch(() => {});
  });

  test('list runs returns array', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/runs`);
    expect(res.status()).toBe(200);
    const runs = await res.json();
    expect(Array.isArray(runs)).toBe(true);
  });

  test('current run returns idle when none', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/runs/current`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('idle');
  });

  test('stop run with none running returns 404', async ({ page }) => {
    const token = await csrf(page);
    const res = await page.request.post(`${API}/projects/${projectId}/runs/current/stop`, {
      headers: { 'X-AIRA-Token': token },
    });
    expect(res.status()).toBe(404);
  });

  test('runs support pagination', async ({ page }) => {
    const res = await page.request.get(`${API}/projects/${projectId}/runs?limit=5&offset=0`);
    expect(res.status()).toBe(200);
    const runs = await res.json();
    expect(Array.isArray(runs)).toBe(true);
  });
});

// ─── Settings ───────────────────────────────────────────────────

test.describe('Settings', () => {
  test('get settings returns object', async ({ page }) => {
    const res = await page.request.get(`${API}/settings`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('token');
    expect(body.token).toHaveProperty('configured');
  });
});

// ─── Global Error Handling ──────────────────────────────────────

test.describe('Global Error Handling', () => {
  test('all API errors return JSON not HTML', async ({ page }) => {
    // Non-existent endpoint
    const res = await page.request.get(`${API}/nonexistent-endpoint-xyz`);
    // Should return 404 - content type should be JSON or at least not text/html
    const contentType = res.headers()['content-type'] ?? '';
    expect(contentType).not.toContain('text/html');
  });
});

// ─── UI Rendering ───────────────────────────────────────────────

test.describe('UI Rendering', () => {
  test('homepage loads and shows AIRA title', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const title = await page.title();
    expect(title).toBeTruthy();
  });

  test('sidebar renders project list', async ({ page }) => {
    const projectId = await createProject(page, `e2e-ui-${Date.now()}`);

    try {
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      // The sidebar shows project names
      const projectText = page.locator(`text=e2e-ui-`).first();
      await expect(projectText).toBeVisible({ timeout: 5000 });
    } finally {
      await deleteProject(page, projectId).catch(() => {});
    }
  });

  test('selecting project shows chat area', async ({ page }) => {
    const projectId = await createProject(page, `e2e-chat-ui-${Date.now()}`);

    try {
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      const projectItem = page.locator(`text=e2e-chat-ui-`).first();
      if (await projectItem.isVisible({ timeout: 3000 })) {
        await projectItem.click();
        await page.waitForTimeout(1000);

        const chatInput = page.locator('textarea, input[type="text"]').first();
        await expect(chatInput).toBeVisible({ timeout: 5000 });
      }
    } finally {
      await deleteProject(page, projectId).catch(() => {});
    }
  });
});
