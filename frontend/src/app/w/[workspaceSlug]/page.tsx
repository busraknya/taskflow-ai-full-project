'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { FolderPlus, Plus, Search, Settings2, Sparkles, X } from 'lucide-react';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { PRIORITY_LABEL, STATUS_LABEL, TASK_STATUSES, type TaskStatus } from '@/lib/labels';
import type { RiskModelStatus } from '@/lib/risk';
import type { BoardTask, ColumnPage, Member, Project } from '@/lib/tasks';
import { useWorkspace } from '@/lib/workspace';
import { useAuthStore } from '@/store/useAuthStore';
import { PageHeader } from '@/components/layout/AppShell';
import { KanbanColumn } from '@/components/kanban/KanbanColumn';
import { TaskModal, type NewTask } from '@/components/kanban/TaskModal';
import { TaskDetailModal } from '@/components/kanban/TaskDetailModal';
import { CreateProjectModal } from '@/components/projects/CreateProjectModal';
import { ProjectSettingsModal } from '@/components/projects/ProjectSettingsModal';
import { RiskModelModal } from '@/components/workspaces/RiskModelModal';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { useFeedback } from '@/components/ui/Feedback';
import { PageLoader } from '@/components/ui/Spinner';

type Board = Record<TaskStatus, ColumnPage>;
const EMPTY_PAGE: ColumnPage = { items: [], nextCursor: null };
const EMPTY_BOARD: Board = { TODO: EMPTY_PAGE, IN_PROGRESS: EMPTY_PAGE, IN_REVIEW: EMPTY_PAGE, DONE: EMPTY_PAGE };

/** Server-side filters; empty values mean "any". */
interface Filters {
  q: string;
  assigneeId: string;
  priority: string;
}
const NO_FILTERS: Filters = { q: '', assigneeId: '', priority: '' };
const filterParams = (f: Filters) => ({
  q: f.q.trim() || undefined,
  assigneeId: f.assigneeId || undefined,
  priority: f.priority || undefined,
});

const errorBody = (err: unknown) => (err as { response?: { data?: ApiErrorBody } }).response?.data;

export default function BoardPage() {
  const { workspace, canManage, canEdit } = useWorkspace();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  // Search text is applied shortly after typing stops.
  const [searchText, setSearchText] = useState('');
  // Read by fetchColumn so a filter change does not recreate the loaders
  // (which would reload the projects and reset the selected project).
  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);
  const currentUserId = useAuthStore((state) => state.user?.id ?? null);
  const { toast, confirm } = useFeedback();

  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [board, setBoard] = useState<Board>(EMPTY_BOARD);
  const [boardLoading, setBoardLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState<TaskStatus | null>(null);
  const [error, setError] = useState('');
  const [riskModelStatus, setRiskModelStatus] = useState<RiskModelStatus | null>(null);

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  // ?task=<id> opens that task, for example from an assignment email.
  const searchParams = useSearchParams();
  const [activeTaskId, setActiveTaskId] = useState<string | null>(() => searchParams.get('task'));

  // Ignores responses for a project the user has already switched away from.
  const boardRequest = useRef(0);

  const fetchColumn = useCallback(
    (project: string, status: TaskStatus, cursor?: string) =>
      api
        .get<ColumnPage>(`/workspaces/${workspace.id}/tasks`, {
          params: { projectId: project, status, cursor, ...filterParams(filtersRef.current) },
        })
        .then((res) => res.data),
    [workspace.id],
  );

  /** Loads the first page of every column; later pages load on demand. */
  const loadBoard = useCallback(
    async (project: string) => {
      const request = ++boardRequest.current;
      setBoardLoading(true);
      try {
        const pages = await Promise.all(TASK_STATUSES.map((status) => fetchColumn(project, status)));
        if (request !== boardRequest.current) return;
        setBoard(Object.fromEntries(TASK_STATUSES.map((status, i) => [status, pages[i]])) as Board);
        setError('');
      } catch {
        if (request === boardRequest.current) setError('Tasks could not be loaded. Check your connection and try again.');
      } finally {
        if (request === boardRequest.current) setBoardLoading(false);
      }
    },
    [fetchColumn],
  );

  const loadProjects = useCallback(
    (select?: string) =>
      api.get<Project[]>(`/workspaces/${workspace.id}/projects`).then(
        (res) => {
          setProjects(res.data);
          const next = select ?? res.data[0]?.id ?? null;
          setProjectId(next);
          if (next) void loadBoard(next);
        },
        () => {
          setProjects((current) => current ?? []);
          setError('Projects could not be loaded. Check your connection and try again.');
        },
      ),
    [workspace.id, loadBoard],
  );

  useEffect(() => {
    void loadProjects();
    api
      .get<Member[]>(`/workspaces/${workspace.id}/members`)
      .then((res) => setMembers(res.data))
      .catch(() => setMembers([]));
    api
      .get<RiskModelStatus>(`/workspaces/${workspace.id}/risk-model`)
      .then((res) => setRiskModelStatus(res.data))
      .catch(() => setRiskModelStatus(null));
  }, [workspace.id, loadProjects]);

  // Reload the board when the filters change (the first load comes from loadProjects).
  const filtersKey = JSON.stringify(filters);
  const [appliedKey, setAppliedKey] = useState(filtersKey);
  useEffect(() => {
    if (filtersKey === appliedKey || !projectId) return;
    const timer = setTimeout(() => {
      setAppliedKey(filtersKey);
      void loadBoard(projectId);
    }, 0);
    return () => clearTimeout(timer);
  }, [filtersKey, appliedKey, projectId, loadBoard]);

  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.q === searchText ? f : { ...f, q: searchText })), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const saveProject = async (changes: { name: string; description: string }) => {
    if (!projectId) return;
    await api.patch(`/workspaces/${workspace.id}/projects/${projectId}`, changes);
    toast('Project updated.');
    setProjectSettingsOpen(false);
    await loadProjects(projectId);
  };

  const deleteProject = async () => {
    if (!projectId) return;
    const target = projects?.find((p) => p.id === projectId);
    const ok = await confirm({
      title: `Delete “${target?.name ?? 'this project'}”?`,
      description: 'Its board and tasks will no longer be shown to anyone.',
      confirmLabel: 'Delete project',
      destructive: true,
    });
    if (!ok) return;
    await api.delete(`/workspaces/${workspace.id}/projects/${projectId}`);
    toast('Project deleted.');
    setProjectSettingsOpen(false);
    await loadProjects();
  };

  const loadMore = async (status: TaskStatus) => {
    const cursor = board[status].nextCursor;
    if (!projectId || !cursor) return;
    setLoadingMore(status);
    try {
      const page = await fetchColumn(projectId, status, cursor);
      setBoard((prev) => {
        // A task whose position changed meanwhile can reappear; keep one copy.
        const loaded = new Set(prev[status].items.map((t) => t.id));
        const items = [...prev[status].items, ...page.items.filter((t) => !loaded.has(t.id))];
        return { ...prev, [status]: { items, nextCursor: page.nextCursor } };
      });
    } catch {
      toast('More tasks could not be loaded. Try again.', 'error');
    } finally {
      setLoadingMore(null);
    }
  };

  const moveTask = async (task: BoardTask, next: TaskStatus) => {
    try {
      await api.patch(`/workspaces/${workspace.id}/tasks/${task.id}`, { status: next, version: task.version });
      toast(`Moved “${task.title}” to ${STATUS_LABEL[next]}.`);
    } catch (err) {
      toast(getErrorMessage(errorBody(err)), 'error');
    }
    if (projectId) void loadBoard(projectId);
  };

  const createTask = async (task: NewTask) => {
    if (!projectId) return;
    await api.post(`/workspaces/${workspace.id}/tasks`, {
      title: task.title,
      description: task.description || undefined,
      projectId,
      priority: task.priority,
      assigneeId: task.assigneeId || undefined,
      // A calendar date (YYYY-MM-DD): stored as a date-only due date ending
      // in the workspace time zone.
      dueDate: task.dueDate || undefined,
    });
    toast('Task created.');
    void loadBoard(projectId);
  };

  const createProject = async (name: string, description: string) => {
    const res = await api.post<Project>(`/workspaces/${workspace.id}/projects`, { name, description: description || undefined });
    toast(`Project “${res.data.name}” created.`);
    await loadProjects(res.data.id);
  };

  if (projects === null) return <PageLoader label="Loading board…" />;

  const project = projects.find((p) => p.id === projectId) ?? null;

  return (
    <>
      <PageHeader
        title={project?.name ?? 'Board'}
        description={workspace.name}
        actions={
          <>
            {projects.length > 1 && (
              <div className="w-48">
                <label htmlFor="project-switcher" className="sr-only">
                  Project
                </label>
                <Select
                  id="project-switcher"
                  value={projectId ?? ''}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    void loadBoard(e.target.value);
                  }}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <Button variant="ghost" onClick={() => setRiskModalOpen(true)} aria-label="Delay-risk model" title="Delay-risk model">
              <Sparkles size={16} aria-hidden="true" />
              <span className="hidden lg:inline">Delay-risk model</span>
            </Button>
            {canManage && project && (
              <Button variant="ghost" icon onClick={() => setProjectSettingsOpen(true)} aria-label="Project settings" title="Project settings">
                <Settings2 size={16} aria-hidden="true" />
              </Button>
            )}
            {canManage && (
              <Button onClick={() => setProjectModalOpen(true)} aria-label="New project" title="New project">
                <FolderPlus size={16} aria-hidden="true" />
                <span className="hidden lg:inline">New project</span>
              </Button>
            )}
            {canEdit && project && (
              <Button variant="primary" onClick={() => setTaskModalOpen(true)}>
                <Plus size={16} aria-hidden="true" />
                New task
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <Alert message={error} />

        {!project ? (
          <EmptyState
            title="No projects yet"
            description={
              canManage
                ? 'Projects group related tasks on their own board. Create one to start adding tasks.'
                : 'An owner or admin needs to create a project before tasks can be added.'
            }
            action={
              canManage && (
                <Button variant="primary" onClick={() => setProjectModalOpen(true)}>
                  Create a project
                </Button>
              )
            }
          />
        ) : (
          <>
          <div role="search" className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-subtle" />
              <label htmlFor="task-search" className="sr-only">
                Search tasks
              </label>
              <Input id="task-search" type="search" placeholder="Search tasks" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="pl-9" />
            </div>
            <div className="w-40">
              <label htmlFor="filter-assignee" className="sr-only">
                Assignee
              </label>
              <Select id="filter-assignee" value={filters.assigneeId} onChange={(e) => setFilters((f) => ({ ...f, assigneeId: e.target.value }))}>
                <option value="">Anyone</option>
                {members
                  .filter((m) => m.status !== 'PENDING')
                  .map((m) => (
                    <option key={m.user.id} value={m.user.id}>
                      {m.user.fullName ?? m.user.email}
                    </option>
                  ))}
              </Select>
            </div>
            <div className="w-36">
              <label htmlFor="filter-priority" className="sr-only">
                Priority
              </label>
              <Select id="filter-priority" value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}>
                <option value="">Any priority</option>
                {[3, 2, 0, 1].map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </Select>
            </div>
            {(searchText || filters.assigneeId || filters.priority) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchText('');
                  setFilters(NO_FILTERS);
                }}
              >
                <X size={14} aria-hidden="true" />
                Clear filters
              </Button>
            )}
          </div>
          <div className={`-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 transition-opacity ${boardLoading ? 'opacity-60' : ''}`} aria-busy={boardLoading}>
            {TASK_STATUSES.map((status) => (
              <KanbanColumn
                key={status}
                status={status}
                tasks={board[status].items}
                hasMore={board[status].nextCursor !== null}
                loadingMore={loadingMore === status}
                canEdit={canEdit}
                onLoadMore={() => loadMore(status)}
                onOpen={setActiveTaskId}
                onMove={moveTask}
              />
            ))}
          </div>
          </>
        )}
      </div>

      <ProjectSettingsModal
        project={projectSettingsOpen ? project : null}
        onClose={() => setProjectSettingsOpen(false)}
        onSave={saveProject}
        onDelete={deleteProject}
      />
      <TaskModal open={taskModalOpen} onClose={() => setTaskModalOpen(false)} onSubmit={createTask} members={members} />
      <CreateProjectModal open={projectModalOpen} onClose={() => setProjectModalOpen(false)} onSubmit={createProject} />
      <RiskModelModal
        isOpen={riskModalOpen}
        onClose={() => setRiskModalOpen(false)}
        workspaceId={workspace.id}
        canManage={canManage}
        onStatusChange={setRiskModelStatus}
      />
      <TaskDetailModal
        taskId={activeTaskId}
        workspaceId={workspace.id}
        riskModelStatus={riskModelStatus}
        currentUserId={currentUserId}
        canEdit={canEdit}
        canManageAllComments={canManage}
        members={members}
        onClose={() => setActiveTaskId(null)}
        onChanged={() => projectId && loadBoard(projectId)}
      />
    </>
  );
}
