import { test, expect, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';

test.beforeEach(async ({ page }) => {
  const projectId = '11111111-1111-4111-8111-111111111111';
  const textFiles = ['alpha.txt', 'beta.txt', 'gamma.txt'];
  const files = [...textFiles, 'z-cache.PYC', 'results.csv', 'bom.CSV', 'results.xlsx'].map(
    (file_path, index) => ({
      id: `file-${index}`,
      project_id: projectId,
      file_path,
      source: 'agent',
      size_bytes: 20,
    }),
  );
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/files/file-4/download') || path.endsWith('/files/file-5/download')) {
      const bom = path.includes('file-5') ? '\uFEFF' : '';
      await route.fulfill({
        contentType: 'application/octet-stream',
        body: Buffer.from(`${bom}name,description\n試料,"日本語, 改行\nを含む"\n`, 'utf8'),
      });
      return;
    }
    if (path.endsWith('/files/file-6/download')) {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.aoa_to_sheet([['項目', '測定値']]),
        'Sheet1',
      );
      await route.fulfill({
        contentType: 'application/octet-stream',
        body: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
      });
      return;
    }
    const data =
      path === '/api/projects'
        ? [{ id: projectId, name: 'File tab test' }]
        : path.endsWith('/files')
          ? files
          : path.endsWith('/view')
            ? { content: 'Preview content' }
            : path.endsWith('/messages')
              ? [
                  { id: 'user-short', role: 'user', content: 'Sent message' },
                  { id: 'user-long', role: 'user', content: 'LongUnbrokenMessage'.repeat(30) },
                  { id: 'assistant', role: 'assistant', content: 'Assistant reply' },
                ]
              : path.endsWith('/current')
                ? null
                : [];
    await route.fulfill({ json: data });
  });
  await page.goto('/');
  await page.getByText('File tab test', { exact: true }).click();
  const viewButtons = page.getByRole('button', { name: /👁/ });
  await expect(viewButtons).toHaveCount(files.length);
  for (const name of textFiles) {
    await viewFile(page, name);
  }
  await expect(page.getByRole('tab')).toHaveCount(4);
});

async function viewFile(page: Page, name: string) {
  await page
    .getByTitle(name, { exact: true })
    .locator('..')
    .getByRole('button', { name: /👁/ })
    .click();
}

test('keeps Python bytecode downloadable without requesting a text preview', async ({ page }) => {
  let bytecodePreviewRequested = false;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/files/file-3/view')) {
      bytecodePreviewRequested = true;
    }
  });

  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Preview content', { exact: true })).toBeVisible();
  await viewFile(page, 'z-cache.PYC');
  await expect(panel.getByText('Python bytecode files cannot be previewed.')).toBeVisible();
  await expect(panel.locator('pre')).toHaveCount(0);
  await expect(panel.getByRole('link', { name: /Download/ })).toHaveAttribute(
    'href',
    /\/files\/file-3\/download$/,
  );
  expect(bytecodePreviewRequested).toBe(false);
});

test('displays UTF-8 CSVs with and without BOM and preserves Excel previews', async ({ page }) => {
  const panel = page.getByRole('tabpanel');
  for (const name of ['results.csv', 'bom.CSV']) {
    await viewFile(page, name);
    await expect(panel.getByRole('cell', { name: '試料', exact: true })).toBeVisible();
    await expect(panel.getByRole('cell', { name: '日本語, 改行 を含む' })).toBeVisible();
  }
  await viewFile(page, 'results.xlsx');
  await expect(panel.getByRole('cell', { name: '項目', exact: true })).toBeVisible();
  await expect(panel.getByRole('cell', { name: '測定値', exact: true })).toBeVisible();
});

async function dragTab(page: Page, source: string, target: string) {
  const from = await page.getByRole('tab', { name: source, exact: true }).boundingBox();
  const to = await page.getByRole('tab', { name: target, exact: true }).boundingBox();
  if (!from || !to) throw new Error('Tab is not visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 6, from.y + from.height / 2);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
}

test('right-aligns the chat input area at 85 percent of the center pane', async ({ page }) => {
  await page.locator('#center-chat-tab').click();
  for (const width of [1440, 1000]) {
    await page.setViewportSize({ width, height: 900 });
    const pane = await page.locator('#center-chat-panel').boundingBox();
    const input = await page.getByTestId('chat-input-area').boundingBox();
    if (!pane || !input) throw new Error('Chat input is not visible');
    expect(Math.abs(input.width - pane.width * 0.85)).toBeLessThan(1);
    expect(Math.abs(input.x + input.width - pane.x - pane.width)).toBeLessThan(1);
    const messages = page.getByTestId('user-message');
    await expect(messages).toHaveCount(2);
    for (const message of await messages.all()) {
      const box = await message.boundingBox();
      if (!box) throw new Error('Sent message is not visible');
      expect(Math.abs(box.width - pane.width * 0.85)).toBeLessThan(1);
      expect(Math.abs(box.x - input.x)).toBeLessThan(1);
      expect(Math.abs(box.x + box.width - input.x - input.width)).toBeLessThan(1);
      expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
    const textbox = page.getByRole('textbox');
    await textbox.fill('Draft message');
    await expect(textbox).toHaveValue('Draft message');
  }
});

test('reorders file tabs in both directions while the mouse is held down', async ({ page }) => {
  const tabs = page.getByRole('tab');
  const chatName = await page.locator('#center-chat-tab').innerText();
  await dragTab(page, 'alpha.txt', 'gamma.txt');
  await expect(tabs).toHaveText([chatName, 'beta.txt', 'gamma.txt', 'alpha.txt']);
  await page.mouse.up();
  await expect(page.getByRole('tab', { name: 'gamma.txt', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dragTab(page, 'alpha.txt', 'beta.txt');
  await expect(tabs).toHaveText([chatName, 'alpha.txt', 'beta.txt', 'gamma.txt']);
  await page.mouse.up();
  await page.getByRole('tab', { name: 'alpha.txt', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'alpha.txt', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('keeps chat fixed when dragging a file onto it or dragging chat itself', async ({ page }) => {
  const tabs = page.getByRole('tab');
  const chatName = await page.locator('#center-chat-tab').innerText();
  await dragTab(page, 'gamma.txt', chatName);
  await page.mouse.up();
  await expect(tabs.nth(0)).toHaveText(chatName);
  await expect(tabs).toHaveCount(4);
  const order = await tabs.allTextContents();
  await dragTab(page, chatName, 'gamma.txt');
  await page.mouse.up();
  await expect(tabs).toHaveText(order);
});
