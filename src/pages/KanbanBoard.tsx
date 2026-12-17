import { useEffect, useState, useCallback, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import ManageColumnsDialog from "@/components/ManageColumnsDialog";
import { ListFilter, Columns3, Plus, GripVertical, Calendar, CalendarDays, ThumbsUp, RotateCcw, ImageIcon, Play, LayoutGrid, List, ArrowUpDown, Pencil, Check, X, Trash2, Palette, History, Undo2, Users, User, FileText, CheckSquare, Upload, Printer, MessageSquare, Eye, EyeOff, Clock, ClipboardList, CornerDownRight, FolderKanban, BarChart3, Star } from "lucide-react";
import { useCalendarColorMode } from "@/hooks/useCalendarColorMode";
import { TaskAssigneeChip } from "@/components/TaskAssigneeChip";
import { getEntityColor, TEAM_COLOR_PALETTE } from "@/lib/colorPalette";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetFooter, SheetTrigger } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { formatDueTime } from "@/lib/taskReminders";
import TaskDetail from "@/components/TaskDetail";
import PrintProjectView from "@/components/PrintProjectView";
import PresentationBuilder from "@/components/presentation/PresentationBuilder";
import { PresentationsTab } from "@/components/presentation/PresentationsTab";
import { useAppSettings } from "@/hooks/useAppSettings";
import { useScrollSnapIndex } from "@/hooks/useScrollSnapIndex";
import { AssigneeAvatar } from "@/components/AssigneeAvatar";
import { KanbanCardBody } from "@/components/KanbanCardBody";
import { NewTaskDialog } from "@/components/NewTaskDialog";
import { TaskCalendarView } from "@/components/TaskCalendarView";
import { ProjectTimeline } from "@/components/ProjectTimeline";
import { useFavoriteProjects } from "@/hooks/useFavoriteProjects";
import { ProjectOverview } from "@/components/ProjectOverview";
import { ProjectDashboard } from "@/components/ProjectDashboard";
import { ToastAction } from "@/components/ui/toast";

const COLOR_PALETTE = [
  "#94a3b8", "#3B82F6", "#22c55e", "#eab308",
  "#ef4444", "#a855f7", "#ec4899", "#f97316",
];

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  due_time: string | null;
  position: number;
  assigned_to: string | null;
  assignee_name: string | null;
  project_id: string;
  color: string | null;
  parent_task_id: string | null;
  // Não vêm no select("*") tipado acima, mas existem na linha (usadas só
  // pra ordenar dentro do dia no calendário — sem drag-and-drop aqui).
  day_order?: number | null;
  created_at?: string;
}

interface Column {
  id: string;
  slug: string;
  label: string;
  color: string;
  position: number;
}

interface HistoryEntry {
  id: string;
  action: string;
  previous_data?: any;
  new_data?: any;
  user_id: string | null;
  created_at: string;
  profiles?: { full_name: string | null; nickname?: string | null } | null;
  // "project": vem de project_history. "task": vem de task_history de uma
  // tarefa deste projeto (taskTitle resolvido a partir de tasks carregadas).
  source: "project" | "task";
  taskTitle?: string | null;
  details?: any;
}

interface ProjectMember {
  id: string;
  user_id: string | null;
  role: string;
  status?: string;
  invited_email?: string | null;
  profiles?: { full_name: string | null; nickname?: string | null; email: string | null; avatar_url: string | null; color?: string | null } | null;
}

const ACTION_LABELS: Record<string, string> = {
  create: "Projeto criado",
  update: "Projeto atualizado",
  archive: "Projeto arquivado",
  unarchive: "Projeto desarquivado",
  delete: "Projeto excluído",
  undo: "Alteração desfeita",
  delete_task: "Excluiu tarefa",
};
interface MediaInfo {
  file_url: string;
  file_type: string;
  count: number;
}

const DEFAULT_COLUMNS = [
  { slug: "a_fazer", label: "A Fazer", color: "#94a3b8", position: 0 },
  { slug: "em_andamento", label: "Em Andamento", color: "#3B82F6", position: 1 },
  { slug: "concluido", label: "Concluído", color: "#22c55e", position: 2 },
  { slug: "aprovado", label: "Aprovado", color: "#16a34a", position: 3 },
];

const PRIORITY_COLORS: Record<string, string> = {
  baixa: "bg-muted text-muted-foreground",
  media: "bg-primary/20 text-primary",
  alta: "bg-warning/20 text-warning",
  urgente: "bg-destructive/20 text-destructive",
};

const PRIORITY_LABEL: Record<string, string> = {
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
  urgente: "Urgente",
};

// Ordem das tarefas dentro de um dia no calendário: day_order (drag-and-drop)
// primeiro, depois horário, depois criação.
function compareDayOrder(a: Task, b: Task): number {
  if (a.day_order != null && b.day_order != null && a.day_order !== b.day_order) return a.day_order - b.day_order;
  if (a.day_order != null && b.day_order == null) return -1;
  if (a.day_order == null && b.day_order != null) return 1;
  if (a.due_time && b.due_time && a.due_time !== b.due_time) return a.due_time.localeCompare(b.due_time);
  if (a.due_time && !b.due_time) return -1;
  if (!a.due_time && b.due_time) return 1;
  if (a.created_at && b.created_at) return a.created_at.localeCompare(b.created_at);
  return 0;
}

export default function KanbanBoard() {
  const { id: projectId } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAdmin, user, canEdit, avatarUrl } = useAuth();
  const { isFavorite, toggle: toggleFavorite } = useFavoriteProjects();
  const { toast } = useToast();
  const appSettings = useAppSettings();

  // Print
  const [printOpen, setPrintOpen] = useState(false);
  const [selectedPrintIds, setSelectedPrintIds] = useState<Set<string>>(new Set());
  const [printMediaByTask, setPrintMediaByTask] = useState<Record<string, { id: string; file_url: string; file_name: string; file_type: string }[]>>({});
  const [tasks, setTasks] = useState<Task[]>([]);
  const [columns, setColumns] = useState<Column[]>([]);
  const { containerRef: boardScrollRef, activeIndex: activeColIndex, scrollToIndex: scrollToCol } = useScrollSnapIndex<HTMLDivElement>(columns.length);
  const [taskMedia, setTaskMedia] = useState<Record<string, MediaInfo>>({});
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [projectName, setProjectName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [companyColor, setCompanyColor] = useState<string | null>(null);
  // Perfis de quem já tem acesso liberado à empresa deste projeto — a aba
  // "Equipe do Projeto" lista a partir daqui (não mais busca/convite por e-mail).
  const [companyAccessProfiles, setCompanyAccessProfiles] = useState<
    { id: string; full_name: string | null; nickname: string | null; email: string | null; avatar_url: string | null; isAdmin?: boolean }[]
  >([]);
  // Perfis de todo mundo com tarefa atribuída neste projeto (tasks.assigned_to),
  // independente de constar em project_members — usado no filtro de responsável.
  const [assigneeProfiles, setAssigneeProfiles] = useState<
    Record<string, { full_name: string | null; nickname: string | null; email: string | null; avatar_url: string | null; color?: string | null }>
  >({});
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskDate, setNewTaskDate] = useState<Date | undefined>(undefined);
  // Prazo da última tarefa criada — o calendário pula pro período dela.
  const [calendarFocusDate, setCalendarFocusDate] = useState<Date | null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);

  // Deep link (?task=<id>) usado por notificações e pelo Dashboard — abre a
  // tarefa direto ao carregar a página. O TaskDetail já busca a tarefa pelo
  // id sozinho, então não precisa checar se ela já está na lista carregada.
  useEffect(() => {
    const taskParam = searchParams.get("task");
    if (taskParam) setSelectedTask(taskParam);
  }, [searchParams]);

  const clearTaskParam = () => {
    if (!searchParams.get("task")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("task");
    setSearchParams(next, { replace: true });
  };
  const [newStatus, setNewStatus] = useState<string>("a_fazer");
  const [newColor, setNewColor] = useState<string | null>(null);
  const [newCheckItems, setNewCheckItems] = useState<string[]>([]);
  const [newCheckInput, setNewCheckInput] = useState("");
  const [newFiles, setNewFiles] = useState<File[]>([]);

  // Team management
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [teamOpen, setTeamOpen] = useState(false);

  // Inline column editing
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editColumnLabel, setEditColumnLabel] = useState("");
  const [deleteColumnId, setDeleteColumnId] = useState<string | null>(null);
  const [manageColumnsOpen, setManageColumnsOpen] = useState(false);
  const [boardDragging, setBoardDragging] = useState(false);

  const [viewMode, setViewMode] = useState<"kanban" | "lista" | "calendario" | "cronograma" | "painel" | "visao_geral" | "planejamento" | "apresentacao">(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "planejamento" || tabParam === "apresentacao" || tabParam === "cronograma" || tabParam === "painel" || tabParam === "visao_geral") return tabParam;
    if (!projectId) return "kanban";
    return (localStorage.getItem(`view-mode-${projectId}`) as any) || "kanban";
  });
  const { colorMode, setColorMode, getTaskColor: getTaskColorForMode } = useCalendarColorMode();
  const [sortPrazo, setSortPrazo] = useState<"asc" | "desc">(() =>
    (localStorage.getItem(`sort-prazo-${projectId}`) as "asc" | "desc") || "asc"
  );
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [hideDone, setHideDone] = useState(false);

  // Per-task media visibility toggle (eye icon on cards)
  const [visibleMedia, setVisibleMedia] = useState<Record<string, boolean>>(() => {
    if (!projectId) return {};
    try {
      return JSON.parse(localStorage.getItem(`task-media-visible-${projectId}`) || "{}");
    } catch {
      return {};
    }
  });
  const toggleMediaVisible = (taskId: string) => {
    setVisibleMedia((prev) => {
      const next = { ...prev, [taskId]: !prev[taskId] };
      if (projectId) localStorage.setItem(`task-media-visible-${projectId}`, JSON.stringify(next));
      return next;
    });
  };

  const loadColumns = useCallback(async () => {
    if (!projectId) return;
    const { data } = await (supabase.from as any)("project_columns")
      .select("*")
      .eq("project_id", projectId)
      .order("position");

    if (data && data.length > 0) {
      setColumns(data.map((c: any) => ({ id: c.id, slug: c.slug, label: c.label, color: c.color, position: c.position })));
    } else {
      // Create default columns
      const inserts = DEFAULT_COLUMNS.map((c) => ({
        project_id: projectId,
        slug: c.slug,
        label: c.label,
        color: c.color,
        position: c.position,
      }));
      const { data: created } = await (supabase.from as any)("project_columns").insert(inserts).select();
      if (created) {
        setColumns(created.map((c: any) => ({ id: c.id, slug: c.slug, label: c.label, color: c.color, position: c.position })));
      }
    }
  }, [projectId]);

  const load = useCallback(async () => {
    if (!projectId) return;
    const { data: proj } = await supabase.from("projects").select("name, company_id, companies(name, logo_url, color)").eq("id", projectId).single();
    setProjectName(proj?.name || "");
    setCompanyName((proj?.companies as any)?.name || "");
    setCompanyLogo((proj?.companies as any)?.logo_url || null);
    setCompanyId(proj?.company_id || null);
    setCompanyColor((proj?.companies as any)?.color || null);
    const { data } = await supabase.from("tasks").select("*").eq("project_id", projectId).order("position");
    const taskList = ((data as any[]) || []).map((t) => ({ ...t, status: t.status || "a_fazer", color: t.color || null })) as Task[];
    setTasks(taskList);

    const taskIds = taskList.map((t) => t.id);
    if (taskIds.length > 0) {
      const [{ data: mediaData }, { data: commentData }] = await Promise.all([
        supabase
          .from("task_media")
          .select("task_id, file_url, file_type")
          .in("task_id", taskIds)
          .order("created_at"),
        supabase
          .from("task_comments")
          .select("task_id")
          .in("task_id", taskIds),
      ]);

      const mediaMap: Record<string, MediaInfo> = {};
      (mediaData || []).forEach((m) => {
        if (!mediaMap[m.task_id]) {
          mediaMap[m.task_id] = { file_url: m.file_url, file_type: m.file_type, count: 1 };
        } else {
          mediaMap[m.task_id].count++;
        }
      });
      setTaskMedia(mediaMap);

      const counts: Record<string, number> = {};
      (commentData || []).forEach((c: any) => {
        counts[c.task_id] = (counts[c.task_id] || 0) + 1;
      });
      setCommentCounts(counts);
    } else {
      setTaskMedia({});
      setCommentCounts({});
    }
  }, [projectId]);

  const loadMembers = useCallback(async () => {
    if (!projectId) return;
    const { data: rawMembers } = await (supabase.from as any)("project_members")
      .select("*")
      .eq("project_id", projectId);
    const list = rawMembers || [];
    const userIds = list.map((m: any) => m.user_id).filter(Boolean);
    let profilesById: Record<string, any> = {};
    if (userIds.length > 0) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name, nickname, email, avatar_url, color")
        .in("id", userIds);
      (profs || []).forEach((p: any) => { profilesById[p.id] = p; });
    }
    const enriched = list.map((m: any) => ({
      ...m,
      profiles: m.user_id ? (profilesById[m.user_id] || null) : null,
    }));
    setMembers(enriched);
  }, [projectId]);

  const removeMember = async (memberId: string) => {
    await (supabase.from as any)("project_members").delete().eq("id", memberId);
    toast({ title: "Membro removido" });
    loadMembers();
  };

  // Liga/desliga a participação de alguém (que já tem acesso à empresa) neste
  // projeto específico — sem passo de convite, insere/remove direto em
  // project_members conforme o Switch é alternado.
  const toggleProjectMembership = async (userId: string, active: boolean) => {
    if (active) {
      const existing = members.find((m) => m.user_id === userId);
      if (existing) {
        await removeMember(existing.id);
      }
      return;
    }
    if (!projectId) return;
    const { error } = await (supabase.from as any)("project_members").insert({
      project_id: projectId,
      user_id: userId,
      invited_email: null,
      status: "ativo",
    });
    if (error) {
      toast({ title: "Erro ao adicionar", description: error.message, variant: "destructive" });
      return;
    }
    loadMembers();
  };

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadColumns(); }, [loadColumns]);
  useEffect(() => { loadMembers(); }, [loadMembers]);

  // Quem já tem acesso liberado à empresa deste projeto — usado no select de
  // Responsável e na aba "Equipe do Projeto". Combina duas fontes: quem tem
  // user_company_access pra essa empresa, e admins (acesso universal, sem
  // precisar de vínculo explícito) — sem duplicar quem aparecer nas duas.
  useEffect(() => {
    if (!companyId) {
      setCompanyAccessProfiles([]);
      return;
    }
    (async () => {
      const [{ data: accessRows }, { data: adminProfiles }] = await Promise.all([
        (supabase.from as any)("user_company_access")
          .select("user_id, profiles(id, full_name, nickname, email, avatar_url, status)")
          .eq("company_id", companyId),
        (supabase.rpc as any)("get_admin_profiles"),
      ]);

      const byId: Record<string, any> = {};
      (accessRows || []).forEach((r: any) => {
        const p = r.profiles;
        if (p && p.status === "aprovado") byId[p.id] = { ...p, isAdmin: false };
      });
      // Admins têm acesso universal — entram na lista mesmo sem
      // user_company_access explícito pra essa empresa, e não recebem
      // Switch (acesso sempre incluído).
      (adminProfiles || []).forEach((p: any) => { byId[p.id] = { ...p, isAdmin: true }; });

      setCompanyAccessProfiles(Object.values(byId) as any);
    })();
  }, [companyId]);

  // Perfis de quem tem tarefa atribuída neste projeto — o filtro de responsável
  // lista a partir de tasks.assigned_to direto, não de project_members (senão
  // alguém atribuído sem ser membro formal do projeto não apareceria).
  useEffect(() => {
    const ids = Array.from(new Set(tasks.map((t) => t.assigned_to).filter(Boolean))) as string[];
    if (ids.length === 0) {
      setAssigneeProfiles({});
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, full_name, nickname, email, avatar_url, color")
        .in("id", ids);
      const map: Record<string, any> = {};
      (data || []).forEach((p: any) => { map[p.id] = p; });
      setAssigneeProfiles(map);
    })();
  }, [tasks]);

  useEffect(() => {
    if (!printOpen) return;
    const taskIds = tasks.map((t) => t.id);
    if (taskIds.length === 0) {
      setPrintMediaByTask({});
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("task_media")
        .select("id, task_id, file_url, file_name, file_type")
        .in("task_id", taskIds)
        .order("created_at");
      const map: Record<string, { id: string; file_url: string; file_name: string; file_type: string }[]> = {};
      (data || []).forEach((m: any) => {
        if (!map[m.task_id]) map[m.task_id] = [];
        map[m.task_id].push({ id: m.id, file_url: m.file_url, file_name: m.file_name, file_type: m.file_type });
      });
      setPrintMediaByTask(map);
    })();
  }, [printOpen, tasks]);

  const toggleViewMode = (mode: "kanban" | "lista" | "calendario" | "cronograma" | "painel" | "visao_geral" | "planejamento" | "apresentacao") => {
    setViewMode(mode);
    if (projectId) localStorage.setItem(`view-mode-${projectId}`, mode);
  };

  const toggleSortPrazo = () => {
    const newDir = sortPrazo === "asc" ? "desc" : "asc";
    setSortPrazo(newDir);
    if (projectId) localStorage.setItem(`sort-prazo-${projectId}`, newDir);
  };

  const onDragEnd = async (result: DropResult) => {
    if (!result.destination) return;
    const taskId = result.draggableId;
    const newStatus = result.destination.droppableId;
    const newPos = result.destination.index;
    const movedToOtherColumn = newStatus !== result.source.droppableId;

    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: newStatus, position: newPos } : t))
    );

    await (supabase.from("tasks").update as any)({ status: newStatus, position: newPos }).eq("id", taskId);

    if (movedToOtherColumn) {
      const colLabel = columns.find((c) => c.slug === newStatus)?.label || newStatus;
      await (supabase.from as any)("task_history").insert({
        task_id: taskId,
        user_id: user?.id,
        action: `Moveu para ${colLabel}`,
      });
    }
  };

  const handleTaskCreated = async (created: { id: string; project_id: string | null; due_date: string | null }) => {
    if (created.due_date) setCalendarFocusDate(new Date(`${created.due_date}T00:00:00`));
    await (supabase.from as any)("task_history").insert({
      task_id: created.id,
      user_id: user?.id,
      action: "Criou tarefa",
    });
    if (newColor) {
      await (supabase.from("tasks").update as any)({ color: newColor }).eq("id", created.id);
    }
    // Create checklist items
    if (newCheckItems.length > 0) {
      const items = newCheckItems.map((title, i) => ({ task_id: created.id, title, position: i }));
      await supabase.from("task_checklists").insert(items);
    }
    // Upload files
    for (const file of newFiles) {
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      const videoExts = ["mp4", "webm", "mov"];
      const docExts = ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "txt", "csv"];
      const fileType = videoExts.includes(ext) ? "video" : docExts.includes(ext) ? "document" : "image";
      const path = `task-media/${created.id}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from("attachments").upload(path, file);
      if (!uploadError) {
        const { data: urlData } = supabase.storage.from("attachments").getPublicUrl(path);
        await supabase.from("task_media").insert({ task_id: created.id, file_url: urlData.publicUrl, file_name: file.name, file_type: fileType });
      }
    }

    setNewStatus("a_fazer");
    setNewTaskDate(undefined);
    setNewColor(null); setNewCheckItems([]); setNewCheckInput(""); setNewFiles([]);
    load();
  };

  const approveTask = async (taskId: string) => {
    await (supabase.from("tasks").update as any)({ status: "aprovado" }).eq("id", taskId);
    await (supabase.from as any)("task_history").insert({ task_id: taskId, user_id: user?.id, action: "Aprovou tarefa" });
    toast({ title: "Tarefa aprovada!" });
    load();
  };

  const requestAdjust = async (taskId: string) => {
    await (supabase.from("tasks").update as any)({ status: "em_andamento" }).eq("id", taskId);
    await (supabase.from as any)("task_history").insert({ task_id: taskId, user_id: user?.id, action: "Solicitou ajuste" });
    toast({ title: "Ajuste solicitado — tarefa retornou para 'Em Andamento'" });
    load();
  };

  const matchesAssignee = (t: Task) => {
    if (hideDone && t.status === "concluido") return false;
    if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
    if (assigneeFilter === "all") return true;
    if (assigneeFilter === "none") return !t.assigned_to && !t.assignee_name;
    return t.assigned_to === assigneeFilter;
  };
  const activeFilterCount =
    (assigneeFilter !== "all" ? 1 : 0) + (priorityFilter !== "all" ? 1 : 0) + (hideDone ? 1 : 0);

  const openNewTaskForDay = (day: Date) => {
    setNewTaskDate(day);
    setNewTaskOpen(true);
  };

  const getTaskColor = (t: Task) => {
    const assigneeProfile = t.assigned_to ? assigneeProfiles[t.assigned_to] : null;
    return getTaskColorForMode({
      manualColor: t.color,
      companyId: companyId || t.project_id,
      companyColor,
      assignedTo: t.assigned_to,
      assigneeColor: assigneeProfile?.color,
      assigneeName: t.assignee_name,
    });
  };

  // Tarefas com prazo que passam no filtro de responsável, já com o perfil
  // do responsável embutido (a pílula/card do calendário lê task.assignee) e
  // a empresa do projeto (aqui é sempre a mesma pra todas, já que o board é
  // de um projeto só — sem join por tarefa como em TaskCalendar/MyTasks).
  const calendarTasks = useMemo(() => {
    return tasks
      .filter((t): t is Task & { due_date: string } => !!t.due_date && matchesAssignee(t))
      .map((t) => ({
        ...t,
        assignee: t.assigned_to ? assigneeProfiles[t.assigned_to] ?? null : null,
        projects: { companies: { name: companyName || null, logo_url: companyLogo } },
      }));
  }, [tasks, assigneeFilter, priorityFilter, hideDone, assigneeProfiles, companyName, companyLogo]);

  const renderCalendarTaskMeta = (task: (typeof calendarTasks)[number]) =>
    colorMode === "responsavel" && (task.assigned_to || task.assignee_name) ? (
      <TaskAssigneeChip assignee={task.assignee} assigneeName={task.assignee_name} className="ml-auto" />
    ) : null;

  // Tarefas de projeto: só quem pode editar arrasta (não há tarefa pessoal
  // aqui, o board é sempre de um projeto).
  const canDragCalendarTask = (_t: Task) => canEdit;
  const undatedTasks = useMemo(
    () => tasks.filter((t) => !t.due_date && matchesAssignee(t)),
    [tasks, assigneeFilter, priorityFilter, hideDone],
  );

  const calendarTasksByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    tasks.forEach((t) => {
      if (!t.due_date || !matchesAssignee(t)) return;
      if (!map.has(t.due_date)) map.set(t.due_date, []);
      map.get(t.due_date)!.push(t);
    });
    map.forEach((list) => list.sort(compareDayOrder));
    return map;
  }, [tasks, assigneeFilter, priorityFilter, hideDone]);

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

  // Drag-and-drop do calendário do projeto: no mesmo dia, só reordena
  // (day_order); em outro dia, muda due_date preservando due_time e zerando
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

    const destList = (calendarTasksByDay.get(destDay) || []).filter((t) => t.id !== draggableId);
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

  // Não há endpoint de "concluído" fixo por projeto (colunas são
  // personalizáveis), mas segue o mesmo padrão do Calendário/Minhas Tarefas:
  // alterna entre "concluido" e "a_fazer".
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

  // Memoizado por tasks/assigneeFilter — evita refiltrar+reordenar as tarefas
  // de TODAS as colunas a cada render (ex: durante o drag de reordenar
  // colunas, que não muda tasks, então o resultado é só reaproveitado).
  const columnTasksBySlug = useMemo(() => {
    const bySlug: Record<string, Task[]> = {};
    tasks.forEach((t) => {
      if (!matchesAssignee(t)) return;
      (bySlug[t.status] ||= []).push(t);
    });
    Object.values(bySlug).forEach((list) => list.sort((a, b) => a.position - b.position));
    return bySlug;
  }, [tasks, assigneeFilter, priorityFilter, hideDone]);

  const getColumnTasks = (slug: string) => columnTasksBySlug[slug] || [];
  const taskById = useMemo(() => {
    const m: Record<string, Task> = {};
    tasks.forEach((t) => { m[t.id] = t; });
    return m;
  }, [tasks]);

  const getAssigneeDisplay = (task: Task): { name: string; avatarUrl?: string | null; initial: string } | null => {
    if (task.assigned_to) {
      const p = assigneeProfiles[task.assigned_to];
      const full = (p?.nickname?.trim()) || p?.full_name || p?.email || "";
      const first = full.split(" ")[0];
      // Perfil ainda não carregado/sem nome resolvido — oculta em vez de mostrar "?".
      if (!first) return null;
      return { name: first, avatarUrl: p?.avatar_url, initial: first.charAt(0).toUpperCase() };
    }
    if (task.assignee_name) {
      const first = task.assignee_name.split(" ")[0];
      return { name: first, avatarUrl: null, initial: first.charAt(0).toUpperCase() };
    }
    return null;
  };

  // Column management
  const saveColumnLabel = async (col: Column) => {
    if (!editColumnLabel.trim()) return;
    await (supabase.from as any)("project_columns").update({ label: editColumnLabel.trim() }).eq("id", col.id);
    setEditingColumnId(null);
    loadColumns();
  };

  const addColumn = async () => {
    if (!projectId) return;
    const maxPos = columns.reduce((max, c) => Math.max(max, c.position), -1);
    const slug = `coluna_${Date.now()}`;
    await (supabase.from as any)("project_columns").insert({
      project_id: projectId,
      slug,
      label: "Nova Coluna",
      color: "#6b7280",
      position: maxPos + 1,
    });
    loadColumns();
  };

  // Reordenar colunas arrastando (visão Card) — Droppable/Draggable de type
  // "COLUMN", separado do drag de tarefas (que não tem type, então nunca se
  // misturam). Atualiza a posição de todas as colunas afetadas de uma vez.
  const onColumnDragEnd = async (result: DropResult) => {
    if (result.type !== "COLUMN") {
      onDragEnd(result);
      return;
    }
    if (!result.destination || result.destination.index === result.source.index) return;
    const reordered = Array.from(columns);
    const [moved] = reordered.splice(result.source.index, 1);
    reordered.splice(result.destination.index, 0, moved);
    setColumns(reordered);
    await Promise.all(
      reordered.map((c, idx) => (supabase.from as any)("project_columns").update({ position: idx }).eq("id", c.id)),
    );
  };

  const deleteColumn = async (colId: string) => {
    const col = columns.find((c) => c.id === colId);
    if (!col || columns.length <= 1) return;
    const firstOther = columns.find((c) => c.id !== colId);
    if (!firstOther) return;
    // Move tasks to first remaining column
    const colTasks = tasks.filter((t) => t.status === col.slug);
    for (const task of colTasks) {
      await (supabase.from("tasks").update as any)({ status: firstOther.slug }).eq("id", task.id);
    }
    await (supabase.from as any)("project_columns").delete().eq("id", colId);
    setDeleteColumnId(null);
    loadColumns();
    load();
  };

  const getColumnColor = (slug: string) => {
    const col = columns.find((c) => c.slug === slug);
    return col?.color || "#94a3b8";
  };

  const saveColumnColor = async (colId: string, color: string) => {
    await (supabase.from as any)("project_columns").update({ color }).eq("id", colId);
    setColumns((prev) => prev.map((c) => (c.id === colId ? { ...c, color } : c)));
  };

  const saveTaskColor = async (taskId: string, color: string | null) => {
    await (supabase.from("tasks").update as any)({ color }).eq("id", taskId);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, color } : t)));
  };

  // History
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!projectId) return;
    const { data: projectEntries } = await (supabase.from as any)("project_history")
      .select("*, profiles:user_id(full_name, nickname)")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(50);

    const taskIds = tasks.map((t) => t.id);
    let taskEntries: any[] = [];
    if (taskIds.length > 0) {
      const { data } = await (supabase.from as any)("task_history")
        .select("*, profiles:user_id(full_name, nickname)")
        .in("task_id", taskIds)
        .order("created_at", { ascending: false })
        .limit(50);
      taskEntries = data || [];
    }

    const taskTitleById: Record<string, string> = {};
    tasks.forEach((t) => { taskTitleById[t.id] = t.title; });

    const merged: HistoryEntry[] = [
      ...(projectEntries || []).map((e: any) => ({ ...e, source: "project" as const })),
      ...taskEntries.map((e: any) => ({ ...e, source: "task" as const, taskTitle: taskTitleById[e.task_id] })),
    ]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 50);

    setHistory(merged);
  }, [projectId, tasks]);

  useEffect(() => {
    if (historyOpen) loadHistory();
  }, [historyOpen, loadHistory]);

  const undoHistory = async (entry: HistoryEntry) => {
    if (!entry.previous_data || !projectId) return;
    // Restore previous data
    const updates: any = {};
    if (entry.previous_data.name !== undefined) updates.name = entry.previous_data.name;
    if (entry.previous_data.description !== undefined) updates.description = entry.previous_data.description;
    if (entry.previous_data.due_date !== undefined) updates.due_date = entry.previous_data.due_date;
    if (entry.previous_data.archived !== undefined) updates.archived = entry.previous_data.archived;

    if (Object.keys(updates).length === 0) return;

    await supabase.from("projects").update(updates).eq("id", projectId);
    await (supabase.from as any)("project_history").insert({
      project_id: projectId,
      action: "undo",
      previous_data: entry.new_data,
      new_data: entry.previous_data,
      user_id: user?.id,
    });

    if (updates.name) setProjectName(updates.name);
    toast({ title: "Alteração desfeita" });
    loadHistory();
    load();
  };

  const formatHistoryTitle = (entry: HistoryEntry) => {
    if (entry.source === "task") {
      return entry.taskTitle ? `${entry.action} — ${entry.taskTitle}` : entry.action;
    }
    if (entry.action === "delete_task") {
      const title = entry.previous_data?.title;
      return title ? `Excluiu tarefa — ${title}` : "Excluiu tarefa";
    }
    return ACTION_LABELS[entry.action] || entry.action;
  };

  const formatHistoryDetails = (entry: HistoryEntry) => {
    if (entry.source === "task") {
      const changes = entry.details?.changes;
      return Array.isArray(changes) && changes.length > 0 ? changes.join(", ") : "";
    }
    const parts: string[] = [];
    if (entry.previous_data?.name && entry.new_data?.name) {
      parts.push(`Nome: "${entry.previous_data.name}" → "${entry.new_data.name}"`);
    }
    if (entry.previous_data?.description !== undefined || entry.new_data?.description !== undefined) {
      parts.push("Descrição alterada");
    }
    if (entry.previous_data?.due_date !== undefined || entry.new_data?.due_date !== undefined) {
      const prev = entry.previous_data?.due_date ? new Date(entry.previous_data.due_date).toLocaleDateString("pt-BR") : "sem prazo";
      const next = entry.new_data?.due_date ? new Date(entry.new_data.due_date).toLocaleDateString("pt-BR") : "sem prazo";
      parts.push(`Prazo: ${prev} → ${next}`);
    }
    return parts.join(" | ");
  };

  return (
    <div className="space-y-4 overflow-x-hidden">
      <div className="sticky top-0 z-10 bg-background pb-3 border-b space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          {companyLogo ? (
            <img
              src={companyLogo}
              alt={companyName}
              className="h-10 w-10 rounded-full object-cover border border-border shrink-0"
            />
          ) : (
            <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center shrink-0">
              <Users className="h-5 w-5 text-muted-foreground" />
            </div>
          )}
          <div>
            {companyName && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                {companyId ? (
                  <Link to={`/empresas/${companyId}`} className="hover:text-primary hover:underline" title="Abrir cliente">{companyName}</Link>
                ) : companyName}
                {companyId && isAdmin && (
                  <Link to={`/empresas?editar=${companyId}`} className="text-muted-foreground hover:text-primary" title="Editar cliente">
                    <Pencil className="h-3 w-3" />
                  </Link>
                )}
              </p>
            )}
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold">{projectName}</h2>
              {projectId && (
                <button
                  type="button"
                  onClick={() => toggleFavorite(projectId)}
                  title={isFavorite(projectId) ? "Remover dos favoritos" : "Adicionar aos favoritos"}
                  aria-label={isFavorite(projectId) ? "Remover dos favoritos" : "Adicionar aos favoritos"}
                  className="rounded p-1 hover:bg-accent"
                >
                  <Star className={`h-5 w-5 ${isFavorite(projectId) ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground"}`} />
                </button>
              )}
            </div>
          </div>
          {/* Team Avatars */}
          {(() => {
            const activeMembers = members.filter(
              (m) => m.status !== "pendente" && m.profiles && ((m.profiles as any).full_name || (m.profiles as any).email),
            );
            return activeMembers.length > 0 && (
              <TooltipProvider>
                <div className="flex -space-x-2">
                  {activeMembers.slice(0, 5).map((m) => (
                    <Tooltip key={m.id}>
                      <TooltipTrigger asChild>
                        <Avatar className="h-7 w-7 border-2 border-background">
                          <AvatarImage src={(m.profiles as any)?.avatar_url || ""} />
                          <AvatarFallback className="text-[10px]">
                            {(() => {
                              const name = ((m.profiles as any)?.nickname?.trim()) || (m.profiles as any)?.full_name || (m.profiles as any)?.email;
                              return name ? name.charAt(0).toUpperCase() : <User className="h-3 w-3" />;
                            })()}
                          </AvatarFallback>
                        </Avatar>
                      </TooltipTrigger>
                      <TooltipContent><p>{((m.profiles as any)?.nickname?.trim()) || (m.profiles as any)?.full_name || (m.profiles as any)?.email}</p></TooltipContent>
                    </Tooltip>
                  ))}
                  {activeMembers.length > 5 && (
                    <Avatar className="h-7 w-7 border-2 border-background">
                      <AvatarFallback className="text-[10px]">+{activeMembers.length - 5}</AvatarFallback>
                    </Avatar>
                  )}
                </div>
              </TooltipProvider>
            );
          })()}
        </div>
        {canEdit && (
          <Button onClick={() => setNewTaskOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" /> Nova Tarefa
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full items-center gap-1 overflow-x-auto border-b">
            {([
              ["visao_geral", FileText, "Visão geral"],
              ["kanban", LayoutGrid, "Quadro"],
              ["lista", List, "Lista"],
              ["calendario", CalendarDays, "Calendário"],
              ["cronograma", Clock, "Cronograma"],
              ["painel", BarChart3, "Painel"],
              ["planejamento", ClipboardList, "Planejamento"],
              ["apresentacao", Eye, "Apresentação"],
            ] as const).map(([mode, Icon, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => toggleViewMode(mode)}
                className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors ${
                  viewMode === mode
                    ? "border-foreground font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
          {canEdit && (viewMode === "kanban" || viewMode === "lista") && (
            <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={() => setManageColumnsOpen(true)}>
              <Columns3 className="h-3.5 w-3.5" /> Colunas
            </Button>
          )}
          {viewMode === "lista" && (
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs" onClick={toggleSortPrazo}>
              <ArrowUpDown className="h-3.5 w-3.5" />
              Ordenar: Prazo {sortPrazo === "asc" ? "↑" : "↓"}
            </Button>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs">
                <ListFilter className="h-3.5 w-3.5" /> Filtrar
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{activeFilterCount}</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 space-y-3 p-3">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Responsável</Label>
          <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
            <SelectTrigger className="h-8 w-full text-xs gap-1.5">
              <SelectValue placeholder="Equipe" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <span className="flex items-center gap-2">
                  <AssigneeAvatar placeholder="all" />
                  Todos
                </span>
              </SelectItem>
              <SelectItem value="none">
                <span className="flex items-center gap-2">
                  <AssigneeAvatar placeholder="none" />
                  Sem responsável
                </span>
              </SelectItem>
              {Array.from(new Set(tasks.map((t) => t.assigned_to).filter(Boolean) as string[])).map((userId) => {
                const p = assigneeProfiles[userId];
                const name = p?.nickname?.trim() || p?.full_name || p?.email || "Sem nome";
                return (
                  <SelectItem key={userId} value={userId}>
                    <span className="flex items-center gap-2">
                      <AssigneeAvatar url={p?.avatar_url} name={name} />
                      {name}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Prioridade</Label>
                <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas</SelectItem>
                    <SelectItem value="urgente">Urgente</SelectItem>
                    <SelectItem value="alta">Alta</SelectItem>
                    <SelectItem value="media">Média</SelectItem>
                    <SelectItem value="baixa">Baixa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox checked={hideDone} onCheckedChange={(v) => setHideDone(v === true)} />
                Ocultar tarefas concluídas
              </label>
              {activeFilterCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full text-xs"
                  onClick={() => { setAssigneeFilter("all"); setPriorityFilter("all"); setHideDone(false); }}
                >
                  Limpar filtros
                </Button>
              )}
            </PopoverContent>
          </Popover>
          {/* Team Sheet */}
          <Sheet open={teamOpen} onOpenChange={setTeamOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs">
                <Users className="h-3.5 w-3.5" /> Equipe
              </Button>
            </SheetTrigger>
            <SheetContent className="w-full sm:w-[450px]">
              <SheetHeader>
                <SheetTitle>Equipe do Projeto</SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-4">
                <p className="text-xs text-muted-foreground">
                  Lista quem já tem acesso à empresa deste projeto. Ative para incluir na equipe do projeto; gente nova é convidada em Admin &gt; Usuários.
                </p>
                <ScrollArea className="h-[calc(100vh-180px)]">
                  <div className="space-y-2">
                    {companyAccessProfiles.length === 0 && (
                      <p className="text-sm text-muted-foreground text-center py-8">Ninguém com acesso a esta empresa ainda.</p>
                    )}
                    {companyAccessProfiles.map((p) => {
                      const name = p.nickname?.trim() || p.full_name || p.email || "Sem nome";
                      const isMember = members.some((m) => m.user_id === p.id && m.status === "ativo");
                      const hasAssignedTask = tasks.some((t) => t.assigned_to === p.id);
                      return (
                        <div key={p.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={p.avatar_url || ""} />
                            <AvatarFallback className="text-xs">
                              {name ? name.charAt(0).toUpperCase() : <User className="h-3.5 w-3.5" />}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{name}</p>
                            {p.email && <p className="text-xs text-muted-foreground truncate">{p.email}</p>}
                          </div>
                          {!p.isAdmin && (
                            <Switch
                              checked={isMember || hasAssignedTask}
                              disabled={!canEdit}
                              onCheckedChange={() => toggleProjectMembership(p.id, isMember)}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </ScrollArea>
              </div>
            </SheetContent>
          </Sheet>
          <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs">
                <History className="h-3.5 w-3.5" /> Histórico
              </Button>
            </SheetTrigger>
            <SheetContent className="w-full sm:w-[450px]">
              <SheetHeader>
                <SheetTitle>Histórico do Projeto</SheetTitle>
              </SheetHeader>
              <ScrollArea className="h-[calc(100vh-80px)] mt-4 pr-4">
                <div className="space-y-3">
                  {history.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-8">Nenhum registro</p>
                  )}
                  {history.map((entry) => (
                    <div key={`${entry.source}-${entry.id}`} className="border rounded-lg p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{formatHistoryTitle(entry)}</span>
                        {entry.source === "project" && entry.previous_data && entry.action !== "create" && entry.action !== "delete" && (
                          <Button variant="ghost" size="sm" className="h-6 gap-1 text-xs shrink-0" onClick={() => undoHistory(entry)}>
                            <Undo2 className="h-3 w-3" /> Desfazer
                          </Button>
                        )}
                      </div>
                      {formatHistoryDetails(entry) && (
                        <p className="text-xs text-muted-foreground">{formatHistoryDetails(entry)}</p>
                      )}
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>{((entry.profiles as any)?.nickname?.trim()) || (entry.profiles as any)?.full_name || "Sistema"}</span>
                        <span>{new Date(entry.created_at).toLocaleString("pt-BR")}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </SheetContent>
          </Sheet>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => {
              setSelectedPrintIds(new Set(tasks.map((t) => t.id)));
              setPrintOpen(true);
            }}
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir
          </Button>
      </div>
      </div>

      {viewMode === "visao_geral" ? (
        <ProjectOverview
          projectId={projectId!}
          canEdit={canEdit}
          members={members as any}
          totalTasks={tasks.filter((t) => !t.parent_task_id).length}
          doneTasks={tasks.filter((t) => !t.parent_task_id && t.status === "concluido").length}
        />
      ) : viewMode === "cronograma" ? (
        <ProjectTimeline tasks={tasks.filter(matchesAssignee)} columns={columns} onOpenTask={setSelectedTask} />
      ) : viewMode === "painel" ? (
        <ProjectDashboard tasks={tasks} columns={columns} onOpenTask={setSelectedTask} />
      ) : viewMode === "planejamento" ? (
        <PresentationBuilder projectId={projectId!} projectName={projectName} />
      ) : viewMode === "apresentacao" ? (
        <PresentationsTab
          projectId={projectId!}
          projectName={projectName}
          canEdit={canEdit}
          onEditPlanning={() => toggleViewMode("planejamento")}
        />
      ) : viewMode === "lista" ? (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="space-y-4">
            {columns.map((col) => {
              const colTasks = tasks
                .filter((t) => t.status === col.slug && matchesAssignee(t))
                .sort((a, b) => {
                  if (a.due_date && b.due_date) {
                    const diff = parseISO(a.due_date).getTime() - parseISO(b.due_date).getTime();
                    return sortPrazo === "asc" ? diff : -diff;
                  }
                  if (!a.due_date && !b.due_date) return a.position - b.position;
                  return a.due_date ? -1 : 1;
                });

              return (
                <div key={col.slug} className="space-y-1 group">
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    {editingColumnId === col.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editColumnLabel}
                          onChange={(e) => setEditColumnLabel(e.target.value)}
                          className="h-6 text-xs w-32"
                          autoFocus
                          onKeyDown={(e) => { if (e.key === "Enter") saveColumnLabel(col); if (e.key === "Escape") setEditingColumnId(null); }}
                        />
                        <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => saveColumnLabel(col)}>
                          <Check className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditingColumnId(null)}>
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Popover>
                          <PopoverTrigger asChild>
                            <button className="h-4 w-4 rounded-full shrink-0 border border-border" style={{ backgroundColor: col.color }} />
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-2" align="start">
                            <div className="flex gap-1.5 items-center">
                              {COLOR_PALETTE.map((c) => (
                                <button key={c} className={`h-6 w-6 rounded-full border-2 ${col.color === c ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: c }} onClick={() => saveColumnColor(col.id, c)} />
                              ))}
                              <label className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground flex items-center justify-center cursor-pointer" title="Cor personalizada">
                                <Pencil className="h-3 w-3 text-muted-foreground" />
                                <input type="color" className="sr-only" value={col.color} onChange={(e) => saveColumnColor(col.id, e.target.value)} />
                              </label>
                            </div>
                          </PopoverContent>
                        </Popover>
                        <Badge
                          className="text-xs cursor-pointer"
                          variant="secondary"
                          style={{ backgroundColor: `${col.color}20`, color: col.color }}
                          onClick={() => { if (canEdit) { setEditingColumnId(col.id); setEditColumnLabel(col.label); } }}
                        >
                          {col.label}
                        </Badge>
                        <span className="text-xs text-muted-foreground">{colTasks.length}</span>
                        {canEdit && columns.length > 1 && (
                          <Button variant="ghost" size="icon" className="h-5 w-5 opacity-0 group-hover:opacity-100 text-destructive" onClick={() => setDeleteColumnId(col.id)}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                  <Droppable droppableId={col.slug}>
                    {(provided) => (
                      <div ref={provided.innerRef} {...provided.droppableProps} className="rounded-lg border divide-y min-h-[40px]">
                        {colTasks.map((task, index) => (
                          <Draggable key={task.id} draggableId={task.id} index={index}>
                            {(provided, snapshot) => (
                              <div
                                ref={provided.innerRef}
                                {...provided.draggableProps}
                                className={`hover:bg-muted/50 ${snapshot.isDragging ? "bg-muted shadow-lg" : ""}`}
                                style={{
                                  ...provided.draggableProps.style,
                                  borderLeft: task.color ? `4px solid ${task.color}` : undefined,
                                }}
                              >
                                <div className="flex items-center gap-3 px-3 py-2 cursor-pointer">
                                  <div {...provided.dragHandleProps} className="cursor-grab shrink-0">
                                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => toggleTaskDone(task, e)}
                                    title={task.status === "concluido" ? "Reabrir tarefa" : "Concluir tarefa"}
                                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                                      task.status === "concluido"
                                        ? "border-emerald-500 bg-emerald-500 text-white"
                                        : "border-muted-foreground/40 text-transparent hover:border-emerald-500 hover:text-emerald-500"
                                    }`}
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>
                                  {canEdit && (
                                    <Popover>
                                      <PopoverTrigger asChild>
                                        <button className="h-3.5 w-3.5 rounded-full shrink-0 border border-border" style={{ backgroundColor: task.color || "transparent" }} />
                                      </PopoverTrigger>
                                      <PopoverContent className="w-auto p-2" align="start">
                                        <div className="flex gap-1.5 items-center">
                                          <button className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground" onClick={() => saveTaskColor(task.id, null)} title="Sem cor" />
                                          {COLOR_PALETTE.map((c) => (
                                            <button key={c} className={`h-6 w-6 rounded-full border-2 ${task.color === c ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: c }} onClick={() => saveTaskColor(task.id, c)} />
                                          ))}
                                          <label className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground flex items-center justify-center cursor-pointer" title="Cor personalizada">
                                            <Pencil className="h-3 w-3 text-muted-foreground" />
                                            <input type="color" className="sr-only" value={task.color || "#000000"} onChange={(e) => saveTaskColor(task.id, e.target.value)} />
                                          </label>
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                  <p
                                    className="flex-1 text-sm font-medium hover:text-primary min-w-0 flex items-start gap-1"
                                    onClick={() => setSelectedTask(task.id)}
                                  >
                                    {task.parent_task_id && (
                                      <span title="Subtarefa" className="mt-0.5"><CornerDownRight className="h-3 w-3 text-muted-foreground shrink-0" /></span>
                                    )}
                                    <span className={`line-clamp-2 leading-snug break-words ${task.status === "concluido" ? "text-muted-foreground line-through" : ""}`}>{task.title}</span>
                                  </p>
                                  <span className="hidden md:block w-[200px] shrink-0 text-xs text-muted-foreground truncate" title={task.description || undefined}>
                                    {task.description || ""}
                                  </span>
                                  <div className="flex w-[64px] shrink-0 items-center justify-end gap-2">
                                    {taskMedia[task.id] && (
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); toggleMediaVisible(task.id); }}
                                        className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground"
                                        title={visibleMedia[task.id] ? "Ocultar mídia" : "Mostrar mídia"}
                                      >
                                        {visibleMedia[task.id] ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                                        <ImageIcon className="h-3 w-3" />{taskMedia[task.id].count}
                                      </button>
                                    )}
                                    {commentCounts[task.id] > 0 && (
                                      <span className="flex items-center gap-0.5 text-xs text-muted-foreground" title="Comentários">
                                        <MessageSquare className="h-3 w-3" />{commentCounts[task.id]}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex w-[64px] shrink-0 justify-center">
                                    <Badge className={`text-[10px] ${PRIORITY_COLORS[task.priority] || ""}`} variant="secondary">
                                      {PRIORITY_LABEL[task.priority] || task.priority}
                                    </Badge>
                                  </div>
                                  <div className="w-[104px] shrink-0">
                                    {task.due_date && (
                                      <span
                                        className={`flex items-center gap-1 text-xs whitespace-nowrap ${
                                          task.status !== "concluido" && task.due_date < format(new Date(), "yyyy-MM-dd")
                                            ? "font-medium text-red-600"
                                            : "text-muted-foreground"
                                        }`}
                                        onClick={() => setSelectedTask(task.id)}
                                      >
                                        <Calendar className="h-3 w-3 shrink-0" />
                                        {format(parseISO(task.due_date), "d MMM", { locale: ptBR })}
                                        {task.due_time && ` ${formatDueTime(task.due_time)}`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="w-[110px] shrink-0">
                                    {(() => {
                                      const a = getAssigneeDisplay(task);
                                      if (!a) return null;
                                      return (
                                        <span className="flex items-center gap-1" title={a.name}>
                                          <Avatar className="h-5 w-5 shrink-0">
                                            <AvatarImage src={a.avatarUrl || ""} />
                                            <AvatarFallback className="text-[9px]">{a.initial}</AvatarFallback>
                                          </Avatar>
                                          <span className="text-xs text-muted-foreground truncate">{a.name}</span>
                                        </span>
                                      );
                                    })()}
                                  </div>
                                </div>
                                {taskMedia[task.id] && visibleMedia[task.id] && (
                                  <div className="px-3 pb-2">
                                    {taskMedia[task.id].file_type === "video" ? (
                                      <div className="h-20 w-32 bg-muted rounded flex items-center justify-center">
                                        <Play className="h-6 w-6 text-muted-foreground" />
                                      </div>
                                    ) : (
                                      <img
                                        src={taskMedia[task.id].file_url}
                                        alt=""
                                        className="h-20 w-32 object-cover rounded cursor-pointer"
                                        onClick={() => setSelectedTask(task.id)}
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                        {colTasks.length === 0 && (
                          <div className="text-center py-4 text-muted-foreground text-sm">
                            Nenhuma tarefa
                          </div>
                        )}
                      </div>
                    )}
                  </Droppable>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 justify-start gap-1.5 px-2 text-sm text-muted-foreground hover:text-foreground"
                      onClick={() => { setNewStatus(col.slug); setNewTaskOpen(true); }}
                    >
                      <Plus className="h-4 w-4" /> Adicionar tarefa
                    </Button>
                  )}
                </div>
              );
            })}
            {canEdit && (
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={addColumn}>
                <Plus className="h-3 w-3" /> Adicionar coluna
              </Button>
            )}
          </div>
        </DragDropContext>
      ) : viewMode === "calendario" ? (
        <TaskCalendarView
          tasks={calendarTasks}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          getTaskColor={getTaskColor}
          onOpenTask={(t) => setSelectedTask(t.id)}
          onCreate={openNewTaskForDay}
          onToggleComplete={toggleTaskDone}
          onMoveTask={onCalendarDragEnd}
          undatedTasks={undatedTasks}
          onOpenUndated={(id) => setSelectedTask(id)}
          canEdit={canEdit}
          canDragTask={canDragCalendarTask}
          renderTaskMeta={renderCalendarTaskMeta}
          storageKey="kanban-cal-view-mode"
          focusDate={calendarFocusDate}
        />
      ) : (
        <DragDropContext onDragStart={() => setBoardDragging(true)} onDragEnd={(r) => { setBoardDragging(false); onColumnDragEnd(r); }}>
          <Droppable
            droppableId="board-columns"
            direction="horizontal"
            type="COLUMN"
            renderClone={(provided, snapshot, rubric) => {
              const col = columns[rubric.source.index];
              return (
                <div
                  ref={provided.innerRef}
                  {...provided.draggableProps}
                  {...provided.dragHandleProps}
                  className="rounded-lg border bg-card shadow-lg p-3 w-[280px]"
                >
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 rounded-full shrink-0" style={{ backgroundColor: col.color }} />
                    <span className="font-medium text-sm truncate">{col.label}</span>
                    <Badge variant="secondary" className="text-xs ml-auto shrink-0">
                      {getColumnTasks(col.slug).length}
                    </Badge>
                  </div>
                </div>
              );
            }}
          >
            {(colProvided) => (
          <>
          <div
            ref={(el) => { colProvided.innerRef(el); boardScrollRef.current = el; }}
            {...colProvided.droppableProps}
            className={cn("flex gap-4 overflow-x-auto pb-4 scrollbar-hide px-1", !boardDragging && "snap-x snap-mandatory md:snap-none")}
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {columns.map((col, colIdx) => (
              <Draggable key={col.slug} draggableId={col.slug} index={colIdx} isDragDisabled={!canEdit}>
                {(colDragProvided, colDragSnapshot) => (
              <div
                ref={colDragProvided.innerRef}
                {...colDragProvided.draggableProps}
                className={cn(
                  "group rounded-lg bg-muted/50 p-2 min-h-[200px] min-w-[85vw] w-[85vw] md:min-w-[296px] md:w-[296px] shrink-0 snap-start flex flex-col",
                  colDragSnapshot.isDragging && "opacity-40",
                )}
>
                <div className="mb-2 flex items-center justify-between rounded-md bg-muted px-2 py-1.5">
                  {editingColumnId === col.id ? (
                    <div className="flex items-center gap-1">
                      <Input
                        value={editColumnLabel}
                        onChange={(e) => setEditColumnLabel(e.target.value)}
                        className="h-6 text-xs w-24"
                        autoFocus
                        onKeyDown={(e) => { if (e.key === "Enter") saveColumnLabel(col); if (e.key === "Escape") setEditingColumnId(null); }}
                      />
                      <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => saveColumnLabel(col)}>
                        <Check className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      {canEdit && (
                        <div {...colDragProvided.dragHandleProps} className="cursor-grab text-muted-foreground opacity-40 hover:opacity-100 transition-opacity" title="Arrastar para reordenar">
                          <GripVertical className="h-4 w-4" />
                        </div>
                      )}
                      <Popover>
                        <PopoverTrigger asChild>
                          <button className="h-4 w-4 rounded-full shrink-0 border border-border" style={{ backgroundColor: col.color }} />
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-2" align="start">
                          <div className="flex gap-1.5 items-center">
                            {COLOR_PALETTE.map((c) => (
                              <button key={c} className={`h-6 w-6 rounded-full border-2 ${col.color === c ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: c }} onClick={() => saveColumnColor(col.id, c)} />
                            ))}
                            <label className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground flex items-center justify-center cursor-pointer" title="Cor personalizada">
                              <Pencil className="h-3 w-3 text-muted-foreground" />
                              <input type="color" className="sr-only" value={col.color} onChange={(e) => saveColumnColor(col.id, e.target.value)} />
                            </label>
                          </div>
                        </PopoverContent>
                      </Popover>
                      <h3
                        className="font-semibold text-sm cursor-pointer hover:text-primary"
                        onClick={() => { if (canEdit) { setEditingColumnId(col.id); setEditColumnLabel(col.label); } }}
                      >
                        {col.label}
                      </h3>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    <span className="px-1 text-sm text-muted-foreground">{getColumnTasks(col.slug).length}</span>
                    {canEdit && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
                        onClick={() => { setNewStatus(col.slug); setNewTaskOpen(true); }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canEdit && columns.length > 1 && (
                      <Button variant="ghost" size="icon" className="h-5 w-5 opacity-0 group-hover:opacity-100 text-destructive" onClick={() => setDeleteColumnId(col.id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
                <Droppable droppableId={col.slug}>
                  {(provided) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={cn(
                        "space-y-2 min-h-[100px] flex flex-col",
                        getColumnTasks(col.slug).length === 0 && "flex-1 items-center justify-center",
                      )}
                    >
                      {getColumnTasks(col.slug).map((task, index) => {
                        const media = taskMedia[task.id];
                        return (
                          <Draggable key={task.id} draggableId={task.id} index={index}>
                            {(provided, snapshot) => (
                              <div
                                ref={provided.innerRef}
                                {...provided.draggableProps}
                                className={`bg-card rounded-lg border overflow-hidden shadow-sm transition-shadow ${
                                  snapshot.isDragging ? "shadow-lg" : "hover:shadow-md"
                                }`}
                                style={{
                                  ...provided.draggableProps.style,
                                  borderLeft: task.color ? `4px solid ${task.color}` : undefined,
                                }}
                              >
                                {media && visibleMedia[task.id] && (
                                  <div className="relative h-28 w-full cursor-pointer" onClick={() => setSelectedTask(task.id)}>
                                    {media.file_type === "video" ? (
                                      <div className="relative h-full w-full bg-muted flex items-center justify-center">
                                        <Play className="h-8 w-8 text-muted-foreground" />
                                      </div>
                                    ) : (
                                      <img src={media.file_url} alt="" className="w-full h-full object-cover" />
                                    )}
                                    {media.count > 1 && (
                                      <Badge variant="secondary" className="absolute top-1 right-1 text-[10px] px-1.5 py-0.5 bg-background/80 backdrop-blur-sm">
                                        <ImageIcon className="h-3 w-3 mr-0.5" />+{media.count - 1}
                                      </Badge>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); toggleMediaVisible(task.id); }}
                                      className="absolute top-1 left-1 h-6 w-6 rounded-full bg-background/80 backdrop-blur-sm border border-border flex items-center justify-center hover:bg-background"
                                      title="Ocultar mídia"
                                    >
                                      <EyeOff className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                                <div className="p-3">
                                  <div className="flex items-start gap-2">
                                    <div {...provided.dragHandleProps} className="mt-0.5 cursor-grab">
                                      <GripVertical className="h-4 w-4 text-muted-foreground" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <KanbanCardBody
                                        task={task}
                                        parentTitle={task.parent_task_id ? taskById[task.parent_task_id]?.title : undefined}
                                        commentCount={commentCounts[task.id] || 0}
                                        assignee={getAssigneeDisplay(task)}
                                        onOpen={() => setSelectedTask(task.id)}
                                        onToggleDone={(e) => toggleTaskDone(task, e)}
                                        titleTrailingSlot={media && !visibleMedia[task.id] && (
                                          <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); toggleMediaVisible(task.id); }}
                                            className="shrink-0 h-6 w-6 rounded-md hover:bg-accent flex items-center justify-center text-muted-foreground hover:text-foreground"
                                            title="Mostrar mídia"
                                          >
                                            <Eye className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                        colorSlot={canEdit && (
                                          <Popover>
                                            <PopoverTrigger asChild>
                                              <button className="h-3.5 w-3.5 rounded-full shrink-0 border border-border" style={{ backgroundColor: task.color || "transparent" }} title="Cor da tarefa" />
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto p-2" align="start">
                                              <div className="flex gap-1.5 items-center">
                                                <button className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground" onClick={() => saveTaskColor(task.id, null)} title="Sem cor" />
                                                {COLOR_PALETTE.map((c) => (
                                                  <button key={c} className={`h-6 w-6 rounded-full border-2 ${task.color === c ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: c }} onClick={() => saveTaskColor(task.id, c)} />
                                                ))}
                                                <label className="h-6 w-6 rounded-full border-2 border-dashed border-muted-foreground flex items-center justify-center cursor-pointer" title="Cor personalizada">
                                                  <Pencil className="h-3 w-3 text-muted-foreground" />
                                                  <input type="color" className="sr-only" value={task.color || "#000000"} onChange={(e) => saveTaskColor(task.id, e.target.value)} />
                                                </label>
                                              </div>
                                            </PopoverContent>
                                          </Popover>
                                        )}
                                      />
                                      {!isAdmin && task.status === "concluido" && (
                                        <div className="flex gap-2 mt-2">
                                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => approveTask(task.id)}>
                                            <ThumbsUp className="h-3 w-3" /> Aprovar
                                          </Button>
                                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => requestAdjust(task.id)}>
                                            <RotateCcw className="h-3 w-3" /> Ajuste
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}
                          </Draggable>
                        );
                      })}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2 h-8 justify-start gap-1.5 px-2 text-sm text-muted-foreground hover:text-foreground"
                    onClick={() => { setNewStatus(col.slug); setNewTaskOpen(true); }}
                  >
                    <Plus className="h-4 w-4" /> Adicionar uma tarefa
                  </Button>
                )}
              </div>
                )}
              </Draggable>
            ))}
            {colProvided.placeholder}
            {canEdit && (
              <div className="flex items-center justify-center shrink-0 min-h-[200px]">
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full border-2 border-dashed border-muted text-muted-foreground hover:text-foreground hover:border-foreground" onClick={addColumn}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
          {columns.length > 1 && (
            <div className="flex md:hidden items-center justify-center gap-1.5 pt-1">
              {columns.map((col, i) => (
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
          </>
            )}
          </Droppable>
        </DragDropContext>
      )}

      {projectId && (
        <ManageColumnsDialog
          open={manageColumnsOpen}
          onOpenChange={setManageColumnsOpen}
          projectId={projectId}
          columns={columns}
          taskCounts={tasks.reduce((acc: Record<string, number>, t) => { acc[t.status] = (acc[t.status] || 0) + 1; return acc; }, {})}
          onChanged={() => { loadColumns(); load(); }}
        />
      )}

      <NewTaskDialog
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        variant="sheet"
        fixedProjectId={projectId!}
        fixedProjectProfiles={companyAccessProfiles}
        defaultDate={newTaskDate}
        defaultStatusSlug={newStatus}
        statusOptions={columns.map((c) => ({ slug: c.slug, label: c.label }))}
        computePosition={(slug) => {
          const colTasks = tasks.filter((t) => t.status === slug);
          return colTasks.reduce((max, t) => Math.max(max, t.position), -1) + 1;
        }}
        onCreated={handleTaskCreated}
        extraFields={
          <>
            {/* Color */}
            <div className="space-y-2">
              <Label>Cor da tarefa</Label>
              <div className="flex gap-1.5 items-center">
                <button
                  className={`h-6 w-6 rounded-full border-2 ${!newColor ? "border-foreground" : "border-transparent"} bg-muted`}
                  onClick={() => setNewColor(null)}
                  title="Sem cor"
                />
                {COLOR_PALETTE.map((c) => (
                  <button key={c} className={`h-6 w-6 rounded-full border-2 ${newColor === c ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: c }} onClick={() => setNewColor(c)} />
                ))}
              </div>
            </div>

            {/* Checklist */}
            <div className="space-y-2">
              <Label>Checklist</Label>
              {newCheckItems.length > 0 && (
                <div className="space-y-1">
                  {newCheckItems.map((item, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      <CheckSquare className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="flex-1">{item}</span>
                      <button onClick={() => setNewCheckItems((prev) => prev.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-destructive">
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  placeholder="Novo item..."
                  value={newCheckInput}
                  onChange={(e) => setNewCheckInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newCheckInput.trim()) {
                      e.preventDefault();
                      setNewCheckItems((prev) => [...prev, newCheckInput.trim()]);
                      setNewCheckInput("");
                    }
                  }}
                  className="h-8 text-sm"
                />
                <Button size="sm" variant="outline" onClick={() => { if (newCheckInput.trim()) { setNewCheckItems((prev) => [...prev, newCheckInput.trim()]); setNewCheckInput(""); } }}>
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
            </div>

            {/* File Upload */}
            <div className="space-y-2">
              <Label>Mídias e Documentos</Label>
              {newFiles.length > 0 && (
                <div className="space-y-1">
                  {newFiles.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="flex-1 truncate">{f.name}</span>
                      <button onClick={() => setNewFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-destructive">
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="flex items-center gap-2 cursor-pointer text-sm text-muted-foreground hover:text-foreground transition-colors">
                <Upload className="h-4 w-4" />
                Adicionar arquivos
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      setNewFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </>
        }
      />

      {selectedTask && (
        <TaskDetail
          taskId={selectedTask}
          onClose={() => { setSelectedTask(null); clearTaskParam(); load(); }}
          onTaskDeleted={load}
          projectMembers={members}
          companyAccessProfiles={companyAccessProfiles}
        />
      )}

      <AlertDialog open={!!deleteColumnId} onOpenChange={(open) => { if (!open) setDeleteColumnId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir coluna "{columns.find((c) => c.id === deleteColumnId)?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>
              As tarefas desta coluna serão movidas para a primeira coluna restante.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteColumnId && deleteColumn(deleteColumnId)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Print selection dialog */}
      <Dialog open={printOpen} onOpenChange={setPrintOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Preparar impressão</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 pb-2">
            <Button variant="outline" size="sm" onClick={() => setSelectedPrintIds(new Set(tasks.map((t) => t.id)))}>
              Selecionar todas
            </Button>
            <Button variant="outline" size="sm" onClick={() => setSelectedPrintIds(new Set())}>
              Limpar seleção
            </Button>
            <span className="text-xs text-muted-foreground ml-auto">
              {selectedPrintIds.size} de {tasks.length} selecionadas
            </span>
          </div>
          <ScrollArea className="flex-1 pr-3 -mr-3">
            <div className="space-y-4">
              {columns.map((col) => {
                const colTasks = tasks.filter((t) => t.status === col.slug);
                if (colTasks.length === 0) return null;
                const allSelected = colTasks.every((t) => selectedPrintIds.has(t.id));
                return (
                  <div key={col.id} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={(checked) => {
                          setSelectedPrintIds((prev) => {
                            const next = new Set(prev);
                            colTasks.forEach((t) => {
                              if (checked) next.add(t.id);
                              else next.delete(t.id);
                            });
                            return next;
                          });
                        }}
                      />
                      <span className="font-medium text-sm" style={{ color: col.color }}>
                        {col.label}
                      </span>
                      <span className="text-xs text-muted-foreground">({colTasks.length})</span>
                    </div>
                    <div className="ml-6 space-y-1">
                      {colTasks.map((t) => (
                        <label
                          key={t.id}
                          className="flex items-start gap-2 text-sm cursor-pointer hover:bg-muted/50 rounded px-2 py-1"
                        >
                          <Checkbox
                            checked={selectedPrintIds.has(t.id)}
                            onCheckedChange={(checked) => {
                              setSelectedPrintIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(t.id);
                                else next.delete(t.id);
                                return next;
                              });
                            }}
                          />
                          <span className="flex-1">{t.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPrintOpen(false)}>Cancelar</Button>
            <Button
              disabled={selectedPrintIds.size === 0}
              onClick={() => {
                setPrintOpen(false);
                setTimeout(() => window.print(), 200);
              }}
            >
              <Printer className="h-4 w-4 mr-2" /> Gerar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PrintProjectView
        projectName={projectName}
        companyName={companyName}
        appName={appSettings.app_name}
        logoUrl={appSettings.logo_url}
        tasks={tasks.filter((t) => selectedPrintIds.has(t.id))}
        columns={columns}
        members={members}
        mediaByTask={printMediaByTask}
      />
    </div>
  );
}
