import { useEffect, useRef, useState } from 'react';
import { useProjectStore } from '../../stores/project';
import { usePreferencesStore } from '../../stores/preferences';
import { useT } from '../../useT';
import { NewProjectModal } from './NewProjectModal';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { ProjectSettingsPane } from './ProjectSettingsPane';
import { SettingsPane } from '../settings/SettingsPane';
import { settingsApi } from '../../api/client';

const PROJECT_ORDER_KEY = 'aira-project-order';

function loadProjectOrder(): string[] {
  try {
    const stored = localStorage.getItem(PROJECT_ORDER_KEY);
    if (!stored) return [];
    const order: unknown = JSON.parse(stored);
    if (Array.isArray(order) && order.every((id) => typeof id === 'string')) return order;
    console.warn('[Sidebar] Invalid saved project order');
  } catch (error) {
    console.warn('[Sidebar] Could not load project order:', error);
  }
  return [];
}

export function Sidebar({ onToggle }: { onToggle: () => void }) {
  const { projects, activeProjectId, loading, fetchProjects, setActiveProject, projectSkills } =
    useProjectStore();
  const theme = usePreferencesStore((s) => s.theme);
  const t = useT();
  const [showNewModal, setShowNewModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showProjectSettings, setShowProjectSettings] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [projectOrder, setProjectOrder] = useState(loadProjectOrder);
  const [orderSaveError, setOrderSaveError] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const draggedProject = useRef<string | null>(null);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const light = theme === 'light';
  const orderIndex = new Map(projectOrder.map((id, index) => [id, index]));
  const orderedProjects = [...projects].sort(
    (a, b) => (orderIndex.get(a.id) ?? -1) - (orderIndex.get(b.id) ?? -1),
  );

  return (
    <div id="aira-sidebar" className="flex flex-col h-full p-3">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-start gap-1 min-w-0">
          <button
            onClick={onToggle}
            aria-label={t('sidebar.hide')}
            aria-expanded="true"
            aria-controls="aira-sidebar"
            title={t('sidebar.hide')}
            className={`text-xs px-1 py-1 ${light ? 'text-gray-500 hover:text-gray-800' : 'text-gray-400 hover:text-gray-200'}`}
          >
            ☰
          </button>
          <div>
            <h1 className={`text-lg font-bold ${light ? 'text-gray-900' : 'text-white'}`}>
              {t('sidebar.title')}
            </h1>
            <p className={`text-xs ${light ? 'text-gray-500' : 'text-gray-400'}`}>
              {t('sidebar.subtitle')}
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowNewModal(true)}
          className="px-2 py-1 text-xs bg-blue-600 hover:bg-blue-500 rounded text-white"
        >
          {t('sidebar.newProject')}
        </button>
      </div>
      <div className="flex justify-center mb-4">
        <img src="/AIRA_chibicara.png" alt="AIRA-α" className="w-54 h-54 object-contain" />
      </div>

      <div className="flex-1 overflow-y-auto space-y-1">
        {loading && <p className="text-xs text-gray-500">{t('sidebar.loading')}</p>}
        {orderSaveError && <p role="alert" className="text-xs text-red-500">{t('sidebar.orderSaveError')}</p>}
        {orderedProjects.map((project) => (
          <div
            key={project.id}
            data-testid="project-row"
            draggable
            title={t('sidebar.dragProject')}
            onDragStart={(event) => {
              draggedProject.current = project.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', project.id);
            }}
            onDragOver={(event) => {
              if (draggedProject.current && draggedProject.current !== project.id) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTarget(project.id);
              }
            }}
            onDrop={(event) => {
              const draggedId = draggedProject.current;
              if (!draggedId || draggedId === project.id) return;
              event.preventDefault();
              const next = orderedProjects.map((item) => item.id);
              const from = next.indexOf(draggedId);
              const to = next.indexOf(project.id);
              if (from < 0 || to < 0) return;
              next.splice(from, 1);
              next.splice(to, 0, draggedId);
              setProjectOrder(next);
              try {
                localStorage.setItem(PROJECT_ORDER_KEY, JSON.stringify(next));
                setOrderSaveError(false);
              } catch (error) {
                console.warn('[Sidebar] Could not save project order:', error);
                setOrderSaveError(true);
              }
              draggedProject.current = null;
              setDropTarget(null);
            }}
            onDragEnd={() => {
              draggedProject.current = null;
              setDropTarget(null);
            }}
            className={`group flex items-center rounded transition-colors cursor-grab active:cursor-grabbing ${dropTarget === project.id ? 'ring-2 ring-blue-400' : ''} ${
              activeProjectId === project.id
                ? light
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'bg-blue-600/20 text-blue-400 border border-blue-600/30'
                : light
                  ? 'text-gray-700 hover:bg-gray-100'
                  : 'text-gray-300 hover:bg-gray-800'
            }`}
          >
            <span aria-hidden="true" className="pl-1 text-gray-400">⋮⋮</span>
            <button
              data-testid="project-item"
              onClick={() => setActiveProject(project.id)}
              className="flex-1 text-left px-3 py-2 text-sm min-w-0"
            >
              <span className="block whitespace-normal wrap-anywhere">{project.name}</span>
              {projectSkills[project.id]?.length > 0 && (
                <span className={`block text-xs mt-0.5 truncate ${light ? 'text-blue-500' : 'text-blue-400'}`}>
                  {projectSkills[project.id].map((s) => s.name).join(', ')}
                </span>
              )}
              {project.last_activity && (
                <span className={`block text-xs mt-0.5 ${light ? 'text-gray-400' : 'text-gray-500'}`}>
                  {new Date(project.last_activity.endsWith('Z') ? project.last_activity : project.last_activity + 'Z').toLocaleString()}
                </span>
              )}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowProjectSettings(project.id);
              }}
              className={`opacity-0 group-hover:opacity-100 px-1 text-xs ${light ? 'text-gray-400 hover:text-gray-600' : 'text-gray-500 hover:text-gray-300'}`}
              title={t('project.settingsTitle')}
              aria-label={t('project.settingsTitle')}
            >
              ⚙
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(project.id);
              }}
              className="opacity-0 group-hover:opacity-100 px-1 text-xs text-red-400 hover:text-red-300"
              title={t('sidebar.deleteProject')}
              data-testid="delete-project-btn"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className={`mt-2 pt-2 border-t ${light ? 'border-gray-200' : 'border-gray-700'} flex items-center gap-2`}>
        <button
          onClick={() => setShowSettings(true)}
          className={`text-xs ${light ? 'text-gray-500 hover:text-gray-700' : 'text-gray-400 hover:text-gray-300'}`}
        >
          {t('sidebar.settings')}
        </button>
        <button
          disabled={cleaning}
          onClick={async () => {
            if (!confirm(t('settings.cleanProjectsConfirm'))) return;
            setCleaning(true);
            setCleanResult(null);
            try {
              const res = await settingsApi.cleanProjects();
              if (res.count > 0) {
                setCleanResult(`${res.count}${t('settings.cleanProjectsDone')}`);
              } else {
                setCleanResult(t('settings.cleanProjectsNone'));
              }
            } catch {
              setCleanResult('Error');
            }
            setCleaning(false);
            setTimeout(() => setCleanResult(null), 3000);
          }}
          className={`text-xs ${light ? 'text-gray-500 hover:text-gray-700' : 'text-gray-400 hover:text-gray-300'} disabled:opacity-50`}
          title={t('settings.cleanProjects')}
        >
          {cleaning ? t('settings.cleaning') : t('settings.cleanProjects')}
        </button>
        <button
          disabled={restarting}
          onClick={async () => {
            if (!confirm(t('settings.restartConfirm'))) return;
            setRestarting(true);
            try {
              await settingsApi.restart();
            } catch {
              // Expected — server shuts down
            }
          }}
          className={`text-xs ${light ? 'text-gray-500 hover:text-gray-700' : 'text-gray-400 hover:text-gray-300'} disabled:opacity-50`}
          title={t('settings.restart')}
        >
          {restarting ? t('settings.restarting') : t('settings.restart')}
        </button>
        {cleanResult && (
          <span className={`text-xs ${light ? 'text-gray-500' : 'text-gray-400'}`}>{cleanResult}</span>
        )}
      </div>

      {showNewModal && <NewProjectModal onClose={() => setShowNewModal(false)} />}
      {showSettings && <SettingsPane onClose={() => setShowSettings(false)} />}
      {showProjectSettings && (
        <ProjectSettingsPane
          projectId={showProjectSettings}
          onClose={() => {
            // Refresh skills for the project after settings change
            useProjectStore.getState().fetchProjectSkills(showProjectSettings);
            setShowProjectSettings(null);
          }}
        />
      )}
      {deleteTarget && (
        <DeleteProjectDialog
          projectId={deleteTarget}
          projectName={projects.find((p) => p.id === deleteTarget)?.name ?? ''}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
