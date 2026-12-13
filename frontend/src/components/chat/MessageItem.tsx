import { useMemo } from 'react';
import { renderMarkdown } from './markdown';
import { MarkdownContent } from './MarkdownContent';
import { usePreferencesStore } from '../../stores/preferences';
import { useFilesStore } from '../../stores/files';

interface MessageItemProps {
  role: 'user' | 'assistant' | 'system';
  content: string;
  onOpenFileLink: (href: string) => Promise<void> | null;
}

const CLI_METADATA_RE = /\n*(?:Changes\s+\+\d+\s+-\d+\s*\n)?(?:Requests\s+.+\n)?(?:Tokens?\s+[↑↓•\d\s.kKmM()cached,]+\s*)$/;
// Strip tool call blocks: ●/✗ header + │/└ continuation lines
const TOOL_BLOCK_RE = /^[●✗][^\n]*\n?(?:[ \t]*[│└][^\n]*\n?)*/gm;
// Strip tool headers without bullet (e.g. "Create output directories (shell)")
const TOOL_HEADER_RE = /^[A-Z][^\n]*\((?:shell|MCP:[^)]+)\)\s*\n?/gm;
// Strip orphan tree lines
const ORPHAN_TREE_RE = /^[ \t]*[│└][^\n]*\n?/gm;

function stripCliMetadata(text: string): string {
  let cleaned = text;
  cleaned = cleaned.replace(TOOL_BLOCK_RE, '');
  cleaned = cleaned.replace(TOOL_HEADER_RE, '');
  cleaned = cleaned.replace(ORPHAN_TREE_RE, '');
  cleaned = cleaned.replace(CLI_METADATA_RE, '');
  return cleaned.trimStart().trimEnd();
}

export function MessageItem({ role, content, onOpenFileLink }: MessageItemProps) {
  const theme = usePreferencesStore((s) => s.theme);
  const files = useFilesStore((s) => s.files);
  const light = theme === 'light';

  const html = useMemo(() => {
    if (role === 'user') return '';
    const cleaned = role === 'assistant' ? stripCliMetadata(content) : content;
    try {
      const result = renderMarkdown(cleaned, { inventoryFilePaths: files.map((file) => file.file_path) });
      if (!result || result.trim().length === 0) {
        console.warn('[MessageItem] renderMarkdown returned empty, falling back to escaped text');
        return `<pre style="white-space:pre-wrap">${cleaned.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</pre>`;
      }
      return result;
    } catch (err) {
      console.error('[MessageItem] renderMarkdown error:', err);
      return `<pre style="white-space:pre-wrap">${cleaned.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</pre>`;
    }
  }, [role, content, files]);

  if (role === 'user') {
    return (
      <div data-testid="user-message" className="ml-auto w-[85%] px-4">
        <div className="w-full px-4 py-2 rounded-lg text-sm bg-blue-600 text-white">
          <pre className="whitespace-pre-wrap wrap-anywhere font-sans">{content}</pre>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start mx-4">
      <div className={`max-w-[80%] px-4 py-2 rounded-lg text-sm ${
        light
          ? 'bg-gray-100 text-gray-900'
          : 'bg-gray-800 text-gray-200'
      }`}>
        <MarkdownContent
          html={html}
          className={`prose prose-sm max-w-none ${
            light
              ? 'prose-gray'
              : 'prose-invert prose-pre:bg-gray-900 prose-code:text-blue-300'
          }`}
          dark={!light}
          onOpenFileLink={onOpenFileLink}
        />
      </div>
    </div>
  );
}
