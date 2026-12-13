import { useRef, useState } from 'react';
import { ResizablePanel } from './components/ResizablePanel';
import { Sidebar } from './components/project/Sidebar';
import { ChatPane } from './components/chat/ChatPane';
import { RightPanel } from './components/files/RightPanel';
import { FileViewer } from './components/files/FileViewerModal';
import { filesApi } from './api/client';
import { usePreferencesStore } from './stores/preferences';
import { useProjectStore } from './stores/project';
import { useAutoRefresh } from './hooks/useAutoRefresh';
import { useT } from './useT';

type FileTab = { id: string; path: string };
type ProjectTabs = { files: FileTab[]; activeId: string | null };

export function App() {
  const theme = usePreferencesStore((s) => s.theme);
  const projectId = useProjectStore((s) => s.activeProjectId);
  const projectName = useProjectStore(
    (s) => s.projects.find((project) => project.id === s.activeProjectId)?.name,
  );
  const t = useT();
  useAutoRefresh();

  const [projectTabs, setProjectTabs] = useState<Record<string, ProjectTabs>>({});
  const draggedFile = useRef<{
    id: string;
    x: number;
    y: number;
    pointerId: number;
    moving: boolean;
  } | null>(null);
  const suppressTabClick = useRef(false);
  const fileLinkRequest = useRef(0);
  const tabs = projectId ? projectTabs[projectId] : undefined;
  const openFiles = tabs?.files ?? [];
  const activeFile = openFiles.find((file) => file.id === tabs?.activeId);

  const openFile = (file: FileTab) => {
    if (!projectId) return;
    setProjectTabs((state) => {
      const current = state[projectId] ?? { files: [], activeId: null };
      return {
        ...state,
        [projectId]: {
          files: current.files.some((item) => item.id === file.id)
            ? current.files.map((item) => (item.id === file.id ? file : item))
            : [...current.files, file],
          activeId: file.id,
        },
      };
    });
  };

  const openFileLink = (href: string, sourcePath?: string): Promise<void> | null => {
    const target = href.trim();
    if (!projectId || !target || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(target)) return null;
    const workspaceMarker = `/projects/${projectId}/workspace/`;
    const absoluteIndex = target.startsWith('/') ? target.indexOf(workspaceMarker) : -1;
    if (target.startsWith('/') && absoluteIndex < 0) return null;
    const rawPath = (
      absoluteIndex >= 0 ? target.slice(absoluteIndex + workspaceMarker.length) : target
    ).split(/[?#]/, 1)[0];
    const request = ++fileLinkRequest.current;
    return (async () => {
      const path = decodeURIComponent(rawPath);
      if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
        throw new Error('Invalid project file path');
      }
      const base =
        absoluteIndex < 0 && sourcePath?.includes('/')
          ? sourcePath.slice(0, sourcePath.lastIndexOf('/') + 1)
          : '';
      const segments: string[] = [];
      for (const part of `${base}${path}`.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
          if (!segments.length) throw new Error('Project file path escapes workspace');
          segments.pop();
        } else {
          segments.push(part);
        }
      }
      const files = await filesApi.list(projectId);
      if (
        request !== fileLinkRequest.current ||
        useProjectStore.getState().activeProjectId !== projectId
      )
        return;
      const file = files.find((item) => item.file_path === segments.join('/'));
      if (!file) throw new Error('Project file not found');
      openFile({ id: file.id, path: file.file_path });
    })().catch((error: unknown) => {
      if (
        request === fileLinkRequest.current &&
        useProjectStore.getState().activeProjectId === projectId
      )
        throw error;
    });
  };

  const selectTab = (id: string | null) => {
    if (!projectId) return;
    setProjectTabs((state) => ({
      ...state,
      [projectId]: { files: state[projectId]?.files ?? [], activeId: id },
    }));
  };

  const closeFile = (id: string) => {
    if (!projectId) return;
    setProjectTabs((state) => {
      const current = state[projectId];
      if (!current) return state;
      const index = current.files.findIndex((file) => file.id === id);
      if (index < 0) return state;
      const files = current.files.filter((file) => file.id !== id);
      const activeId =
        current.activeId === id
          ? (files[Math.min(index, files.length - 1)]?.id ?? null)
          : current.activeId;
      return { ...state, [projectId]: { files, activeId } };
    });
  };

  const moveFile = (sourceId: string, targetId: string) => {
    if (!projectId || sourceId === targetId) return;
    setProjectTabs((state) => {
      const current = state[projectId];
      if (!current) return state;
      const from = current.files.findIndex((file) => file.id === sourceId);
      const to = current.files.findIndex((file) => file.id === targetId);
      if (from < 0 || to < 0) return state;
      const files = [...current.files];
      const [moved] = files.splice(from, 1);
      files.splice(to, 0, moved);
      return { ...state, [projectId]: { ...current, files } };
    });
  };

  const [leftCollapsed, setLeftCollapsed] = useState(
    () => localStorage.getItem('aira-left-collapsed') === 'true',
  );
  const [rightCollapsed, setRightCollapsed] = useState(
    () => localStorage.getItem('aira-right-collapsed') === 'true',
  );

  const toggleLeft = () => {
    const next = !leftCollapsed;
    setLeftCollapsed(next);
    localStorage.setItem('aira-left-collapsed', String(next));
  };

  const toggleRight = () => {
    const next = !rightCollapsed;
    setRightCollapsed(next);
    localStorage.setItem('aira-right-collapsed', String(next));
  };

  return (
    <div
      data-testid="app-root"
      className={`flex h-screen ${
        theme === 'light' ? 'bg-gray-50 text-gray-900' : 'bg-gray-900 text-gray-100'
      }`}
    >
      {/* Left Sidebar */}
      {leftCollapsed && (
        <div className="shrink-0 p-2">
          <button
            onClick={toggleLeft}
            aria-label={t('sidebar.show')}
            aria-expanded="false"
            title={t('sidebar.show')}
            className={`text-xs px-1 py-1 ${theme === 'light' ? 'text-gray-500 hover:text-gray-800' : 'text-gray-400 hover:text-gray-200'}`}
          >
            ☰
          </button>
        </div>
      )}
      <ResizablePanel
        side="left"
        defaultWidth={240}
        minWidth={200}
        maxWidth={400}
        storageKey="aira-sidebar-width"
        collapsed={leftCollapsed}
      >
        <Sidebar onToggle={toggleLeft} />
      </ResizablePanel>

      {/* Center */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Project name and right panel toggle */}
        <div
          className={`flex items-center gap-1 px-2 py-1 border-b ${
            theme === 'light' ? 'border-gray-200' : 'border-gray-700'
          }`}
        >
          <h2
            data-testid="center-project-name"
            title={projectName}
            className="flex-1 min-w-0 truncate text-base font-semibold"
          >
            Project: {projectName ?? t('panel.noProject')}
          </h2>
          <button
            onClick={toggleRight}
            className={`text-xs px-1 ${
              theme === 'light'
                ? 'text-gray-500 hover:text-gray-800'
                : 'text-gray-400 hover:text-gray-200'
            }`}
            title={rightCollapsed ? 'Show panel' : 'Hide panel'}
          >
            {rightCollapsed ? '▷' : '▷'}
          </button>
        </div>
        <div
          role="tablist"
          aria-label={t('tabs.label')}
          className={`flex items-end min-w-0 px-2 pt-2 border-b ${theme === 'light' ? 'border-gray-300 bg-gray-100' : 'border-gray-600 bg-gray-900'}`}
          onPointerDown={() => {
            suppressTabClick.current = false;
          }}
          onPointerMove={(event) => {
            const drag = draggedFile.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (!drag.moving && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5)
              return;
            drag.moving = true;
            suppressTabClick.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
            const target = document
              .elementFromPoint(event.clientX, event.clientY)
              ?.closest<HTMLElement>('[data-file-tab]');
            if (target && event.currentTarget.contains(target) && target.dataset.fileTab) {
              moveFile(drag.id, target.dataset.fileTab);
            }
          }}
          onPointerUp={(event) => {
            draggedFile.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={() => {
            draggedFile.current = null;
            suppressTabClick.current = false;
          }}
          onClickCapture={(event) => {
            if (!suppressTabClick.current) return;
            suppressTabClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            if (
              !(event.target instanceof HTMLButtonElement) ||
              event.target.getAttribute('role') !== 'tab'
            )
              return;
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
            );
            const index = buttons.indexOf(event.target);
            let next: number;
            if (event.key === 'ArrowRight') next = (index + 1) % buttons.length;
            else if (event.key === 'ArrowLeft')
              next = (index - 1 + buttons.length) % buttons.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = buttons.length - 1;
            else return;
            event.preventDefault();
            buttons[next].focus();
            buttons[next].click();
          }}
        >
          <div className={`center-tab shrink-0 ${!activeFile ? 'center-tab-active' : ''} ${theme}`}>
            <button
              role="tab"
              id="center-chat-tab"
              aria-controls="center-chat-panel"
              aria-selected={!activeFile}
              tabIndex={activeFile ? -1 : 0}
              onClick={() => selectTab(null)}
              className="center-tab-label"
            >
              {t('chat.tab')}
            </button>
          </div>
          <div className="flex min-w-0 overflow-x-auto">
            {openFiles.map((file) => {
              const name = file.path.split(/[\\/]/).pop() || file.path;
              return (
                <div
                  key={file.id}
                  className={`center-tab shrink-0 ${activeFile?.id === file.id ? 'center-tab-active' : ''} ${theme}`}
                  data-file-tab={file.id}
                >
                  <button
                    role="tab"
                    id={`center-file-tab-${file.id}`}
                    aria-controls={`center-file-panel-${file.id}`}
                    aria-selected={activeFile?.id === file.id}
                    tabIndex={activeFile?.id === file.id ? 0 : -1}
                    onClick={() => selectTab(file.id)}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || !event.isPrimary) return;
                      draggedFile.current = {
                        id: file.id,
                        x: event.clientX,
                        y: event.clientY,
                        pointerId: event.pointerId,
                        moving: false,
                      };
                    }}
                    className="center-tab-label"
                    title={file.path}
                  >
                    {name}
                  </button>
                  <button
                    className="center-tab-close"
                    aria-label={`${t('files.close')}: ${name}`}
                    onClick={() => closeFile(file.id)}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex-1 min-h-0">
          <div
            id="center-chat-panel"
            role="tabpanel"
            aria-labelledby="center-chat-tab"
            hidden={!!activeFile}
            className="h-full"
          >
            <ChatPane onOpenFileLink={openFileLink} />
          </div>
          {projectId &&
            openFiles.map((file) => (
              <div
                key={`${projectId}:${file.id}`}
                id={`center-file-panel-${file.id}`}
                role="tabpanel"
                aria-labelledby={`center-file-tab-${file.id}`}
                hidden={activeFile?.id !== file.id}
                className="h-full"
              >
                <FileViewer
                  projectId={projectId}
                  fileId={file.id}
                  filePath={file.path}
                  onOpenFileLink={openFileLink}
                />
              </div>
            ))}
        </div>
      </div>
      <ResizablePanel
        side="right"
        defaultWidth={320}
        minWidth={200}
        maxWidth={600}
        storageKey="aira-panel-width"
        collapsed={rightCollapsed}
      >
        <RightPanel onViewFile={openFile} />
      </ResizablePanel>
    </div>
  );
}
