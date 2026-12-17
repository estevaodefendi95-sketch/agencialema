import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterTrigger } from "@/components/FilterTrigger";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { LayoutGrid, List, CalendarDays, FolderKanban, Filter, CheckSquare, User, Plus, GripVertical, CornerDownRight, Check, X } from "lucide-react";
import { formatDueTime } from "@/lib/taskReminders";
import { AssigneeAvatar } from "@/components/AssigneeAvatar";
import TaskDetail from "@/components/TaskDetail";
import { TaskAssigneeChip } from "@/components/TaskAssigneeChip";
import { NewTaskDialog } from "@/components/NewTaskDialog";
import { KanbanCardBody } from "@/components/KanbanCardBody";
import { ColorSwatchPicker } from "@/components/ColorSwatchPicker";
import { TaskCalendarView } from "@/components/TaskCalendarView";
import { ToastAction } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { getEntityColor, PROJECT_COLOR_PALETTE } from "@/lib/colorPalette";
import { useCalendarColorMode } from "@/hooks/useCalendarColorMode";
import { useScrollSnapIndex } from "@/hooks/useScrollSnapIndex";
import {
  format, isSameDay,
  addDays, isAfter, isBefore, parseISO,
} from "date-fns";
import { ptBR } from "date-fns/locale";

type Task = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: "baixa" | "media" | "alta" | "urgente";
  due_date: string | null;
  due_time: string | null;
  assigned_to: string | null;
  project_id: string | null;
  created_by: string | null;
  parent_task_id: string | null;
  position: number;
  day_order: number | null;
  created_at: string;
  color: string | null;
  projects: { name: string; company_id: string; color: string | null; companies: { id: string; name: string; logo_url: string | null; color: string | null } | null } | null;
  assignee?: { full_name: string | null; nickname: string | null; avatar_url: string | null; color: string | null } | null;
};

type Profile = { id: string; full_name: string | null; nickname: string | null; avatar_url: string | null };

type StatusColumn = { slug: string; label: string; color: string; position: number };

// Fallback usado apenas se a busca de project_columns falhar ou vier vazia
const DEFAULT_STATUS_COLUMNS: StatusColumn[] = [
  { slug: "a_fazer", label: "A Fazer", color: "#94a3b8", position: 0 },
  { slug: "em_andamento", label: "Em Andamento", color: "#3B82F6", position: 1 },
  { slug: "em_revisao", label: "Em Revisão", color: "#a855f7", position: 2 },
  { slug: "concluido", label: "Concluído", color: "#22c55e", position: 3 },
];

// Tarefas pessoais não têm project_columns (não pertencem a nenhum projeto),
// então usam sempre este conjunto fixo de 4 colunas.
const PERSONAL_STATUS_COLUMNS: StatusColumn[] = [
  { slug: "a_fazer", label: "A Fazer", color: "#94a3b8", position: 0 },
  { slug: "em_andamento", label: "Em Andamento", color: "#3B82F6", position: 1 },
  { slug: "concluido", label: "Concluído", color: "#22c55e", position: 2 },
  { slug: "aprovado", label: "Aprovado", color: "#a855f7", position: 3 },
];

const PRIORITY_COLOR: Record<string, string> = {
  baixa: "bg-blue-500",
  media: "bg-yellow-500",
  alta: "bg-orange-500",
  urgente: "bg-red-500",
};
// Mesmo mapa de PRIORITY_COLORS do KanbanBoard.tsx, usado só no badge de
// prioridade da visão Cards pra bater com o card do Kanban.
const PRIORITY_BADGE_BG: Record<string, string> = {
  baixa: "bg-muted text-muted-foreground",
  media: "bg-primary/20 text-primary",
  alta: "bg-warning/20 text-warning",
  urgente: "bg-destructive/20 text-destructive",
};
const PRIORITY_LABEL: Record<string, string> = {
  baixa: "Baixa", media: "Média", alta: "Alta", urgente: "Urgente",
};

// Ordem das tarefas dentro de um dia: day_order (drag-and-drop) primeiro,
// depois horário, depois criação — sem day_order (null), fica sempre por
// último dentro do critério seguinte.
function compareDayOrder(a: Task, b: Task): number {
  if (a.day_order != null && b.day_order != null && a.day_order !== b.day_order) return a.day_order - b.day_order;
  if (a.day_order != null && b.day_order == null) return -1;
  if (a.day_order == null && b.day_order != null) return 1;
  if (a.due_time && b.due_time && a.due_time !== b.due_time) return a.due_time.localeCompare(b.due_time);
  if (a.due_time && !b.due_time) return -1;
  if (!a.due_time && b.due_time) return 1;
  return a.created_at.localeCompare(b.created_at);
}

type ViewMode = "cards" | "lista" | "calendario";

export default function MyTasks() {
  const { user, isAdmin, canEdit, avatarUrl } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const [view, setView] = useState<ViewMode>(() => (new URLSearchParams(window.location.search).get("view") as ViewMode) || (localStorage.getItem("mytasks-view") as ViewMode) || "cards");
  const { colorMode, setColorMode, getTaskColor: getTaskColorForMode } = useCalendarColorMode();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [boardDragging, setBoardDragging] = useState(false);

  // Deep link (?task=<id>) usado por notificações e pelo Dashboard — abre a
  // tarefa direto ao carregar a página. O TaskDetail já busca a tarefa pelo
  // id sozinho, então não precisa checar se ela já está na lista carregada.
  useEffect(() => {
    const taskParam = searchParams.get("task");
    if (taskParam) setSelectedTaskId(taskParam);
  }, [searchParams]);

  const clearTaskParam = () => {
    if (!searchParams.get("task")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("task");
    setSearchParams(next, { replace: true });
  };
  const [statusColumns, setStatusColumns] = useState<StatusColumn[]>(DEFAULT_STATUS_COLUMNS);
  const { containerRef: boardScrollRef, activeIndex: activeColIndex, scrollToIndex: scrollToCol } = useScrollSnapIndex<HTMLDivElement>(statusColumns.length);
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<Profile[]>([]);
  const [selectedUser, setSelectedUser] = useState<string>(user?.id || "");

  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [dueFilter, setDueFilter] = useState<string>(() => searchParams.get("due") || "all");
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Nova tarefa
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskDefaults, setNewTaskDefaults] = useState<{ date?: Date; statusSlug?: string; personal?: boolean }>({});
  // Prazo da última tarefa criada — o calendário pula pro período dela.
  const [calendarFocusDate, setCalendarFocusDate] = useState<Date | null>(null);

  const changeView = (v: ViewMode) => {
    if (!v) return;
    setView(v);
    localStorage.setItem("mytasks-view", v);
  };

  useEffect(() => {
    if (user) setSelectedUser(user.id);
  }, [user]);

  useEffect(() => {
    if (isAdmin) loadMembers();
  }, [isAdmin]);

  useEffect(() => {
    if (selectedUser) loadTasks(selectedUser);
  }, [selectedUser]);

  function openNewTaskDialog(prefillDate?: Date, statusSlug?: string, personal?: boolean) {
    setNewTaskDefaults({ date: prefillDate, statusSlug, personal });
    setNewTaskOpen(true);
  }

  // No calendário, o tipo (projeto/pessoal) só se escolhe dentro do próprio
  // NewTaskDialog — `direct` faz o botão abrir o diálogo direto (aba de
  // projeto), sem o menu de escolha. Fora do calendário (Cards), mantém o
  // menu de escolha de sempre.
  function NewTaskMenu({ prefillDate, statusSlug, iconOnly, direct }: { prefillDate?: Date; statusSlug?: string; iconOnly?: boolean; direct?: boolean }) {
    if (direct) {
      return iconOnly ? (
        <button
          onClick={(e) => { e.stopPropagation(); openNewTaskDialog(prefillDate, statusSlug, false); }}
          className="opacity-0 group-hover:opacity-100 h-6 w-6 inline-flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-opacity"
          title="Nova tarefa"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      ) : (
        <Button className="gap-2" size="sm" onClick={() => openNewTaskDialog(prefillDate, statusSlug, false)}>
          <Plus className="h-4 w-4" /> Nova Tarefa
        </Button>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {iconOnly ? (
            <button
              onClick={(e) => e.stopPropagation()}
              className="opacity-0 group-hover:opacity-100 h-6 w-6 inline-flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-opacity"
              title="Nova tarefa"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Button className="gap-2" size="sm">
              <Plus className="h-4 w-4" /> Nova Tarefa
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => openNewTaskDialog(prefillDate, statusSlug, false)}>
            <FolderKanban className="h-4 w-4 mr-2" /> Tarefa de projeto
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openNewTaskDialog(prefillDate, statusSlug, true)}>
            <User className="h-4 w-4 mr-2" /> Tarefa pessoal
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  async function saveTaskColor(taskId: string, color: string | null) {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, color } : t)));
    await supabase.from("tasks").update({ color }).eq("id", taskId);
  }

  async function loadMembers() {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name, nickname, avatar_url, status")
      .eq("status", "aprovado")
      .order("full_name");
    setMembers((data || []) as Profile[]);
  }

  async function loadTasks(uid: string) {
    setLoading(true);
    const { data, error } = await supabase
      .from("tasks")
      .select("id, title, description, status, priority, due_date, due_time, assigned_to, created_by, parent_task_id, project_id, position, day_order, created_at, color, projects(name, company_id, color, companies(id, name, logo_url, color))")
      .eq("assigned_to", uid)
      .not("project_id", "is", null)
      .order("due_date", { ascending: true, nullsFirst: false });
    if (error) {
      console.error(error);
      toast({ title: "Erro ao carregar tarefas", variant: "destructive" });
    }

    // Tarefas onde o usuário é responsável adicional (não o principal).
    let extraTasks: Task[] = [];
    const { data: extraIds } = await (supabase.from as any)("task_assignees").select("task_id").eq("user_id", uid);
    const extraTaskIds = ((extraIds || []) as any[]).map((r) => r.task_id);
    if (extraTaskIds.length > 0) {
      const { data: extraData, error: extraError } = await supabase
        .from("tasks")
        .select("id, title, description, status, priority, due_date, due_time, assigned_to, created_by, parent_task_id, project_id, position, day_order, created_at, color, projects(name, company_id, color, companies(id, name, logo_url, color))")
        .in("id", extraTaskIds)
        .not("project_id", "is", null);
      if (extraError) console.error(extraError);
      extraTasks = (extraData || []) as any as Task[];
    }

    // Tarefas pessoais (sem projeto) só existem e são visíveis para quem criou,
    // então só entram na lista quando o próprio usuário logado está sendo exibido.
    let personalTasks: Task[] = [];
    if (user && uid === user.id) {
      const { data: personalData, error: personalError } = await supabase
        .from("tasks")
        .select("id, title, description, status, priority, due_date, due_time, assigned_to, created_by, parent_task_id, project_id, position, day_order, created_at, color")
        .is("project_id", null)
        .eq("created_by", user.id)
        .order("due_date", { ascending: true, nullsFirst: false });
      if (personalError) console.error(personalError);
      personalTasks = ((personalData || []) as any[]).map((t) => ({ ...t, projects: null })) as Task[];
    }

    const byId = new Map<string, Task>();
    [...((data || []) as any as Task[]), ...extraTasks, ...personalTasks].forEach((t) => byId.set(t.id, t));
    let taskList = Array.from(byId.values()).sort((a, b) => {
      if (!a.due_date && !b.due_date) return 0;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date.localeCompare(b.due_date);
    });

    const assigneeIds = Array.from(new Set(taskList.map((t) => t.assigned_to).filter(Boolean))) as string[];
    if (assigneeIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, nickname, avatar_url, color")
        .in("id", assigneeIds);
      const assigneeMap: Record<string, { full_name: string | null; nickname: string | null; avatar_url: string | null; color: string | null }> = {};
      (profiles || []).forEach((p: any) => {
        assigneeMap[p.id] = { full_name: p.full_name, nickname: p.nickname, avatar_url: p.avatar_url, color: p.color };
      });
      taskList = taskList.map((t) => ({ ...t, assignee: t.assigned_to ? assigneeMap[t.assigned_to] || null : null }));
    }

    setTasks(taskList);
    await loadStatusColumns(taskList);
    setLoading(false);
  }

  async function toggleTaskDone(task: Task, e?: React.MouseEvent) {
    e?.stopPropagation();
    const nextStatus = task.status === "concluido" ? "a_fazer" : "concluido";
    const previous = tasks;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    const { error } = await supabase.from("tasks").update({ status: nextStatus }).eq("id", task.id);
    if (error) {
      setTasks(previous);
      toast({ title: "Não foi possível atualizar a tarefa", description: error.message, variant: "destructive" });
    }
  }

  // Colunas reais dos projetos das tarefas carregadas (cada projeto tem as suas em project_columns,
  // que podem divergir do conjunto padrão do Kanban — inclusive colunas personalizadas).
  async function loadStatusColumns(taskList: Task[]) {
    const hasPersonalTasks = taskList.some((t) => !t.project_id);
    const projectIds = Array.from(new Set(taskList.map((t) => t.project_id).filter((id): id is string => !!id)));

    const bySlug = new Map<string, StatusColumn>();

    if (projectIds.length > 0) {
      const { data } = await supabase
        .from("project_columns")
        .select("project_id, slug, label, color, position")
        .in("project_id", projectIds);

      // Combina por slug: se dois projetos compartilham o mesmo slug (ex: "a_fazer"), mantém
      // só o registro de menor position; slugs exclusivos (colunas personalizadas) entram à parte.
      (data as any[] || []).forEach((c) => {
        const existing = bySlug.get(c.slug);
        if (!existing || c.position < existing.position) {
          bySlug.set(c.slug, { slug: c.slug, label: c.label, color: c.color, position: c.position });
        }
      });
    }

    if (bySlug.size === 0) {
      DEFAULT_STATUS_COLUMNS.forEach((c) => bySlug.set(c.slug, c));
    }

    if (hasPersonalTasks) {
      // Tarefas pessoais não têm project_columns — garante que as 4 colunas
      // padrão delas sempre existam, sem sobrescrever colunas reais.
      let nextPos = Math.max(-1, ...Array.from(bySlug.values()).map((c) => c.position)) + 1;
      PERSONAL_STATUS_COLUMNS.forEach((c) => {
        if (!bySlug.has(c.slug)) {
          bySlug.set(c.slug, { ...c, position: nextPos++ });
        }
      });
    }

    setStatusColumns(Array.from(bySlug.values()).sort((a, b) => a.position - b.position));
  }

  const statusLabel = (slug: string) => statusColumns.find((s) => s.slug === slug)?.label || slug;

  // Filters
  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.projects?.name) map.set(t.project_id, t.projects.name);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weekEnd = addDays(today, 7);

    return tasks.filter((t) => {
      if (projectFilter !== "all" && t.project_id !== projectFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (dueFilter !== "all") {
        if (dueFilter === "no_date") return !t.due_date;
        if (!t.due_date) return false;
        const d = parseISO(t.due_date);
        if (dueFilter === "today") return isSameDay(d, today);
        if (dueFilter === "week") return !isBefore(d, today) && !isAfter(d, weekEnd);
        if (dueFilter === "overdue") return isBefore(d, today) && t.status !== "concluido";
      }
      return true;
    });
  }, [tasks, projectFilter, priorityFilter, dueFilter]);

  const activeFilterCount = [projectFilter, priorityFilter, dueFilter].filter((f) => f !== "all").length;

  // Toggle complete
  async function toggleComplete(t: Task, done: boolean) {
    const newStatus = done ? "concluido" : "a_fazer";
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: newStatus } : x)));
    const { error } = await supabase.from("tasks").update({ status: newStatus }).eq("id", t.id);
    if (error) {
      toast({ title: "Erro ao atualizar", variant: "destructive" });
      setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: t.status } : x)));
    }
  }

  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const taskIdsKey = tasks.map((t) => t.id).join(",");
  useEffect(() => {
    if (!taskIdsKey) { setCommentCounts({}); return; }
    let cancelled = false;
    supabase.from("task_comments").select("task_id").in("task_id", taskIdsKey.split(",")).then(({ data }) => {
      if (cancelled) return;
      const m: Record<string, number> = {};
      ((data || []) as any[]).forEach((c) => { m[c.task_id] = (m[c.task_id] || 0) + 1; });
      setCommentCounts(m);
    });
    return () => { cancelled = true; };
  }, [taskIdsKey]);

  // DnD: change status by column
  async function onDragEnd(result: DropResult) {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;
    const newStatus = destination.droppableId;
    setTasks((prev) => prev.map((t) => (t.id === draggableId ? { ...t, status: newStatus } : t)));
    await supabase.from("tasks").update({ status: newStatus }).eq("id", draggableId);
  }

  // Calendar helpers
  const tasksByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    filteredTasks.forEach((t) => {
      if (!t.due_date) return;
      if (!map.has(t.due_date)) map.set(t.due_date, []);
      map.get(t.due_date)!.push(t);
    });
    map.forEach((list) => list.sort(compareDayOrder));
    return map;
  }, [filteredTasks]);
  // Tarefas com prazo, únicas que aparecem no calendário — tipadas com
  // due_date obrigatório pro TaskCalendarView.
  const calendarTasks = useMemo(
    () => filteredTasks.filter((t): t is Task & { due_date: string } => !!t.due_date),
    [filteredTasks],
  );

  // Tarefas sem prazo: painel "Sem data (N)" do calendário (arrastar pra um dia define o prazo).
  const undatedTasks = useMemo(() => filteredTasks.filter((t) => !t.due_date), [filteredTasks]);

  // Tarefa de projeto: só quem pode editar (independente de pra quem está
  // atribuída — antes restringia a "atribuída a mim", o que impedia
  // admin/editor de reorganizar a agenda de outra pessoa). Tarefa pessoal:
  // só o próprio autor.
  const canDragCalendarTask = (t: Task) => {
    if (!t.project_id) return t.created_by === user?.id;
    return canEdit;
  };

  // Reverte uma jogada de arrastar (usado pelo "Desfazer" do toast e por
  // erro de gravação).
  async function revertCalendarMove(updatedIds: string[], previous: Task[]) {
    setTasks(previous);
    for (const id of updatedIds) {
      const prevTask = previous.find((t) => t.id === id);
      if (!prevTask) continue;
      await supabase.from("tasks").update({ day_order: prevTask.day_order, due_date: prevTask.due_date } as any).eq("id", id);
    }
  }

  // Drag-and-drop do calendário: no mesmo dia, só reordena (day_order); em
  // outro dia, muda due_date preservando due_time e zerando
  // reminder_sent_at. Otimista, com reversão + toast se der erro; se der
  // certo e mudar de dia, toast "Movida para dd/MM" com Desfazer + registro
  // em task_history.
  async function onCalendarDragEnd(result: DropResult) {
    const { source, destination, draggableId } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const dragged = tasks.find((t) => t.id === draggableId);
    if (!dragged) return;

    const sourceDay = source.droppableId;
    const destDay = destination.droppableId;
    const sameDay = sourceDay === destDay;

    const destList = (tasksByDay.get(destDay) || []).filter((t) => t.id !== draggableId);
    destList.splice(destination.index, 0, dragged);

    const updates = destList.map((t, idx) => ({
      id: t.id,
      day_order: idx,
      ...(t.id === draggableId && !sameDay ? { due_date: destDay, reminder_sent_at: null as string | null } : {}),
    }));

    const previous = tasks;
    setTasks((prev) =>
      prev.map((t) => {
        const u = updates.find((x) => x.id === t.id);
        if (!u) return t;
        return { ...t, day_order: u.day_order, ...(u.due_date ? { due_date: u.due_date, reminder_sent_at: null } : {}) };
      }),
    );

    try {
      for (const u of updates) {
        const { id, ...payload } = u;
        const { error } = await supabase.from("tasks").update(payload as any).eq("id", id);
        if (error) throw error;
      }
    } catch (err: any) {
      setTasks(previous);
      toast({ title: "Não foi possível mover a tarefa", description: err.message, variant: "destructive" });
      return;
    }

    if (!sameDay) {
      const updatedIds = updates.map((u) => u.id);
      await supabase.from("task_history").insert({
        task_id: draggableId,
        user_id: user?.id,
        action: "Editou tarefa",
        details: { changes: ["Prazo atualizado"] },
      });
      toast({
        title: `Movida para ${format(new Date(`${destDay}T00:00:00`), "dd/MM")}`,
        action: (
          <ToastAction altText="Desfazer" onClick={() => revertCalendarMove(updatedIds, previous)}>
            Desfazer
          </ToastAction>
        ),
      });
    }
  }

  // Tarefas em Minhas Tarefas são todas do mesmo responsável (selectedUser),
  // então "Por Responsável" acaba dando a mesma cor pra tudo — ainda assim
  // mantém o toggle pra ficar consistente com os outros calendários.
  const getTaskColor = (task: Task) =>
    getTaskColorForMode({
      manualColor: task.color,
      companyId: task.projects?.company_id || "pessoal",
      companyColor: task.projects?.companies?.color,
      assignedTo: task.assigned_to,
    });

  const renderCalendarTaskMeta = (task: Task) => (
    <>
      {task.project_id ? (
        task.projects?.name && <p className="text-xs text-muted-foreground">{task.projects.name}</p>
      ) : (
        <Badge variant="outline" className="text-[10px]">Pessoal</Badge>
      )}
      {colorMode === "responsavel" && task.assignee && (
        <TaskAssigneeChip assignee={task.assignee} className="ml-auto" />
      )}
    </>
  );

  const selectedMember = members.find((m) => m.id === selectedUser);
  const selectedLabel = selectedUser === user?.id
    ? "Minhas tarefas"
    : `Tarefas de ${selectedMember?.nickname || selectedMember?.full_name || "usuário"}`;
  // Todo card da lista é do mesmo responsável (selectedUser), então o avatar
  // ao lado da cor é sempre o dele — vindo do próprio perfil quando é "Eu".
  const viewedAvatarUrl = selectedUser === user?.id ? avatarUrl : selectedMember?.avatar_url || null;
  const viewedName = selectedUser === user?.id ? "Eu" : (selectedMember?.nickname || selectedMember?.full_name || null);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-6 w-6 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{selectedLabel}</h1>
            <p className="text-sm text-muted-foreground">
              {filteredTasks.length} {filteredTasks.length === 1 ? "tarefa" : "tarefas"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {canEdit && <NewTaskMenu />}
          {isAdmin && (
          <Select value={selectedUser} onValueChange={setSelectedUser}>
            <SelectTrigger className="w-full sm:w-[260px] gap-2">
              <SelectValue placeholder="Ver tarefas de..." />
            </SelectTrigger>
            <SelectContent>
              {user && (() => {
                const me = members.find((m) => m.id === user.id);
                const myName = me?.nickname || me?.full_name || "Eu";
                return (
                  <SelectItem value={user.id}>
                    <span className="flex items-center gap-2">
                      <AssigneeAvatar url={me?.avatar_url} name={myName} />
                      {myName}
                    </span>
                  </SelectItem>
                );
              })()}
              {members.filter((m) => m.id !== user?.id).map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  <span className="flex items-center gap-2">
                    <AssigneeAvatar url={m.avatar_url} name={m.nickname || m.full_name} />
                    {m.nickname || m.full_name || m.id.slice(0, 8)}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          )}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 p-3 border rounded-lg bg-card">
        <ToggleGroup type="single" value={view} onValueChange={(v) => changeView(v as ViewMode)} variant="outline" size="sm">
          <ToggleGroupItem value="cards" className="gap-1.5"><LayoutGrid className="h-4 w-4" /> <span className="hidden sm:inline">Cards</span></ToggleGroupItem>
          <ToggleGroupItem value="lista" className="gap-1.5"><List className="h-4 w-4" /> <span className="hidden sm:inline">Lista</span></ToggleGroupItem>
          <ToggleGroupItem value="calendario" className="gap-1.5"><CalendarDays className="h-4 w-4" /> <span className="hidden sm:inline">Calendário</span></ToggleGroupItem>
        </ToggleGroup>

        <div className="h-6 w-px bg-border hidden sm:block" />

        <Button variant="outline" size="sm" className="gap-2 sm:hidden" onClick={() => setFiltersOpen((v) => !v)}>
          <Filter className="h-4 w-4" /> Filtros
          {activeFilterCount > 0 && (
            <Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-[10px]">{activeFilterCount}</Badge>
          )}
        </Button>

        <div className={cn("grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center w-full sm:w-auto", filtersOpen ? "grid" : "hidden sm:flex")}>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <FilterTrigger label="Projeto" active={projectFilter !== "all"} />
            <SelectContent>
              <SelectItem value="all">Todos os projetos</SelectItem>
              {projectOptions.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <FilterTrigger label="Prioridade" active={priorityFilter !== "all"} />
            <SelectContent>
              <SelectItem value="all">Todas prioridades</SelectItem>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={dueFilter} onValueChange={setDueFilter}>
            <FilterTrigger label="Prazo" active={dueFilter !== "all"} />
            <SelectContent>
              <SelectItem value="all">Todos prazos</SelectItem>
              <SelectItem value="today">Hoje</SelectItem>
              <SelectItem value="week">Próximos 7 dias</SelectItem>
              <SelectItem value="overdue">Atrasadas</SelectItem>
              <SelectItem value="no_date">Sem data</SelectItem>
            </SelectContent>
          </Select>

          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="col-span-2 h-8 gap-1 rounded-full px-3 text-xs text-muted-foreground"
              onClick={() => { setProjectFilter("all"); setPriorityFilter("all"); setDueFilter("all"); }}
            >
              <X className="h-3.5 w-3.5" /> Limpar
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-16 text-muted-foreground">Carregando...</div>
      ) : (
        <>
          {/* === CARDS / KANBAN === */}
          {view === "cards" && (
            <DragDropContext onDragStart={() => setBoardDragging(true)} onDragEnd={(r) => { setBoardDragging(false); onDragEnd(r); }}>
              <div
                ref={boardScrollRef}
                className={cn("flex gap-4 overflow-x-auto pb-4 scrollbar-hide px-1", !boardDragging && "snap-x snap-mandatory md:snap-none")}
                style={{ WebkitOverflowScrolling: 'touch' }}
              >
                {statusColumns.map((col) => {
                  const colTasks = filteredTasks.filter((t) => t.status === col.slug);
                  return (
                    <div key={col.slug} className="group rounded-lg bg-muted/50 p-2 min-h-[200px] min-w-[85vw] w-[85vw] md:min-w-[296px] md:w-[296px] shrink-0 snap-start flex flex-col">
                      <div className="mb-2 flex items-center justify-between rounded-md bg-muted px-2 py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="h-4 w-4 rounded-full shrink-0 border border-border" style={{ backgroundColor: col.color }} />
                          <h3 className="font-semibold text-sm">{col.label}</h3>
                        </div>
                        <span className="px-1 text-sm text-muted-foreground">{colTasks.length}</span>
                      </div>
                      <Droppable droppableId={col.slug}>
                        {(prov) => (
                          <div
                            ref={prov.innerRef}
                            {...prov.droppableProps}
                            className={cn(
                              "space-y-2 min-h-[100px] flex flex-col",
                              colTasks.length === 0 && "flex-1 items-center justify-center",
                            )}
                          >
                            {colTasks.map((t, idx) => (
                              <Draggable key={t.id} draggableId={t.id} index={idx}>
                                {(p, snapshot) => (
                                  <div
                                    ref={p.innerRef}
                                    {...p.draggableProps}
                                    className={cn(
                                      "bg-card rounded-lg border overflow-hidden shadow-sm transition-shadow",
                                      snapshot.isDragging ? "shadow-lg" : "hover:shadow-md",
                                    )}
                                    style={{
                                      ...p.draggableProps.style,
                                      borderLeft: `4px solid ${t.color || getEntityColor(t.projects?.companies?.id || t.project_id || "pessoal", t.projects?.companies?.color ?? null, PROJECT_COLOR_PALETTE)}`,
                                    }}
                                  >
                                    <div className="p-3">
                                      <div className="flex items-start gap-2">
                                        <div {...p.dragHandleProps} className="mt-0.5 cursor-grab">
                                          <GripVertical className="h-4 w-4 text-muted-foreground" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <KanbanCardBody
                                            task={{ title: t.title, status: t.status, priority: t.priority, due_date: t.due_date, due_time: t.due_time }}
                                            parentTitle={t.project_id ? t.projects?.name : "Pessoal"}
                                            commentCount={commentCounts[t.id] || 0}
                                            assignee={viewedName ? { avatarUrl: viewedAvatarUrl, name: viewedName } : null}
                                            onOpen={() => setSelectedTaskId(t.id)}
                                            onToggleDone={(e) => { e.stopPropagation(); toggleComplete(t, t.status !== "concluido"); }}
                                            colorSlot={canEdit ? (
                                              <ColorSwatchPicker
                                                value={t.color}
                                                onChange={(c) => saveTaskColor(t.id, c)}
                                                allowNone
                                                triggerClassName="h-3.5 w-3.5 rounded-full shrink-0 border border-border"
                                              />
                                            ) : undefined}
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </Draggable>
                            ))}
                            {prov.placeholder}
                            {colTasks.length === 0 && canEdit && (
                              <NewTaskMenu statusSlug={col.slug} iconOnly />
                            )}
                          </div>
                        )}
                      </Droppable>
                      {canEdit && colTasks.length > 0 && (
                        <div className="flex justify-center mt-1">
                          <NewTaskMenu statusSlug={col.slug} iconOnly />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {statusColumns.length > 1 && (
                <div className="flex md:hidden items-center justify-center gap-1.5 pt-1">
                  {statusColumns.map((col, i) => (
                    <button
                      key={col.slug}
                      type="button"
                      onClick={() => scrollToCol(i)}
                      aria-label={col.label}
                      className={cn("h-1.5 rounded-full transition-all", i === activeColIndex ? "w-4 bg-primary" : "w-1.5 bg-muted-foreground/30")}
                    />
                  ))}
                </div>
              )}
            </DragDropContext>
          )}

          {/* === LISTA === */}
          {view === "lista" && (
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  <div className="grid grid-cols-[18px_minmax(0,2fr)_minmax(0,1fr)_110px_130px_150px] gap-3 px-4 py-2 bg-muted/40 text-xs font-medium text-muted-foreground">
                    <span></span>
                    <span>Tarefa</span>
                    <span>Projeto</span>
                    <span>Prazo</span>
                    <span>Prioridade</span>
                    <span>Status</span>
                  </div>
                  {filteredTasks.length === 0 ? (
                    <div className="text-center py-12 text-muted-foreground">Nenhuma tarefa</div>
                  ) : filteredTasks.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => setSelectedTaskId(t.id)}
                      className="grid grid-cols-[18px_minmax(0,2fr)_minmax(0,1fr)_110px_130px_150px] gap-3 px-4 py-2.5 items-center hover:bg-accent/40 text-sm cursor-pointer"
                    >
                      <button
                        type="button"
                        aria-label={t.status === "concluido" ? "Reabrir tarefa" : "Concluir tarefa"}
                        onClick={(e) => { e.stopPropagation(); toggleComplete(t, t.status !== "concluido"); }}
                        className={cn(
                          "h-[18px] w-[18px] shrink-0 rounded-full border flex items-center justify-center transition-colors",
                          t.status === "concluido"
                            ? "bg-emerald-500 border-emerald-500 text-white"
                            : "border-muted-foreground/50 text-transparent hover:border-emerald-500 hover:text-emerald-500",
                        )}
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </button>
                      <span className={cn("flex items-center gap-1 min-w-0 truncate", t.status === "concluido" && "line-through text-muted-foreground")}>
                        {t.parent_task_id && (
                          <span title="Subtarefa"><CornerDownRight className="h-3 w-3 text-muted-foreground shrink-0" /></span>
                        )}
                        <span className="truncate">{t.title}</span>
                      </span>
                      {t.project_id ? (
                        <span className="text-xs text-muted-foreground truncate">{t.projects?.name || "—"}</span>
                      ) : (
                        <Badge variant="outline" className="text-[10px] w-fit">Pessoal</Badge>
                      )}
                      <span className={cn("text-xs", t.due_date && t.due_date < format(new Date(), "yyyy-MM-dd") && t.status !== "concluido" && "text-red-600 font-medium")}>
                        {t.due_date ? `${format(parseISO(t.due_date), "dd/MM/yy")}${t.due_time ? ` ${formatDueTime(t.due_time)}` : ""}` : "—"}
                      </span>
                      <Badge variant="outline" className="text-[11px] max-w-full truncate" title={PRIORITY_LABEL[t.priority]}>
                        <span className={cn("h-1.5 w-1.5 rounded-full mr-1 shrink-0", PRIORITY_COLOR[t.priority])} />
                        {PRIORITY_LABEL[t.priority]}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px] max-w-full truncate" title={statusLabel(t.status)}>
                        {statusLabel(t.status)}
                      </Badge>
                    </div>
                  ))}
                  {canEdit && (
                    <button
                      onClick={() => openNewTaskDialog()}
                      className="w-full px-4 py-3 text-sm text-muted-foreground hover:bg-accent/40 hover:text-foreground flex items-center justify-center gap-2 transition-colors"
                    >
                      <Plus className="h-4 w-4" /> Adicionar tarefa
                    </button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* === CALENDÁRIO === */}
          {view === "calendario" && (
            <TaskCalendarView
              tasks={calendarTasks}
              colorMode={colorMode}
              onColorModeChange={setColorMode}
              getTaskColor={getTaskColor}
              onOpenTask={(t) => setSelectedTaskId(t.id)}
              onCreate={(d) => openNewTaskDialog(d)}
              onToggleComplete={toggleTaskDone}
              onMoveTask={onCalendarDragEnd}
              canEdit={canEdit}
              canDragTask={canDragCalendarTask}
              renderTaskMeta={renderCalendarTaskMeta}
              undatedTasks={undatedTasks}
              canDragUndated={(id) => { const t = tasks.find((x) => x.id === id); return !!t && canDragCalendarTask(t); }}
              onOpenUndated={(id) => setSelectedTaskId(id)}
              storageKey="mytasks-cal"
              focusDate={calendarFocusDate}
              headerActions={canEdit ? <div className="hidden md:inline-flex"><NewTaskMenu direct /></div> : undefined}
            />
          )}
        </>
      )}

      <NewTaskDialog
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        defaultDate={newTaskDefaults.date}
        defaultStatusSlug={newTaskDefaults.statusSlug}
        defaultPersonal={newTaskDefaults.personal}
        onCreated={(task) => {
          if (selectedUser) loadTasks(selectedUser);
          if (task.due_date) setCalendarFocusDate(new Date(`${task.due_date}T00:00:00`));
        }}
      />

      {selectedTaskId && (
        <TaskDetail
          taskId={selectedTaskId}
          onClose={() => { setSelectedTaskId(null); clearTaskParam(); if (selectedUser) loadTasks(selectedUser); }}
          onTaskDeleted={() => { setSelectedTaskId(null); clearTaskParam(); if (selectedUser) loadTasks(selectedUser); }}
        />
      )}
    </div>
  );
}

