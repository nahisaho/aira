import { useState, useEffect } from 'react';
import { filesApi } from '../../api/client';
import { renderMarkdown } from '../chat/markdown';
import { MarkdownContent } from '../chat/MarkdownContent';
import { usePreferencesStore } from '../../stores/preferences';
import { useFilesStore } from '../../stores/files';
import { wsClient } from '../../api/ws';
import * as XLSX from 'xlsx';

interface FileViewerProps {
  projectId: string;
  fileId: string;
  filePath: string;
  onOpenFileLink: (href: string, sourcePath?: string) => Promise<void> | null;
}

export function FileViewer({ projectId, fileId, filePath, onOpenFileLink }: FileViewerProps) {
  const [content, setContent] = useState<string | null>(null);
  const [sheets, setSheets] = useState<{ name: string; html: string }[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const light = usePreferencesStore((s) => s.theme) === 'light';
  const files = useFilesStore((s) => s.files);

  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'svg'].includes(ext);
  const isMarkdown = ['md', 'markdown'].includes(ext);
  const isExcel = ['xlsx', 'xls', 'xlsm', 'xlsb', 'csv'].includes(ext);
  const isPdf = ext === 'pdf';
  const isPythonBytecode = filePath.toLowerCase().endsWith('.pyc');

  useEffect(() => {
    if (isImage || isPdf || isPythonBytecode) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no content request needed
      setLoading(false);
      return;
    }

    const loadContent = () => {
      if (isExcel) {
        setLoading(true);
        fetch(filesApi.downloadUrl(projectId, fileId))
          .then((res) => res.arrayBuffer())
          .then((buf) => {
            const wb = XLSX.read(buf, {
              type: 'array',
              ...(ext === 'csv' ? { codepage: 65001 } : {}),
            });
            const parsed = wb.SheetNames.map((name) => ({
              name,
              html: XLSX.utils.sheet_to_html(wb.Sheets[name], { editable: false }),
            }));
            setSheets(parsed);
            setLoading(false);
          })
          .catch((err) => {
            setError((err as Error).message);
            setLoading(false);
          });
        return;
      }

      setLoading(true);
      filesApi
        .view(projectId, fileId)
        .then((data) => {
          setContent(data.content);
          setLoading(false);
        })
        .catch((err) => {
          setError((err as Error).message);
          setLoading(false);
        });
    };

    loadContent();

    // Auto-refresh when this file is modified via WS
    const unsub = wsClient.onEvent((event) => {
      if (event.type === 'file_modified' && event.file.id === fileId) {
        loadContent();
      }
    });
    return unsub;
  }, [projectId, fileId, ext, isImage, isPdf, isExcel, isPythonBytecode]);

  return (
    <div className={`h-full min-h-0 flex flex-col ${light ? 'bg-white' : 'bg-gray-800'}`}>
        {/* Header */}
        <div className={`flex items-center justify-between px-4 py-3 border-b ${
          light ? 'border-gray-200' : 'border-gray-700'
        }`}>
          <span className={`text-sm truncate ${light ? 'text-gray-700' : 'text-gray-300'}`}>{filePath}</span>
          <a
            href={filesApi.downloadUrl(projectId, fileId)}
            download
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            ⬇ Download
          </a>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-auto p-4">
          {loading && <p className={`text-sm ${light ? 'text-gray-400' : 'text-gray-500'}`}>Loading...</p>}
          {error && <p className="text-red-400 text-sm">{error}</p>}

          {isImage && (
            <div className="flex items-center justify-center">
              <img
                src={filesApi.downloadUrl(projectId, fileId)}
                alt={filePath}
                className="max-w-full max-h-[60vh] object-contain"
              />
            </div>
          )}

          {isPdf && (
            <iframe
              src={filesApi.downloadUrl(projectId, fileId)}
              className="w-full h-full border-0 rounded"
              title={filePath}
            />
          )}

          {isExcel && sheets.length > 0 && (
            <div>
              {sheets.length > 1 && (
                <div className={`flex gap-1 mb-3 border-b pb-2 ${light ? 'border-gray-200' : 'border-gray-700'}`}>
                  {sheets.map((sheet, i) => (
                    <button
                      key={i}
                      onClick={() => setActiveSheet(i)}
                      className={`text-xs px-3 py-1 rounded ${
                        i === activeSheet
                          ? 'bg-blue-600 text-white'
                          : light
                            ? 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                      }`}
                    >
                      {sheet.name}
                    </button>
                  ))}
                </div>
              )}
              <div
                className={`overflow-auto excel-table ${light ? 'excel-light' : 'excel-dark'}`}
                dangerouslySetInnerHTML={{ __html: sheets[activeSheet].html }}
              />
            </div>
          )}

          {content !== null && !isImage && isMarkdown && (
            <MarkdownContent
              html={renderMarkdown(content, {
                inventoryFilePaths: files.map((file) => file.file_path),
                sourcePath: filePath,
                // Embed workspace images (e.g. figures/roc.png) by mapping the
                // relative path — resolved against this markdown file's dir — to
                // the inline raw-file endpoint (v3.11.1).
                resolveImageSrc: (src) => {
                  const baseDir = filePath.includes('/')
                    ? filePath.slice(0, filePath.lastIndexOf('/') + 1)
                    : '';
                  return filesApi.rawUrl(projectId, baseDir + src.replace(/^\.\//, ''));
                },
              })}
              className={`prose prose-sm max-w-none ${light ? '' : 'prose-invert'}`}
              dark={!light}
              onOpenFileLink={(href) => onOpenFileLink(href, filePath)}
            />
          )}

          {isPythonBytecode ? (
            <p className={`text-sm ${light ? 'text-gray-600' : 'text-gray-300'}`}>
              Python bytecode files cannot be previewed.
            </p>
          ) : content !== null && !isImage && !isMarkdown && (
            <pre className={`text-sm font-mono whitespace-pre-wrap ${
              light ? 'text-gray-800' : 'text-gray-200'
            }`}>
              {content}
            </pre>
          )}
        </div>
    </div>
  );
}
