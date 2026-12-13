import { test, expect, type Page } from '@playwright/test';

test('moves projects to the top and bottom edges and preserves the order after reload', async ({
  page,
}) => {
  const names = [
    'Alpha',
    'Bravo project with a long name that wraps over several lines',
    'Charlie',
    'Delta',
  ];
  const projects = names.map((name, index) => ({
    id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
    name,
  }));
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({
      json: path === '/api/projects' ? projects : path.endsWith('/current') ? null : [],
    });
  });
  await page.goto('/');
  const items = page.getByTestId('project-item');
  await expect(items).toHaveText(names);
  await items.filter({ hasText: 'Alpha' }).click();
  const list = page.getByTestId('project-list');
  const bounds = await list.boundingBox();
  if (!bounds) throw new Error('Project list is not visible');

  async function dragCharlieTo(y: number) {
    const source = await items.filter({ hasText: 'Charlie' }).boundingBox();
    if (!source || !bounds) throw new Error('Project is not visible');
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2, y, { steps: 20 });
  }

  const bravo = await items.filter({ hasText: names[1] }).boundingBox();
  if (!bravo) throw new Error('Project is not visible');
  await dragCharlieTo(bravo.y + bravo.height / 2);
  await expect(items).toHaveText([names[0], names[2], names[1], names[3]]);
  await page.mouse.up();
  await dragCharlieTo(bounds.y + bounds.height - 2);
  await expect(items).toHaveText([names[0], names[1], names[3], names[2]]);
  await page.mouse.up();
  await expect(page.getByTestId('center-project-name')).toContainText('Alpha');
  await dragCharlieTo(bounds.y + 2);
  const expected = [names[2], names[0], names[1], names[3]];
  await expect(items).toHaveText(expected);
  await page.mouse.up();
  await expect(page.getByTestId('center-project-name')).toContainText('Alpha');
  await page.reload();
  await expect(items).toHaveText(expected);
  await items.filter({ hasText: 'Charlie' }).click();
  await expect(page.getByTestId('center-project-name')).toContainText('Charlie');
});

for (const name of [
  'A long project name with several words that should remain fully visible in the sidebar',
  'UnbrokenProjectName'.repeat(5),
]) {
  test(`wraps the complete sidebar project name: ${name.slice(0, 24)}`, async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({
        json:
          path === '/api/projects'
            ? [{ id: '11111111-1111-4111-8111-111111111111', name }]
            : path.endsWith('/current')
              ? null
              : [],
      });
    });
    await page.goto('/');
    const item = page.getByTestId('project-item');
    const label = item.locator('span').first();
    await expect(label).toHaveText(name);
    const dimensions = await label.evaluate((element) => ({
      height: element.clientHeight,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
      scrollHeight: element.scrollHeight,
    }));
    expect(dimensions.height).toBeGreaterThan(dimensions.lineHeight);
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
    expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.height);
    await item.click();
    await expect(page.getByTestId('center-project-name')).toContainText(name);
  });
}

for (const withMemo of [true, false]) {
  test(`creates a project ${withMemo ? 'with a multiline memo' : 'without an optional memo'}`, async ({
    page,
  }) => {
    const created: { name: string; description?: string }[] = [];
    const projects: { id: string; name: string; description: string | null }[] = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/projects' && request.method() === 'POST') {
        const data = request.postDataJSON() as { name: string; description?: string };
        created.push(data);
        const project = {
          id: '11111111-1111-4111-8111-111111111111',
          name: data.name,
          description: data.description ?? null,
        };
        projects.push(project);
        await route.fulfill({ status: 201, json: project });
        return;
      }
      await route.fulfill({
        json:
          path === '/api/projects'
            ? projects
            : path === '/api/csrf-token'
              ? { token: 'test-token' }
              : path.endsWith('/current')
                ? null
                : [],
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: /^\+ (新規|New)$/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ })
      .fill('  Memo project  ');
    if (withMemo) {
      const memo = dialog.getByRole('textbox', { name: /^(プロジェクトメモ|Project Memo)$/ });
      await memo.fill('First line');
      await memo.press('Enter');
      await memo.pressSequentially('Second line');
      expect(created).toEqual([]);
    }
    await dialog.getByRole('button', { name: /^(作成|Create)$/ }).click();
    await expect(dialog).toHaveCount(0);
    expect(created).toEqual([
      withMemo
        ? { name: 'Memo project', description: 'First line\nSecond line' }
        : { name: 'Memo project' },
    ]);
    await expect(page.getByTestId('project-item')).toContainText('Memo project');
    await expect(page.getByTestId('center-project-name')).toContainText('Memo project');
  });
}

async function openSettings(
  page: Page,
  rejectUpdate = false,
  initialMemo: string | null = 'Original memo',
) {
  const project = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Original project',
    description: initialMemo,
  };
  const updates: { name?: string; description?: string }[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'PATCH') {
      const update = request.postDataJSON() as { name?: string; description?: string };
      updates.push(update);
      if (rejectUpdate) {
        await route.fulfill({ status: 409, json: { error: 'Project name already exists' } });
      } else {
        Object.assign(project, update);
        await route.fulfill({ json: project });
      }
      return;
    }
    await route.fulfill({
      json:
        path === '/api/projects'
          ? [project]
          : path === '/api/csrf-token'
            ? { token: 'test-token' }
            : path.endsWith('/current')
              ? null
              : [],
    });
  });
  await page.goto('/');
  await page.getByTestId('project-item').click();
  await page
    .getByTestId('project-row')
    .getByRole('button', { name: /プロジェクト設定|Project Settings/ })
    .click();
  return updates;
}

test('saves a trimmed project name and updates sidebar and center title', async ({ page }) => {
  const updates = await openSettings(page);
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ });
  const close = dialog.getByRole('button', { name: '✕', exact: true });
  await expect(close).toHaveCount(1);
  const panelBox = await dialog.boundingBox();
  const closeBox = await close.boundingBox();
  if (!panelBox || !closeBox) throw new Error('Project settings is not visible');
  expect(closeBox.y - panelBox.y).toBeLessThanOrEqual(16);
  expect(panelBox.x + panelBox.width - closeBox.x - closeBox.width).toBeLessThanOrEqual(16);
  await expect(name).toHaveValue('Original project');
  await name.fill('  Renamed project  ');
  await dialog.getByRole('button', { name: /^(保存|Save)$/ }).click();
  await expect(dialog.getByRole('status')).toBeVisible();
  await expect(name).toHaveValue('Renamed project');
  await expect(page.getByTestId('project-item')).toContainText('Renamed project');
  await expect(page.getByTestId('center-project-name')).toContainText('Renamed project');
  expect(updates).toEqual([{ name: 'Renamed project' }]);
  await close.click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page
    .getByTestId('project-row')
    .getByRole('button', { name: /プロジェクト設定|Project Settings/ })
    .click();
  await expect(
    page.getByRole('dialog').getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ }),
  ).toHaveValue('Renamed project');
});

test('does not submit blank or unchanged names', async ({ page }) => {
  const updates = await openSettings(page);
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: /^(保存|Save)$/ });
  await expect(save).toBeDisabled();
  await dialog.getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ }).fill('   ');
  await expect(save).toBeDisabled();
  expect(updates).toEqual([]);
});

test('displays save errors without changing the project name', async ({ page }) => {
  await openSettings(page, true);
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ })
    .fill('Duplicate project');
  await dialog
    .getByRole('textbox', { name: /^(プロジェクトメモ|Project Memo)$/ })
    .fill('Updated memo');
  await dialog.getByRole('button', { name: /^(保存|Save)$/ }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Project name already exists');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(page.getByTestId('project-item')).toContainText('Original project');
  await expect(page.getByTestId('center-project-name')).toContainText('Original project');
  await expect(
    dialog.getByRole('textbox', { name: /^(プロジェクト名|Project Name)$/ }),
  ).toBeEnabled();
});

for (const initialMemo of ['Original memo', null]) {
  test(`edits and clears a project memo initially ${initialMemo === null ? 'unset' : 'set'}`, async ({
    page,
  }) => {
    const updates = await openSettings(page, false, initialMemo);
    const dialog = page.getByRole('dialog');
    const memo = dialog.getByRole('textbox', { name: /^(プロジェクトメモ|Project Memo)$/ });
    const save = dialog.getByRole('button', { name: /^(保存|Save)$/ });
    await expect(memo).toHaveValue(initialMemo ?? '');
    await memo.fill('Updated objective\nAdditional notes');
    await save.click();
    await expect(dialog.getByRole('status')).toBeVisible();
    expect(updates).toEqual([{ description: 'Updated objective\nAdditional notes' }]);
    await expect(page.getByTestId('project-item')).toContainText('Original project');
    await dialog.getByRole('button', { name: '✕', exact: true }).click();
    await page.reload();
    await page
      .getByTestId('project-row')
      .getByRole('button', { name: /プロジェクト設定|Project Settings/ })
      .click();
    await expect(memo).toHaveValue('Updated objective\nAdditional notes');
    await memo.fill('');
    await save.click();
    await expect(dialog.getByRole('status')).toBeVisible();
    expect(updates).toEqual([
      { description: 'Updated objective\nAdditional notes' },
      { description: '' },
    ]);
    await expect(memo).toHaveValue('');
  });
}
