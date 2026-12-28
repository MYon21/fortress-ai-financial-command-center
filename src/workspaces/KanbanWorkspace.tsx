import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Columns3, GripVertical, List, MessageSquare, Pencil, Plus, Search, X } from "lucide-react";
import { useFinance } from "../context/FinanceContext";
import type { KanbanColumnId, KanbanTask, PriorityLevel } from "../types/finance";

const COLUMNS: Array<{ id: KanbanColumnId; label: string; color: string }> = [
  { id: "backlog", label: "Backlog", color: "#8194AA" },
  { id: "todo", label: "To Do", color: "#007BFF" },
  { id: "in-progress", label: "In Progress", color: "#00D9FF" },
  { id: "awaiting-approval", label: "Awaiting Approval", color: "#FFD166" },
  { id: "blocked", label: "Blocked", color: "#FF355E" },
  { id: "verification", label: "Verification", color: "#8B5CF6" },
  { id: "completed", label: "Completed", color: "#B6FF00" },
];

const PRIORITY_STYLES: Record<PriorityLevel, string> = {
  critical: "text-[#FF355E]",
  high: "text-[#FFB020]",
  medium: "text-[#00D9FF]",
  low: "text-[#8194AA]",
};

export function KanbanWorkspace() {
  const { state, dataMode, moveKanbanTask, updateKanbanTask, addKanbanTask, addKanbanComment, autoGenerateKanbanTasks } = useFinance();

  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<PriorityLevel | "all">("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<KanbanColumnId | null>(null);

  // Edit draft state
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editPriority, setEditPriority] = useState<PriorityLevel>("medium");
  const [editAssignee, setEditAssignee] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editProgress, setEditProgress] = useState(0);

  // Create draft state
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newPriority, setNewPriority] = useState<PriorityLevel>("medium");
  const [newColumn, setNewColumn] = useState<KanbanColumnId>("todo");
  const [newAssignee, setNewAssignee] = useState("Maya Carter");
  const [newDue, setNewDue] = useState("2027-01-15");

  // Escape closes modals cleanly
  useEffect(() => {
    if (!selectedTaskId && !createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedTaskId(null);
        setCreateOpen(false);
        setEditMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedTaskId, createOpen]);

  const assignees = useMemo(
    () => Array.from(new Set(state.kanbanTasks.map((t) => t.assignee))),
    [state.kanbanTasks]
  );

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.kanbanTasks.filter((t) => {
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== "all" && t.assignee !== assigneeFilter) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.kanbanTasks, query, priorityFilter, assigneeFilter]);

  const selectedTask: KanbanTask | null =
    state.kanbanTasks.find((t) => t.id === selectedTaskId) || null;

  const openTaskModal = (task: KanbanTask, startEditing = false) => {
    setSelectedTaskId(task.id);
    setEditTitle(task.title);
    setEditDesc(task.description);
    setEditPriority(task.priority);
    setEditAssignee(task.assignee);
    setEditDue(task.dueDate);
    setEditProgress(task.progress);
    setEditMode(startEditing);
  };

  const handleShift = (task: KanbanTask, direction: -1 | 1) => {
    const idx = COLUMNS.findIndex((c) => c.id === task.column);
    const nextIdx = idx + direction;
    if (nextIdx >= 0 && nextIdx < COLUMNS.length) {
      moveKanbanTask(task.id, COLUMNS[nextIdx].id);
    }
  };

  const handleDropOnColumn = (colId: KanbanColumnId) => {
    if (dragTaskId) {
      const task = state.kanbanTasks.find((t) => t.id === dragTaskId);
      if (task && task.column !== colId) {
        moveKanbanTask(task.id, colId);
      }
    }
    setDragTaskId(null);
    setDragOverCol(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !editTitle.trim()) return;
    await updateKanbanTask(selectedTask.id, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      priority: editPriority,
      assignee: editAssignee.trim() || selectedTask.assignee,
      dueDate: editDue || selectedTask.dueDate,
      progress: Math.max(0, Math.min(100, editProgress)),
    });
    setEditMode(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await addKanbanTask({
      title: newTitle.trim(),
      description: newDesc.trim() || "Household financial action item.",
      priority: newPriority,
      column: newColumn,
      assignee: newAssignee.trim() || "Maya Carter",
      dueDate: newDue,
      progress: newColumn === "completed" ? 100 : 15,
      category: "Planning",
    });
    setNewTitle("");
    setNewDesc("");
    setCreateOpen(false);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !commentText.trim()) return;
    await addKanbanComment(selectedTask.id, "Household Member", commentText.trim());
    setCommentText("");
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Toolbar */}
      <div className="fortress-panel rounded-lg p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-lg font-bold tracking-[0.12em] text-[#EAF6FF] uppercase">
            Financial Action Center
          </h1>
          <p className="text-xs text-[#8194AA] mt-0.5">
            7-column workflow · Drag cards between columns, use arrow buttons, or switch to mobile List View
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Board / List View Toggle */}
          <div role="group" aria-label="Kanban layout view" className="flex items-center rounded-md border border-[#00D9FF]/30 bg-[#050A12] p-0.5">
            <button
              type="button"
              aria-pressed={viewMode === "board"}
              onClick={() => setViewMode("board")}
              className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "board" ? "bg-[#00D9FF]/20 text-[#EAF6FF]" : "text-[#8194AA] hover:text-[#EAF6FF]"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "list" ? "bg-[#00D9FF]/20 text-[#EAF6FF]" : "text-[#8194AA] hover:text-[#EAF6FF]"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>List</span>
            </button>
          </div>

          <div className="relative flex-1 min-w-[140px] sm:flex-none">
            <Search className="pointer-events-none h-3.5 w-3.5 text-[#8194AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tasks..."
              aria-label="Filter Kanban tasks"
              className="w-full sm:w-44 rounded-md border border-[#00D9FF]/30 bg-[#050A12] pl-8 pr-3 py-2 text-xs text-[#EAF6FF] focus:border-[#00D9FF]"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as PriorityLevel | "all")}
            aria-label="Filter by priority"
            className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF] focus:border-[#00D9FF]"
          >
            <option value="all">All Priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
            className="rounded-md border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF] focus:border-[#00D9FF]"
          >
            <option value="all">All Assignees</option>
            {assignees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => autoGenerateKanbanTasks()}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap ${
              dataMode === "python-sqlite"
                ? "border-[#8B5CF6]/70 bg-[#8B5CF6]/15 text-[#EAF6FF] hover:bg-[#8B5CF6]/25"
                : "border-[#00D9FF]/30 bg-[#050A12] text-[#8194AA] hover:text-[#EAF6FF]"
            }`}
          >
            Generate Tasks
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-[#00D9FF] px-3.5 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            New Task
          </button>
        </div>
      </div>

      {/* Board View (strictly self-contained horizontal scroll) */}
      {viewMode === "board" ? (
        <div className="w-full max-w-full min-w-0 overflow-x-auto pb-3">
          <div className="grid grid-flow-col auto-cols-[260px] gap-3 min-h-[460px]">
            {COLUMNS.map((col, colIndex) => {
              const tasks = filteredTasks.filter((t) => t.column === col.id);
              const isDropActive = dragOverCol === col.id;
              return (
                <section
                  key={col.id}
                  aria-label={`${col.label} column with ${tasks.length} tasks`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverCol !== col.id) setDragOverCol(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverCol === col.id) setDragOverCol(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnColumn(col.id);
                  }}
                  className={`fortress-panel flex flex-col rounded-lg p-3 transition-colors ${
                    isDropActive ? "border-[#00D9FF] bg-[#00D9FF]/10" : ""
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: col.color }} />
                      <h2 className="font-display text-[11px] font-bold tracking-[0.08em] text-[#EAF6FF] uppercase truncate">
                        {col.label}
                      </h2>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#8194AA]">{tasks.length}</span>
                  </div>

                  <div className="flex-1 space-y-2.5">
                    {tasks.length === 0 ? (
                      <div className="rounded border border-dashed border-[#00D9FF]/20 px-3 py-6 text-center text-[11px] text-[#8194AA]">
                        Drop task here
                      </div>
                    ) : (
                      tasks.map((task) => (
                        <article
                          key={task.id}
                          draggable
                          onDragStart={() => setDragTaskId(task.id)}
                          onDragEnd={() => {
                            setDragTaskId(null);
                            setDragOverCol(null);
                          }}
                          className={`rounded-md border border-[#00D9FF]/25 bg-[#050A12]/85 p-3 hover:border-[#00D9FF]/60 transition-all cursor-grab active:cursor-grabbing ${
                            dragTaskId === task.id ? "opacity-50" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num mb-1">
                            <span className={`flex items-center gap-1 uppercase font-semibold ${PRIORITY_STYLES[task.priority]}`}>
                              <GripVertical className="h-3 w-3 text-[#8194AA]" aria-hidden="true" />
                              {task.priority}
                            </span>
                            <span className="text-[#8194AA] truncate">{task.category}</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => openTaskModal(task)}
                            className="text-left text-xs font-semibold text-[#EAF6FF] hover:text-[#00D9FF] cursor-pointer block w-full wrap-anywhere"
                          >
                            {task.title}
                          </button>
                          <p className="text-[11px] text-[#8194AA] mt-1 line-clamp-2">{task.description}</p>

                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#081525]">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${task.progress}%`, backgroundColor: col.color }}
                            />
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[#8194AA]">
                            <span className="truncate">{task.assignee}</span>
                            <span className="font-mono-num shrink-0">{task.dueDate.slice(5)}</span>
                          </div>

                          {/* Keyboard-accessible column movement */}
                          <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-[#00D9FF]/15 pt-2">
                            <button
                              type="button"
                              disabled={colIndex === 0}
                              onClick={() => handleShift(task, -1)}
                              aria-label={`Move ${task.title} left`}
                              className="rounded border border-[#00D9FF]/30 p-1 text-[#00D9FF] hover:bg-[#00D9FF]/15 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>

                            <button
                              type="button"
                              onClick={() => openTaskModal(task)}
                              aria-label={`Open ${task.title} details and ${task.comments.length} comments`}
                              className="flex items-center gap-1 text-[10px] text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3" />
                              {task.comments.length}
                            </button>

                            <button
                              type="button"
                              disabled={colIndex === COLUMNS.length - 1}
                              onClick={() => handleShift(task, 1)}
                              aria-label={`Move ${task.title} right`}
                              className="rounded border border-[#00D9FF]/30 p-1 text-[#00D9FF] hover:bg-[#00D9FF]/15 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        /* Responsive Mobile-Friendly List View */
        <div className="space-y-3">
          {COLUMNS.map((col) => {
            const tasks = filteredTasks.filter((t) => t.column === col.id);
            if (tasks.length === 0) return null;
            return (
              <section key={col.id} className="fortress-panel rounded-lg p-3.5 space-y-2">
                <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                    <h2 className="font-display text-xs font-bold tracking-[0.1em] uppercase text-[#EAF6FF]">
                      {col.label}
                    </h2>
                  </div>
                  <span className="font-mono-num text-[11px] text-[#8194AA]">{tasks.length}</span>
                </div>
                <div className="divide-y divide-[#00D9FF]/12">
                  {tasks.map((task) => (
                    <div key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[10px] font-mono-num">
                          <span className={`uppercase font-semibold ${PRIORITY_STYLES[task.priority]}`}>
                            {task.priority}
                          </span>
                          <span className="text-[#8194AA]">{task.assignee}</span>
                          <span className="text-[#8194AA]">· Due {task.dueDate}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openTaskModal(task)}
                          className="text-left text-sm font-semibold text-[#EAF6FF] hover:text-[#00D9FF] cursor-pointer mt-0.5 wrap-anywhere"
                        >
                          {task.title}
                        </button>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Change column for ${task.title}`}
                          value={task.column}
                          onChange={(e) => moveKanbanTask(task.id, e.target.value as KanbanColumnId)}
                          className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1.5 text-xs text-[#EAF6FF]"
                        >
                          {COLUMNS.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => openTaskModal(task, dataMode !== "python-sqlite")}
                          aria-label={`Edit ${task.title}`}
                          className="rounded border border-[#00D9FF]/30 p-1.5 text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {filteredTasks.length === 0 && (
            <div className="fortress-panel rounded-lg p-6 text-center text-xs text-[#8194AA]">
              No tasks match your current filters.
            </div>
          )}
        </div>
      )}

      {/* Task Detail, Edit & Comments Modal */}
      {selectedTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Task details: ${selectedTask.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedTaskId(null);
              setEditMode(false);
            }
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-lg p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#00D9FF]/25 pb-3">
              <div className="min-w-0">
                <div className="font-mono-num text-[10px] uppercase text-[#00D9FF]">
                  {selectedTask.category} · {selectedTask.priority} priority
                </div>
                <h2 className="font-display text-base font-bold text-[#EAF6FF] mt-1 wrap-anywhere">
                  {selectedTask.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {dataMode !== "python-sqlite" && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!editMode) openTaskModal(selectedTask, true);
                      else setEditMode(false);
                    }}
                    aria-label="Toggle edit task details"
                    className="rounded border border-[#00D9FF]/30 p-1.5 text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTaskId(null);
                    setEditMode(false);
                  }}
                  aria-label="Close task detail"
                  className="rounded border border-[#00D9FF]/30 p-1.5 text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {editMode ? (
              <form onSubmit={handleSaveEdit} className="mt-3 space-y-3 text-xs">
                <div>
                  <label className="text-[#8194AA] block mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-[#EAF6FF]"
                  />
                </div>
                <div>
                  <label className="text-[#8194AA] block mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-[#EAF6FF]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[#8194AA] block mb-1">Priority</label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value as PriorityLevel)}
                      className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-[#EAF6FF]"
                    >
                      <option value="critical">Critical</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[#8194AA] block mb-1">Progress ({editProgress}%)</label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={editProgress}
                      onChange={(e) => setEditProgress(Number(e.target.value))}
                      className="w-full accent-[#00D9FF] mt-2"
                    />
                  </div>
                  <div>
                    <label className="text-[#8194AA] block mb-1">Assignee</label>
                    <input
                      type="text"
                      value={editAssignee}
                      onChange={(e) => setEditAssignee(e.target.value)}
                      className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-[#EAF6FF]"
                    />
                  </div>
                  <div>
                    <label className="text-[#8194AA] block mb-1">Due Date</label>
                    <input
                      type="date"
                      value={editDue}
                      onChange={(e) => setEditDue(e.target.value)}
                      className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-[#EAF6FF]"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditMode(false)}
                    className="rounded border border-[#00D9FF]/30 px-3 py-1.5 text-[#8194AA] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[#00D9FF] px-4 py-1.5 font-semibold text-[#050A12] cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="mt-3 text-sm text-[#EAF6FF]/90 wrap-anywhere">{selectedTask.description}</p>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#8194AA] block mb-1">Move to Column</span>
                    <select
                      value={selectedTask.column}
                      onChange={(e) => moveKanbanTask(selectedTask.id, e.target.value as KanbanColumnId)}
                      className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="text-[#8194AA] block mb-1">Assignee &amp; Due</span>
                    <div className="rounded border border-[#00D9FF]/20 bg-[#050A12] px-2.5 py-2 font-mono-num truncate">
                      {selectedTask.assignee} · {selectedTask.dueDate}
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="mt-5 border-t border-[#00D9FF]/20 pt-3">
              <h3 className="font-display text-[11px] font-bold tracking-wider text-[#EAF6FF] uppercase mb-2">
                Comments ({selectedTask.comments.length})
              </h3>
              <div className="space-y-2 max-h-40 overflow-y-auto mb-3">
                {selectedTask.comments.length === 0 ? (
                  <p className="text-xs text-[#8194AA]">No comments yet.</p>
                ) : (
                  selectedTask.comments.map((c) => (
                    <div key={c.id} className="rounded border border-[#00D9FF]/15 bg-[#050A12]/70 p-2.5 text-xs">
                      <div className="flex items-center justify-between text-[10px] text-[#8194AA]">
                        <span className="font-semibold text-[#00D9FF]">{c.author}</span>
                        <span className="font-mono-num">{c.timestamp}</span>
                      </div>
                      <p className="mt-1 text-[#EAF6FF] wrap-anywhere">{c.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleAddComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add note or update..."
                  className="flex-1 min-w-0 rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF] focus:border-[#00D9FF]"
                />
                <button
                  type="submit"
                  className="rounded bg-[#00D9FF] px-3.5 py-2 text-xs font-semibold text-[#050A12] hover:bg-[#3CE4FF] cursor-pointer shrink-0"
                >
                  Post
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* New Task Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Create action task"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <form onSubmit={handleCreate} className="fortress-panel-bright corner-bracket w-full max-w-md max-h-[88vh] overflow-y-auto rounded-lg p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/25 pb-2.5">
              <h2 className="font-display text-sm font-bold tracking-wider text-[#EAF6FF] uppercase">
                Create Action Task
              </h2>
              <button
                type="button"
                aria-label="Close create task dialog"
                onClick={() => setCreateOpen(false)}
                className="text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Task Title</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Refinance auto loan"
                className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
              />
            </div>
            <div>
              <label className="text-xs text-[#8194AA] block mb-1">Description</label>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional action details..."
                className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-xs text-[#EAF6FF]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-[#8194AA] block mb-1">Column</label>
                <select
                  value={newColumn}
                  onChange={(e) => setNewColumn(e.target.value as KanbanColumnId)}
                  className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-[#8194AA] block mb-1">Priority</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
                  className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-[#8194AA] block mb-1">Assignee</label>
                <input
                  type="text"
                  value={newAssignee}
                  onChange={(e) => setNewAssignee(e.target.value)}
                  className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
                />
              </div>
              <div>
                <label className="text-xs text-[#8194AA] block mb-1">Due Date</label>
                <input
                  type="date"
                  value={newDue}
                  onChange={(e) => setNewDue(e.target.value)}
                  className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-2 text-xs text-[#EAF6FF]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded border border-[#00D9FF]/30 px-3 py-2 text-xs text-[#8194AA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#050A12] cursor-pointer"
              >
                Create Task
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
