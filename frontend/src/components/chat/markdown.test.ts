/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { renderMarkdown, isBlockedUri } from './markdown';

describe('renderMarkdown', () => {
  it('renders bold text', () => {
    const html = renderMarkdown('**hello**');
    expect(html).toContain('<strong>hello</strong>');
  });

  it('renders italic text', () => {
    const html = renderMarkdown('*world*');
    expect(html).toContain('<em>world</em>');
  });

  it('joins ordinary consecutive lines and separates paragraphs at a blank line', () => {
    const container = document.createElement('div');
    container.innerHTML = renderMarkdown('一行目\n二行目\n\n三行目');
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0].textContent).toBe('一行目\n二行目');
    expect(paragraphs[0].querySelector('br')).toBeNull();
    expect(paragraphs[1].textContent).toBe('三行目');
  });

  it('preserves explicit Markdown line breaks and code block newlines', () => {
    const container = document.createElement('div');
    container.innerHTML = renderMarkdown('first  \nsecond\\\nthird\n\n```\none\ntwo\n```');
    expect(container.querySelectorAll('p br')).toHaveLength(2);
    expect(container.querySelector('pre')?.textContent).toContain('one\ntwo');
  });

  it('renders code blocks with language', () => {
    const html = renderMarkdown('```js\nconsole.log("hi")\n```');
    expect(html).toContain('<pre');
    expect(html).toContain('language-js');
    expect(html).toContain('console.log');
  });

  it('renders inline code', () => {
    const html = renderMarkdown('use `npm install`');
    expect(html).toContain('<code>npm install</code>');
  });

  it('links registered inline file paths only inside a File Inventory section', () => {
    const markdown = [
      '# Report',
      'Outside: `../notes 日本 #?.md`.',
      '## File Inventory — ファイル一覧',
      '`../notes 日本 #?.md` and `missing.md` and `results/`.',
      '[Existing](../other.md) and [`other.md`](../other.md).',
      '```',
      '../notes 日本 #?.md',
      '```',
      '### Details',
      '`../other.md`',
      '## Next section',
      '`../other.md`',
    ].join('\n\n');
    const html = renderMarkdown(markdown, {
      inventoryFilePaths: ['notes 日本 #?.md', 'other.md'],
      sourcePath: 'docs/report.md',
    });
    const container = document.createElement('div');
    container.innerHTML = html;
    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '../notes%20%E6%97%A5%E6%9C%AC%20%23%3F.md',
      '../other.md',
      '../other.md',
      '../other.md',
    ]);
    expect(links[0].querySelector('code')?.textContent).toBe('../notes 日本 #?.md');
    expect(container.querySelectorAll('pre a')).toHaveLength(0);
    expect(container.querySelector('p')?.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('missing.md');
    expect(container.textContent).toContain('results/');
  });

  it('renders inline LaTeX as MathML', () => {
    const html = renderMarkdown('Einstein wrote $E=mc^2$.');
    expect(html).toContain('<math');
    expect(html).toContain('<msup>');
    expect(html).toContain('E=mc^2');
  });

  it('renders block LaTeX as display MathML', () => {
    const html = renderMarkdown('$$\n\\frac{a}{b}\n$$');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('display="block"');
    expect(html).toContain('<mfrac>');
  });

  it('renders bracket-delimited block LaTeX', () => {
    const html = renderMarkdown('\\[\n\\sum_t x_t\n\\]');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('display="block"');
    expect(html).toContain('<munder>');
  });

  it('renders parenthesis-delimited inline LaTeX', () => {
    const html = renderMarkdown('Value: \\(x^2\\).');
    expect(html).toContain('<math');
    expect(html).toContain('<msup>');
    expect(html).not.toContain('display="block"');
  });

  it('renders mhchem reactions as MathML in inline and display math', () => {
    for (const markdown of [
      'Reaction: $\\ce{2H2 + O2 -> 2H2O}$.',
      '$$\n\\ce{2H2 + O2 -> 2H2O}\n$$',
      '\\(\\ce{H2O}\\)',
      '\\[\n\\ce{H2O}\n\\]',
    ]) {
      const html = renderMarkdown(markdown);
      expect(html).toContain('<math');
      expect(html).toContain('<msub>');
      expect(html).not.toContain('katex-error');
    }
  });

  it('marks SMILES code blocks for molecule rendering while escaping their source', () => {
    const html = renderMarkdown('```smiles\nCCO <img onerror="alert(1)">\n```');
    expect(html).toContain('smiles-source');
    expect(html).toContain('CCO &lt;img');
    expect(html).not.toContain('<img');
  });

  it('does not enable trusted KaTeX HTML commands', () => {
    const html = renderMarkdown('$\\href{javascript:alert(1)}{click}$');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('href=');
  });

  it('renders links with target=_blank', () => {
    const html = renderMarkdown('[GitHub](https://github.com)');
    expect(html).toContain('href="https://github.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('blocks javascript: URI in links', () => {
    const html = renderMarkdown('[click](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<a');
  });

  it('blocks vbscript: URI in links', () => {
    const html = renderMarkdown('[click](vbscript:msgbox)');
    expect(html).not.toContain('vbscript:');
  });

  it('blocks data:text/html URI in links', () => {
    const html = renderMarkdown('[click](data:text/html,<script>alert(1)</script>)');
    expect(html).not.toContain('data:text/html');
  });

  it('strips script tags via DOMPurify', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('alert');
  });

  it('strips iframe tags', () => {
    const html = renderMarkdown('<iframe src="https://evil.com"></iframe>');
    expect(html).not.toContain('<iframe');
  });

  it('strips svg tags', () => {
    const html = renderMarkdown('<svg onload="alert(1)"><circle/></svg>');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('onload');
  });

  it('renders tables', () => {
    const md = '| A | B |\n|---|---|\n| 1 | 2 |';
    const html = renderMarkdown(md);
    expect(html).toContain('<table');
    expect(html).toContain('<td>');
  });

  it('renders mermaid code blocks with class', () => {
    const md = '```mermaid\ngraph TD\nA-->B\n```';
    const html = renderMarkdown(md);
    expect(html).toContain('class="mermaid');
  });

  it('escapes HTML in code blocks', () => {
    const md = '```\n<div>test</div>\n```';
    const html = renderMarkdown(md);
    expect(html).toContain('&lt;div&gt;');
  });

  it('strips event handlers from allowed tags', () => {
    const html = renderMarkdown('<a href="#" onclick="alert(1)">test</a>');
    expect(html).not.toContain('onclick');
  });
});

describe('isBlockedUri', () => {
  it('blocks javascript:', () => {
    expect(isBlockedUri('javascript:alert(1)')).toBe(true);
  });

  it('blocks vbscript:', () => {
    expect(isBlockedUri('vbscript:exec')).toBe(true);
  });

  it('blocks data:text/html', () => {
    expect(isBlockedUri('data:text/html,<h1>hi</h1>')).toBe(true);
  });

  it('allows https:', () => {
    expect(isBlockedUri('https://example.com')).toBe(false);
  });

  it('allows data:image/', () => {
    expect(isBlockedUri('data:image/png;base64,abc')).toBe(false);
  });

  it('is case insensitive', () => {
    expect(isBlockedUri('JavaScript:void(0)')).toBe(true);
  });
});

describe('renderMarkdown — image src resolver (v3.11.1)', () => {
  it('renders a relative image as a link WITHOUT a resolver (default safety)', () => {
    const html = renderMarkdown('![ROC](figures/roc.png)');
    expect(html).not.toContain('<img');
    expect(html).toContain('<a');
    expect(html).toContain('figures/roc.png');
  });

  it('renders a relative image as <img> WITH a resolver mapping it to a servable URL', () => {
    const html = renderMarkdown('![ROC](figures/roc.png)', {
      resolveImageSrc: (src) => `/api/projects/p1/files/raw?path=${encodeURIComponent(src)}`,
    });
    expect(html).toContain('<img');
    expect(html).toContain('/api/projects/p1/files/raw?path=figures%2Froc.png');
    expect(html).toContain('alt="ROC"');
  });

  it('does not route absolute / data / external images through the resolver', () => {
    const resolver = (): string => '/should-not-be-used';
    expect(renderMarkdown('![x](/already/abs.png)', { resolveImageSrc: resolver })).toContain('src="/already/abs.png"');
    const ext = renderMarkdown('![x](https://example.com/a.png)', { resolveImageSrc: resolver });
    expect(ext).toContain('<a');                 // external still a link
    expect(ext).not.toContain('/should-not-be-used');
  });

  it('clears the resolver after the call (no leak to the next render)', () => {
    renderMarkdown('![x](figures/a.png)', { resolveImageSrc: () => '/api/raw' });
    const html = renderMarkdown('![y](figures/b.png)'); // no resolver this time
    expect(html).not.toContain('<img');
    expect(html).toContain('<a');
  });
});
