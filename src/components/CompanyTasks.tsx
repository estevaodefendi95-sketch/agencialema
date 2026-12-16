import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import { CalendarDays, ChevronLeft, ChevronRight, LayoutGrid, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TaskCardMini } from "@/components/TaskCardMini";
import { TaskCalendarView } from "@/components/TaskCalendarView";
import { NewTaskDialog } from "@/components/NewTaskDialog";
import TaskDetail from "@/components/TaskDetail";
import { useCalendarColorMode } from "@/hooks/useCalendarColorMode";
import { cn } from "@/lib/utils";

type Task = {
  id: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
  due_time: string | null;
  position: number;
  project_id: string;
  assigned_to: string | null;
  assignee_name: string | null;
  color: string | null;
  parent_task_id: string | null;
};
type Project = { id: string; name: string; is_default: boolean };
type Col = { slug: string; label: string; color: string; position: number };

const BASE_COLS: Col[] = [
  { slug: "a_fazer", label: "A Fazer", color: "#94a3b8", position: 0 },
  { slug: "em_andamento", label: "Em Andamento", color: "#3B82F6", position: 1 },
  { slug: "concluido", label: "Concluído", color: "#22c55e", position: 2 },
  { slug: "aprovado", label: "Aprovado", color: "#16a34a", position: 3 },
];
const COLOR_PALETTE = ["#94a3b8", "#3B82F6", "#22c55e", "#eab308", "#ef4444", "#a855f7", "#ec4899", "#f97316"];
const PRIORITY_DOT: Record<string, string> = { baixa: "bg-blue-500", media: "bg-yellow-500", alta: "bg-orange-500", urgente: "bg-red-500" };

// Tarefas do cliente: todas as tarefas dos projetos da empresa num só lugar,
// em Quadro ou Calendário, com filtro por projeto e criação de tarefa/projeto.
export function CompanyTasks({ companyId, companyName, canEdit }: { companyId: string; companyName: string; canEdit: boolean }) {
  const { toast } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [colsByProject, setColsByProject] = useState<Record<string, Col[]>>({});
  const [projectFilter, setProjectFilter] = useState<string>(() => localStorage.getItem(`company-tasks-project-${companyId}`) || "all");
  const [view, setView] = useState<"quadro" | "calendario">(() => (localStorage.getItem("company-tasks-view") as any) || "quadro");
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newDate, setNewDate] = useState<Date | undefined>();
  const { colorMode, setColorMode, getTaskColor } = useCalendarColorMode();

  const load = useCallback(async () => {
    const { data: ps } = await (supabase.from("projects") as any).select("id, name, is_default").eq("company_id", companyId).eq("archived", false).order("name");
    const plist = (ps || []) as Project[];
    setProjects(plist);
    const ids = plist.map((p) => p.id);
    if (ids.length === 0) {
      setTasks([]);
      return;
    }
    const [{ data: ts }, { data: cols }] = await Promise.all([
      supabase
        .from("tasks")
        .select("id, title, status, priority, due_date, due_time, position, project_id, assigned_to, assignee_name, color, parent_task_id")
        .in("project_id", ids)
        .is("parent_task_id", null),
      (supabase.from as any)("project_columns").select("project_id, slug, label, color, position").in("project_id", ids),
    ]);
    setTasks((ts || []) as Task[]);
    const map: Record<string, Col[]> = {};
    ((cols || []) as any[]).forEach((c) => (map[c.project_id] ||= []).push(c));
    setColsByProject(map);
  }, [companyId]);

  useEffect(() => {
    load();
  }, [load]);

  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.is_default ? "Geral" : p.name])), [projects]);
  const visible = useMemo(() => tasks.filter((t) => projectFilter === "all" || t.project_id === projectFilter), [tasks, projectFilter]);

  // Colunas = união (por slug) das colunas dos projetos visíveis.
  const columns = useMemo(() => {
    const bySlug = new Map<string, Col>();
    const hasRows = Object.keys(colsByProject).length > 0;
    if (!hasRows) BASE_COLS.forEach((c) => bySlug.set(c.slug, c));
    Object.values(colsByProject).forEach((list) => {
      list.forEach((c) => {
        const cur = bySlug.get(c.slug);
        if (!cur || c.position < cur.position) bySlug.set(c.slug, c);
      });
    });
    if (bySlug.size === 0) BASE_COLS.forEach((c) => bySlug.set(c.slug, c));
    return [...bySlug.values()].sort((a, b) => a.position - b.position);
  }, [colsByProject]);

  const changeFilter = (v: string) => {
    setProjectFilter(v);
    localStorage.setItem(`company-tasks-project-${companyId}`, v);
  };
  const changeView = (v: "quadro" | "calendario") => {
    setView(v);
    localStorage.setItem("company-tasks-view", v);
  };

  const onDragEnd = async (r: DropResult) => {
    if (!r.destination || r.destination.droppableId === r.source.droppableId) return;
    const task = tasks.find((t) => t.id === r.draggableId);
    if (!task) return;
    const slug = r.destination.droppableId;
    const projCols = colsByProject[task.project_id];
    if (projCols && projCols.length > 0 && !projCols.some((c) => c.slug === slug)) {
      toast({ title: "Esse projeto não tem essa coluna", description: projectName.get(task.project_id) || "", variant: "destructive" });
      return;
    }
    const prev = tasks;
    setTasks((p) => p.map((t) => (t.id === task.id ? { ...t, status: slug } : t)));
    const { error } = await supabase.from("tasks").update({ status: slug }).eq("id", task.id);
    if (error) {
      setTasks(prev);
      toast({ title: "Não foi possível mover a tarefa", variant: "destructive" });
    }
  };

  const toggleDone = async (t: Task, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const next = t.status === "concluido" ? "a_fazer" : "concluido";
    setTasks((p) => p.map((x) => (x.id === t.id ? { ...x, status: next } : x)));
    const { error } = await supabase.from("tasks").update({ status: next }).eq("id", t.id);
    if (error) load();
  };

  const calendarTasks = useMemo(
    () =>
      visible
        .filter((t): t is Task & { due_date: string } => !!t.due_date)
        .map((t) => ({ ...t, projects: { companies: { name: projectName.get(t.project_id) || companyName, logo_url: null } } })),
    [visible, projectName, companyName],
  );


  // ---- Colunas do cliente: valem para TODOS os projetos da empresa ----
  const [colDialog, setColDialog] = useState<{ slug?: string; label: string; color: string } | null>(null);
  const [savingCol, setSavingCol] = useState(false);
  const projectIds = projects.map((p) => p.id);

  // Garante que todo projeto tenha exatamente as mesmas colunas da união.
  const syncColumns = async () => {
    const inserts: any[] = [];
    projectIds.forEach((pid) => {
      const have = new Set((colsByProject[pid] || []).map((c) => c.slug));
      columns.forEach((c, idx) => {
        if (!have.has(c.slug)) inserts.push({ project_id: pid, slug: c.slug, label: c.label, color: c.color, position: idx });
      });
    });
    if (inserts.length) await (supabase.from as any)("project_columns").insert(inserts);
  };

  const failCol = () => toast({ title: "Não foi possível alterar as colunas", variant: "destructive" });

  const saveColumn = async () => {
    if (!colDialog || !colDialog.label.trim() || projectIds.length === 0) return;
    setSavingCol(true);
    try {
      await syncColumns();
      if (colDialog.slug) {
        const { error } = await (supabase.from as any)("project_columns")
          .update({ label: colDialog.label.trim(), color: colDialog.color })
          .eq("slug", colDialog.slug)
          .in("project_id", projectIds);
        if (error) throw error;
      } else {
        const slug = `coluna_${Date.now().toString(36)}`;
        const position = columns.reduce((m, c) => Math.max(m, c.position), -1) + 1;
        const { error } = await (supabase.from as any)("project_columns").insert(
          projectIds.map((pid) => ({ project_id: pid, slug, label: colDialog.label.trim(), color: colDialog.color, position })),
        );
        if (error) throw error;
      }
      setColDialog(null);
      await load();
    } catch {
      failCol();
    }
    setSavingCol(false);
  };

  const moveColumn = async (slug: string, dir: -1 | 1) => {
    const order = columns.map((c) => c.slug);
    const i = order.indexOf(slug);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    try {
      await syncColumns();
      await Promise.all(
        order.map((sl, idx) => (supabase.from as any)("project_columns").update({ position: idx }).eq("slug", sl).in("project_id", projectIds)),
      );
      await load();
    } catch {
      failCol();
    }
  };

  const deleteColumn = async (slug: string) => {
    const others = columns.filter((c) => c.slug !== slug);
    if (others.length === 0) {
      toast({ title: "O quadro precisa ter ao menos uma coluna", variant: "destructive" });
      return;
    }
    const count = tasks.filter((t) => t.status === slug).length;
    const col = columns.find((c) => c.slug === slug);
    const msg = count
      ? `Excluir a coluna "${col?.label}"? As ${count} tarefas dela vão para "${others[0].label}". Vale para todos os projetos do cliente.`
      : `Excluir a coluna "${col?.label}" de todos os projetos do cliente?`;
    if (!window.confirm(msg)) return;
    try {
      await syncColumns();
      if (count) {
        const { error } = await supabase.from("tasks").update({ status: others[0].slug }).eq("status", slug).in("project_id", projectIds);
        if (error) throw error;
      }
      const { error: e2 } = await (supabase.from as any)("project_columns").delete().eq("slug", slug).in("project_id", projectIds);
      if (e2) throw e2;
      await load();
    } catch {
      failCol();
    }
  };

  const openNew = (d?: Date) => {
    setNewDate(d);
    setNewOpen(true);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border p-0.5">
          {([
            ["quadro", LayoutGrid, "Quadro"],
            ["calendario", CalendarDays, "Calendário"],
          ] as const).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => changeView(v)}
              className={cn("flex items-center gap-1.5 rounded px-3 py-1 text-sm", view === v ? "bg-accent font-medium" : "text-muted-foreground")}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
        <Select value={projectFilter} onValueChange={changeFilter}>
          <SelectTrigger className="h-9 w-56 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os projetos</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>{p.is_default ? "Geral (sem projeto)" : p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{visible.length} {visible.length === 1 ? "tarefa" : "tarefas"}</span>
        {canEdit && (
          <Button size="sm" className="ml-auto gap-1" onClick={() => openNew()}>
            <Plus className="h-4 w-4" /> Nova tarefa
          </Button>
        )}
      </div>

      {view === "quadro" ? (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {columns.map((col) => {
              const list = visible.filter((t) => t.status === col.slug).sort((a, b) => a.position - b.position);
              return (
                <div key={col.slug} className="w-[270px] shrink-0 rounded-lg bg-muted/40 p-2">
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <span className="h-3 w-3 rounded-full" style={{ background: col.color }} />
                    <span className="text-sm font-medium">{col.label}</span>
                    <Badge variant="secondary" className="ml-auto">{list.length}</Badge>
                    {canEdit && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" className="rounded p-1 hover:bg-accent" aria-label={`Opções da coluna ${col.label}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setColDialog({ slug: col.slug, label: col.label, color: col.color })}>
                            <Pencil className="mr-2 h-4 w-4" /> Editar coluna
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => moveColumn(col.slug, -1)}>
                            <ChevronLeft className="mr-2 h-4 w-4" /> Mover para a esquerda
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => moveColumn(col.slug, 1)}>
                            <ChevronRight className="mr-2 h-4 w-4" /> Mover para a direita
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive" onClick={() => deleteColumn(col.slug)}>
                            <Trash2 className="mr-2 h-4 w-4" /> Excluir coluna
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <Droppable droppableId={col.slug}>
                    {(prov, snap) => (
                      <div ref={prov.innerRef} {...prov.droppableProps} className={cn("min-h-[60px] space-y-2 rounded-md", snap.isDraggingOver && "bg-accent/40")}>
                        {list.map((t, idx) => (
                          <Draggable key={t.id} draggableId={t.id} index={idx} isDragDisabled={!canEdit}>
                            {(p) => (
                              <div ref={p.innerRef} {...p.draggableProps} {...p.dragHandleProps} className="rounded-md border bg-card p-2.5 shadow-sm">
                                <TaskCardMini
                                  title={t.title}
                                  completed={t.status === "concluido"}
                                  onTitleClick={() => setSelectedTask(t.id)}
                                  badgesRow={
                                    <>
                                      <span className={cn("h-2 w-2 rounded-full", PRIORITY_DOT[t.priority] || "bg-muted")} />
                                      <Badge variant="outline" className="max-w-[140px] truncate text-[10px]">{projectName.get(t.project_id)}</Badge>
                                      {t.due_date && <span className="text-xs text-muted-foreground">{format(parseISO(t.due_date), "dd/MM")}</span>}
                                    </>
                                  }
                                  assignee={t.assignee_name ? { name: t.assignee_name } : null}
                                />
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {prov.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              );
            })}
            {canEdit && (
              <button
                type="button"
                onClick={() => setColDialog({ label: "", color: COLOR_PALETTE[1] })}
                className="flex h-10 w-[200px] shrink-0 items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-accent/40"
              >
                <Plus className="h-4 w-4" /> Nova coluna
              </button>
            )}
          </div>
        </DragDropContext>
      ) : (
        <TaskCalendarView
          tasks={calendarTasks}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          getTaskColor={(t) =>
            getTaskColor({ manualColor: t.color, companyId: t.project_id, assignedTo: t.assigned_to, assigneeName: t.assignee_name })
          }
          onOpenTask={(t) => setSelectedTask(t.id)}
          onCreate={(d) => openNew(d)}
          onToggleComplete={(t, e) => toggleDone(t, e)}
          canEdit={canEdit}
          renderTaskMeta={(t) => <span className="text-xs text-muted-foreground">{projectName.get(t.project_id)}</span>}
          storageKey="company-cal-view-mode"
        />
      )}

      <NewTaskDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        defaultCompanyId={companyId}
        defaultProjectId={projectFilter !== "all" ? projectFilter : undefined}
        defaultDate={newDate}
        onCreated={() => load()}
      />
      {selectedTask && (
        <TaskDetail taskId={selectedTask} onClose={() => { setSelectedTask(null); load(); }} onTaskDeleted={load} />
      )}

      <Dialog open={!!colDialog} onOpenChange={(o) => !o && setColDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{colDialog?.slug ? "Editar coluna" : "Nova coluna"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">A coluna vale para todos os projetos de {companyName}.</p>
          <Input
            autoFocus
            value={colDialog?.label || ""}
            onChange={(e) => setColDialog((d) => (d ? { ...d, label: e.target.value } : d))}
            placeholder="Nome da coluna"
          />
          <div className="flex flex-wrap gap-2">
            {COLOR_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Cor ${c}`}
                onClick={() => setColDialog((d) => (d ? { ...d, color: c } : d))}
                className={cn("h-7 w-7 rounded-full border-2", colDialog?.color === c ? "border-foreground" : "border-transparent")}
                style={{ background: c }}
              />
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setColDialog(null)}>Cancelar</Button>
            <Button onClick={saveColumn} disabled={savingCol || !colDialog?.label.trim()}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
