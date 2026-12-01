import { useEffect, useRef } from 'react';
import mermaid from 'mermaid';
import { useT } from '../../useT';

let mermaidInitialized = false;

function initMermaid(dark: boolean) {
  mermaid.initialize({
    startOnLoad: false,
    theme: dark ? 'dark' : 'default',
    securityLevel: 'strict',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
    suppressErrorRendering: true,
  });
  mermaidInitialized = true;
}

interface MarkdownContentProps {
  html: string;
  className?: string;
  dark?: boolean;
}

export function MarkdownContent({ html, className = '', dark = true }: MarkdownContentProps) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const smilesError = t('markdown.smilesError');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const mermaidBlocks = el.querySelectorAll<HTMLPreElement>('pre.mermaid-source:not(.mermaid-rendered)');
    const smilesBlocks = el.querySelectorAll<HTMLPreElement>('pre.smiles-source');
    if (mermaidBlocks.length > 0 && !mermaidInitialized) initMermaid(dark);
    let cancelled = false;
    const addedElements: HTMLElement[] = [];

    const showSmilesError = (block: HTMLPreElement, error: unknown) => {
      if (cancelled) return;
      console.warn('[MarkdownContent] SMILES rendering failed:', error);
      const message = document.createElement('p');
      message.className = 'text-red-500 text-sm';
      message.setAttribute('role', 'alert');
      message.textContent = smilesError;
      block.before(message);
      addedElements.push(message);
    };

    if (smilesBlocks.length > 0) {
      import('smiles-drawer').then(({ default: SmilesDrawer }) => {
        if (cancelled) return;
        for (const block of smilesBlocks) {
          const smiles = block.textContent?.trim() ?? '';
          try {
            SmilesDrawer.parse(smiles, (tree) => {
              if (cancelled) return;
              const canvas = document.createElement('canvas');
              canvas.className = 'max-w-full h-auto';
              canvas.setAttribute('role', 'img');
              canvas.setAttribute('aria-label', `SMILES: ${smiles}`);
              block.before(canvas);
              try {
                new SmilesDrawer.Drawer({ width: 350, height: 220 }).draw(tree, canvas, dark ? 'dark' : 'light');
                addedElements.push(canvas);
              } catch (error) {
                canvas.remove();
                showSmilesError(block, error);
              }
            }, (error) => showSmilesError(block, error));
          } catch (error) {
            showSmilesError(block, error);
          }
        }
      }).catch((error) => {
        for (const block of smilesBlocks) showSmilesError(block, error);
      });
    }

    (async () => {
      for (const block of mermaidBlocks) {
        if (cancelled) return;
        const source = block.textContent ?? '';
        if (!source.trim()) continue;
        const id = `mermaid-${Math.random().toString(36).slice(2, 9)}`;
        try {
          const { svg } = await mermaid.render(id, source);
          if (!cancelled) {
            block.innerHTML = svg;
            block.classList.add('mermaid-rendered');
          }
        } catch {
          // Leave raw text if rendering fails; remove error container if mermaid injected one
          const errEl = document.getElementById(`d${id}`);
          if (errEl) errEl.remove();
        }
      }
    })();

    return () => {
      cancelled = true;
      addedElements.forEach((element) => element.remove());
    };
  }, [html, dark, smilesError]);

  return (
    <div
      ref={ref}
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
