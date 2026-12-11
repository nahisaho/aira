/**
 * Markdown renderer with DOMPurify sanitization.
 * TS fallback path with security parity to WASM (per ADR-001).
 * Security: DOMPurify, URI scheme blocking, Mermaid strict mode.
 */

import DOMPurify from 'dompurify';
import katex from 'katex';
import 'katex/contrib/mhchem';
import { marked, type Tokens } from 'marked';

const URI_BLOCKLIST = /^(javascript|vbscript|data:text\/html)/i;

// Configure DOMPurify
const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr',
  'ul', 'ol', 'li',
  'blockquote', 'pre', 'code',
  'strong', 'em', 'del', 's',
  'a', 'img',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'div', 'span',
  'math', 'semantics', 'annotation',
  'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace',
  'msup', 'msub', 'msubsup', 'mfrac', 'mroot', 'msqrt',
  'mtable', 'mtr', 'mtd', 'mover', 'munder', 'munderover',
  'menclose', 'mpadded', 'mphantom',
];
const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'class', 'target', 'rel',
  'xmlns', 'display', 'encoding', 'mathvariant', 'stretchy', 'fence',
  'separator', 'lspace', 'rspace', 'minsize', 'maxsize', 'accent',
  'accentunder', 'columnalign', 'rowspacing', 'columnspacing',
  'scriptlevel', 'width', 'height', 'depth', 'voffset', 'notation',
];
const FORBID_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg'];

// Configure marked
marked.setOptions({
  gfm: true,
  breaks: false,
});

interface MathToken extends Tokens.Generic {
  text: string;
  displayMode: boolean;
}

const inlineMathRule = /^(\${1,2})(?!\$)((?:\\.|[^\\\n])*?(?:\\.|[^\\\n$]))\1(?=[\s?!.,:？！。，：]|$)/;
const blockMathRule = /^\$\$\n((?:\\[^]|[^\\])+?)\n\$\$(?:\n|$)/;
const inlineBracketMathRule = /^\\\((.+?)\\\)/;
const blockBracketMathRule = /^\\\[\s*\n?([\s\S]+?)\n?\\\](?:\n|$)/;
const renderMath = (token: MathToken) => katex.renderToString(token.text, {
  displayMode: token.displayMode,
  output: 'mathml',
  throwOnError: false,
  strict: 'error',
  trust: false,
});

marked.use({
  extensions: [
    {
      name: 'inlineMath',
      level: 'inline',
      start(src) {
        const dollarIndex = src.indexOf('$');
        const bracketIndex = src.indexOf('\\(');
        const indexes = [dollarIndex, bracketIndex].filter((index) => index >= 0);
        return indexes.length > 0 ? Math.min(...indexes) : undefined;
      },
      tokenizer(src) {
        const match = src.match(inlineMathRule) ?? src.match(inlineBracketMathRule);
        if (!match) return;
        return {
          type: 'inlineMath',
          raw: match[0],
          text: (match[2] ?? match[1]).trim(),
          displayMode: match[2] !== undefined && match[1].length === 2,
        };
      },
      renderer(token) {
        return renderMath(token as MathToken);
      },
    },
    {
      name: 'blockMath',
      level: 'block',
      tokenizer(src) {
        const match = src.match(blockMathRule) ?? src.match(blockBracketMathRule);
        if (!match) return;
        return {
          type: 'blockMath',
          raw: match[0],
          text: match[1].trim(),
          displayMode: true,
        };
      },
      renderer(token) {
        return `<div class="katex-display">${renderMath(token as MathToken)}</div>\n`;
      },
    },
  ],
});

// Custom link renderer to block dangerous URIs
const renderer = new marked.Renderer();
renderer.link = ({ href, title, text }) => {
  if (!href || URI_BLOCKLIST.test(href.trim())) {
    return String(text);
  }
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
  return `<a href="${escapeAttr(href)}"${titleAttr} class="text-blue-400 underline" target="_blank" rel="noopener noreferrer">${text}</a>`;
};

// v3.11.1 — optional resolver that maps a relative image path (e.g.
// "figures/roc.png") to a servable URL. Set per-call by renderMarkdown; read
// synchronously inside the image renderer (marked.parse is synchronous so there
// is no race). Lets the file viewer embed workspace images that would otherwise
// 404 against the app origin and fall back to a link.
let imageSrcResolver: ((src: string) => string | null) | null = null;

renderer.image = ({ href, title, text }) => {
  if (!href || URI_BLOCKLIST.test(href.trim())) {
    return text || '';
  }
  let src = href;
  // Relative path (not absolute, not data:, not external http) → resolve to a
  // servable URL when a resolver is provided (e.g. the project file viewer).
  const isAbsolute = href.startsWith('/') || href.startsWith('data:image/') || /^https?:\/\//i.test(href);
  if (!isAbsolute && imageSrcResolver) {
    const resolved = imageSrcResolver(href);
    if (resolved) src = resolved;
  }
  // Only allow self/data-image URIs inline; anything else renders as a link.
  const isSafe = src.startsWith('/') || src.startsWith('data:image/');
  if (!isSafe) {
    const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
    return `<a href="${escapeAttr(href)}"${titleAttr} class="text-blue-400 underline" target="_blank" rel="noopener noreferrer">${text || href}</a>`;
  }
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
  return `<img src="${escapeAttr(src)}" alt="${escapeAttr(text || '')}"${titleAttr} class="max-w-full rounded" />`;
};

renderer.code = ({ text, lang }) => {
  if (lang === 'mermaid') {
    return `<pre class="mermaid-source not-prose rounded p-3 my-2 overflow-x-auto">${escapeHtml(text)}</pre>`;
  }
  if (lang?.trim().toLowerCase() === 'smiles') {
    return `<div class="smiles-block not-prose my-2"><pre class="smiles-source rounded p-3 overflow-x-auto">${escapeHtml(text)}</pre></div>`;
  }
  return `<pre class="not-prose rounded p-3 my-2 overflow-x-auto"><code class="language-${escapeAttr(lang || '')}">${escapeHtml(text)}</code></pre>`;
};

marked.use({ renderer });

/**
 * Render markdown to sanitized HTML.
 * DOMPurify + URI blocking + SVG exclusion.
 */
export function renderMarkdown(
  content: string,
  opts?: {
    resolveImageSrc?: (src: string) => string | null;
    inventoryFilePaths?: string[];
    sourcePath?: string;
  },
): string {
  imageSrcResolver = opts?.resolveImageSrc ?? null;
  try {
    const rawHtml = marked.parse(content, { async: false }) as string;
    const html = DOMPurify.sanitize(rawHtml, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS,
    });
    if (!opts?.inventoryFilePaths?.length) return html;

    const files = new Set(opts.inventoryFilePaths);
    const container = document.createElement('div');
    container.innerHTML = html;
    const base = opts.sourcePath?.includes('/')
      ? opts.sourcePath.slice(0, opts.sourcePath.lastIndexOf('/') + 1)
      : '';
    let inventoryDepth = 0;
    for (const element of container.querySelectorAll('h1,h2,h3,h4,h5,h6,code')) {
      if (/^H[1-6]$/.test(element.tagName)) {
        const depth = Number(element.tagName[1]);
        if (inventoryDepth && depth <= inventoryDepth) inventoryDepth = 0;
        if (/\bfile inventory\b|ファイル一覧/i.test(element.textContent ?? '')) inventoryDepth = depth;
        continue;
      }
      if (!inventoryDepth || element.closest('a,pre,h1,h2,h3,h4,h5,h6')) continue;
      const filePath = element.textContent ?? '';
      if (!filePath || filePath.startsWith('/') || filePath.endsWith('/') ||
          filePath.includes('\\') || filePath.includes('\0') || /^[a-z][a-z0-9+.-]*:/i.test(filePath)) continue;
      const segments: string[] = [];
      let escapesWorkspace = false;
      for (const part of `${base}${filePath}`.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
          if (!segments.length) { escapesWorkspace = true; break; }
          segments.pop();
        } else {
          segments.push(part);
        }
      }
      if (escapesWorkspace || !files.has(segments.join('/'))) continue;
      const link = document.createElement('a');
      link.setAttribute('href', filePath.split('/').map(encodeURIComponent).join('/'));
      link.setAttribute('class', 'text-blue-400 underline');
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      element.replaceWith(link);
      link.appendChild(element);
    }
    return container.innerHTML;
  } finally {
    imageSrcResolver = null;
  }
}

/**
 * Check if URI scheme is blocked.
 */
export function isBlockedUri(uri: string): boolean {
  return URI_BLOCKLIST.test(uri.trim());
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeAttr(str: string): string {
  return str.replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
