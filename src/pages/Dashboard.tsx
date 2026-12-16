import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Building2,
  FolderKanban,
  CheckSquare,
  Clock,
  AlertTriangle,
  AlertCircle,
  Activity,
  MessageSquare,
  Pencil,
  Trash2,
  Archive,
  ArchiveRestore,
  FilePlus2,
  Undo2,
  StickyNote,
  ListChecks,
  Check,
  Plus,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { formatDistanceToNow, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";

type PendingTask = {
  id: string;
  title: string;
  due_date: string | null;
  priority: "baixa" | "media" | "alta" | "urgente";
  status: string;
  project_id: string | null;
  projects: { name: string } | null;
};

type ClientHealth = { id: string; name: string; open: number; overdue: number };
type TeamLoad = { id: string; name: string; open: number };

type Reminder = {
  id: string;
  text: string;
  done: boolean;
  position: number;
};

type ActivityItem = {
  id: string;
  kind: "task" | "project";
  action: string;
  actorName: string;
  label: string;
  created_at: string;
};

const priorityColor: Record<string, string> = {
  baixa: "bg-blue-500",
  media: "bg-yellow-500",
  alta: "bg-orange-500",
  urgente: "bg-red-500",
};

const priorityLabel: Record<string, string> = {
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
  urgente: "Urgente",
};

const PROJECT_ACTION_LABELS: Record<string, string> = {
  create: "criou o projeto",
  update: "atualizou o projeto",
  archive: "arquivou o projeto",
  unarchive: "desarquivou o projeto",
  delete: "excluiu o projeto",
  undo: "desfez uma alteração no projeto",
};

function getActivityIcon(kind: "task" | "project", action: string) {
  const a = action.toLowerCase();
  if (a.includes("coment")) return MessageSquare;
  if (kind === "project") {
    if (a === "create") return FilePlus2;
    if (a === "archive") return Archive;
    if (a === "unarchive") return ArchiveRestore;
    if (a === "delete") return Trash2;
    if (a === "undo") return Undo2;
    return Pencil;
  }
  if (a.includes("edit")) return Pencil;
  if (a.includes("exclu")) return Trash2;
  return CheckSquare;
}

export default function Dashboard() {
  const { isAdmin, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [stats, setStats] = useState({ companies: 0, projects: 0, tasks: 0, pendingUsers: 0, overdue: 0 });
  const [myOpen, setMyOpen] = useState<PendingTask[]>([]);
  const [clientHealth, setClientHealth] = useState<ClientHealth[]>([]);
  const [teamLoad, setTeamLoad] = useState<TeamLoad[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);

  const [noteContent, setNoteContent] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const noteSaveTimeout = useRef<ReturnType<typeof setTimeout>>();
  const noteSavedTimeout = useRef<ReturnType<typeof setTimeout>>();

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [newReminderText, setNewReminderText] = useState("");

  useEffect(() => {
    const load = async () => {
      const today = format(new Date(), "yyyy-MM-dd");

      const [companies, projects, tasksCount, overdueCount, pendingUsersRes] = await Promise.all([
        supabase.from("companies").select("id", { count: "exact", head: true }),
        supabase.from("projects").select("id", { count: "exact", head: true }),
        supabase.from("tasks").select("id", { count: "exact", head: true }),
        supabase
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .lt("due_date", today)
          .not("status", "in", "(aprovado,concluido)"),
        isAdmin
          ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pendente")
          : Promise.resolve({ count: 0 } as any),
      ]);

      setStats({
        companies: companies.count || 0,
        projects: projects.count || 0,
        tasks: tasksCount.count || 0,
        pendingUsers: pendingUsersRes.count || 0,
        overdue: overdueCount.count || 0,
      });
    };
    load();
  }, [isAdmin]);

  // Extraída (em vez de inline no useEffect) pra poder ser chamada também no
  // refetch por foco da janela e ao revisitar /dashboard, não só quando
  // `user` muda.
  const loadPending = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("tasks")
      .select("id, title, due_date, priority, status, project_id, projects(name)")
      .eq("assigned_to", user.id)
      .not("status", "in", "(aprovado,concluido)")
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(500);
    setMyOpen((data || []) as unknown as PendingTask[]);
  }, [user]);

  // Visão do gestor (só admin): carga por pessoa e saúde por cliente.
  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      const today = format(new Date(), "yyyy-MM-dd");
      const [{ data: openTasks }, { data: profs }] = await Promise.all([
        supabase
          .from("tasks")
          .select("assigned_to, due_date, projects(company_id, companies(id, name))")
          .not("status", "in", "(aprovado,concluido)")
          .limit(3000),
        supabase.from("profiles").select("id, full_name, nickname").eq("status", "aprovado"),
      ]);
      const names = new Map<string, string>();
      ((profs || []) as any[]).forEach((p) => names.set(p.id, p.nickname?.trim() || p.full_name || "Sem nome"));
      const byUser = new Map<string, number>();
      const byCompany = new Map<string, ClientHealth>();
      ((openTasks || []) as any[]).forEach((t) => {
        if (t.assigned_to) byUser.set(t.assigned_to, (byUser.get(t.assigned_to) || 0) + 1);
        const c = t.projects?.companies;
        if (c?.id) {
          const cur = byCompany.get(c.id) || { id: c.id, name: c.name, open: 0, overdue: 0 };
          cur.open += 1;
          if (t.due_date && t.due_date < today) cur.overdue += 1;
          byCompany.set(c.id, cur);
        }
      });
      setTeamLoad(
        [...byUser.entries()]
          .map(([id, open]) => ({ id, name: names.get(id) || "Sem nome", open }))
          .sort((x, y) => y.open - x.open)
          .slice(0, 8),
      );
      setClientHealth([...byCompany.values()].sort((x, y) => y.overdue - x.overdue || y.open - x.open));
    })();
  }, [isAdmin]);

  async function completeTask(id: string) {
    setMyOpen((prev) => prev.filter((t) => t.id !== id));
    await supabase.from("tasks").update({ status: "concluido" }).eq("id", id);
  }

  // Refaz ao montar (inclui revisitar /dashboard) e sempre que `user` muda —
  // não fica preso a rodar só uma vez por sessão.
  useEffect(() => {
    loadPending();
  }, [loadPending, location.pathname]);

  // Refaz ao a janela ganhar foco de novo (ex: usuário volta de outra aba
  // depois de concluir/editar uma tarefa em outro lugar).
  useEffect(() => {
    const onFocus = () => loadPending();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadPending]);

  useEffect(() => {
    const loadActivity = async () => {
      const [taskHistoryRes, projectHistoryRes] = await Promise.all([
        supabase
          .from("task_history")
          .select("id, action, created_at, tasks(title), profiles:user_id(full_name, nickname)")
          .order("created_at", { ascending: false })
          .limit(8),
        supabase
          .from("project_history")
          .select("id, action, created_at, projects(name), profiles:user_id(full_name, nickname)")
          .order("created_at", { ascending: false })
          .limit(8),
      ]);

      const taskItems: ActivityItem[] = ((taskHistoryRes.data || []) as any[]).map((h) => ({
        id: `task-${h.id}`,
        kind: "task",
        action: h.action,
        actorName: h.profiles?.nickname?.trim() || h.profiles?.full_name || "Alguém",
        label: `${h.action}${h.tasks?.title ? ` "${h.tasks.title}"` : ""}`,
        created_at: h.created_at,
      }));

      const projectItems: ActivityItem[] = ((projectHistoryRes.data || []) as any[]).map((p) => ({
        id: `project-${p.id}`,
        kind: "project",
        action: p.action,
        actorName: p.profiles?.nickname?.trim() || p.profiles?.full_name || "Alguém",
        label: `${PROJECT_ACTION_LABELS[p.action] || p.action}${p.projects?.name ? ` "${p.projects.name}"` : ""}`,
        created_at: p.created_at,
      }));

      const merged = [...taskItems, ...projectItems]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 8);
      setActivity(merged);
    };
    loadActivity();
  }, []);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase.from("user_notes").select("content").eq("user_id", user.id).maybeSingle();
      setNoteContent(data?.content || "");
    })();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase
        .from("user_reminders")
        .select("id, text, done, position")
        .eq("user_id", user.id)
        .order("position", { ascending: true });
      setReminders((data || []) as Reminder[]);
    })();
  }, [user]);

  function handleNoteChange(value: string) {
    setNoteContent(value);
    if (!user) return;
    if (noteSaveTimeout.current) clearTimeout(noteSaveTimeout.current);
    noteSaveTimeout.current = setTimeout(async () => {
      await supabase.from("user_notes").upsert({ user_id: user.id, content: value, updated_at: new Date().toISOString() });
      setNoteSaved(true);
      if (noteSavedTimeout.current) clearTimeout(noteSavedTimeout.current);
      noteSavedTimeout.current = setTimeout(() => setNoteSaved(false), 2000);
    }, 800);
  }

  async function addReminder() {
    if (!newReminderText.trim() || !user) return;
    const maxPos = reminders.reduce((m, r) => Math.max(m, r.position), -1);
    const { data, error } = await supabase
      .from("user_reminders")
      .insert({ user_id: user.id, text: newReminderText.trim(), position: maxPos + 1 })
      .select("id, text, done, position")
      .single();
    if (!error && data) {
      setReminders((prev) => [...prev, data as Reminder]);
      setNewReminderText("");
    }
  }

  async function toggleReminder(r: Reminder) {
    const done = !r.done;
    setReminders((prev) => prev.map((x) => (x.id === r.id ? { ...x, done } : x)));
    await supabase.from("user_reminders").update({ done }).eq("id", r.id);
  }

  async function deleteReminder(id: string) {
    setReminders((prev) => prev.filter((r) => r.id !== id));
    await supabase.from("user_reminders").delete().eq("id", id);
  }

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const weekEndStr = format(new Date(Date.now() + 6 * 86400000), "yyyy-MM-dd");
  const overdueTasks = myOpen.filter((t) => t.due_date && t.due_date < todayStr);
  const todayTasks = myOpen.filter((t) => t.due_date === todayStr);
  const weekCount = myOpen.filter((t) => t.due_date && t.due_date >= todayStr && t.due_date <= weekEndStr).length;
  const noDateCount = myOpen.filter((t) => !t.due_date).length;
  const myCounters = [
    { label: "Abertas", value: myOpen.length, to: "/minhas-tarefas?view=lista", tone: "" },
    { label: "Atrasadas", value: overdueTasks.length, to: "/minhas-tarefas?view=lista&due=overdue", tone: "text-red-600" },
    { label: "Vencem na semana", value: weekCount, to: "/minhas-tarefas?view=lista&due=week", tone: "" },
    { label: "Sem data", value: noDateCount, to: "/minhas-tarefas?view=lista&due=no_date", tone: "text-muted-foreground" },
  ];
  const maxLoad = Math.max(1, ...teamLoad.map((t) => t.open));

  function MyDayRow({ t }: { t: PendingTask }) {
    const late = !!t.due_date && t.due_date < todayStr;
    return (
      <div
        className="flex items-center gap-2 px-3 py-2 hover:bg-accent/40 cursor-pointer text-sm"
        onClick={() => navigate(t.project_id ? `/projetos/${t.project_id}?task=${t.id}` : `/minhas-tarefas?task=${t.id}`)}
      >
        <button
          type="button"
          aria-label="Concluir tarefa"
          onClick={(e) => { e.stopPropagation(); completeTask(t.id); }}
          className="h-[18px] w-[18px] shrink-0 rounded-full border border-muted-foreground/50 text-transparent hover:border-emerald-500 hover:text-emerald-500 flex items-center justify-center transition-colors"
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </button>
        <span className="flex-1 min-w-0 truncate">{t.title}</span>
        {t.projects?.name && (
          <span className="hidden sm:inline text-[11px] text-muted-foreground border rounded-md px-1.5 max-w-[120px] truncate">{t.projects.name}</span>
        )}
        {(t.priority === "alta" || t.priority === "urgente") && (
          <Badge variant="secondary" className={cn("text-[10px] px-1.5 py-0", t.priority === "urgente" ? "bg-red-100 text-red-800" : "bg-orange-100 text-orange-800")}>
            {priorityLabel[t.priority]}
          </Badge>
        )}
        {t.due_date && (
          <span className={cn("text-xs shrink-0", late ? "text-red-600 font-medium" : "text-muted-foreground")}>
            {t.due_date === todayStr ? "Hoje" : format(new Date(t.due_date + "T00:00:00"), "d MMM", { locale: ptBR }).replace(".", "")}
          </span>
        )}
      </div>
    );
  }

  const firstName =
    ((user?.user_metadata as any)?.full_name as string | undefined)?.split(" ")[0] || "";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const adminChips = [
    { label: "Empresas", value: stats.companies, to: "/empresas" },
    { label: "Projetos", value: stats.projects, to: "/empresas" },
    { label: "Tarefas", value: stats.tasks, to: "/empresas" },
    ...(stats.pendingUsers > 0 ? [{ label: "Aguardando aprovação", value: stats.pendingUsers, to: "/admin/usuarios?tab=pendentes" }] : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">
            {greeting}{firstName ? `, ${firstName}` : ""}
          </h2>
          <p className="text-sm text-muted-foreground">
            {format(new Date(), "EEEE, d 'de' MMMM", { locale: ptBR }).replace(/^./, (c) => c.toUpperCase())}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-1.5">
            {adminChips.map((c) => (
              <button
                key={c.label}
                onClick={() => navigate(c.to)}
                className="text-xs rounded-full border bg-card px-3 py-1 hover:bg-accent/50 transition-colors"
              >
                <span className="font-semibold">{c.value}</span>{" "}
                <span className="text-muted-foreground">{c.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {myCounters.map((c) => (
          <Card key={c.label} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => navigate(c.to)}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className={cn("text-3xl font-semibold mt-1", c.tone)}>{c.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 grid-cols-1 lg:grid-cols-3 items-start">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-primary" /> Meu dia
                </span>
                <button
                  onClick={() => navigate("/minhas-tarefas?view=lista")}
                  className="text-xs font-normal text-muted-foreground hover:text-foreground"
                >
                  Ver todas
                </button>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {overdueTasks.length === 0 && todayTasks.length === 0 ? (
                <p className="text-sm text-muted-foreground px-4 pb-4">Você está em dia! 🎉</p>
              ) : (
                <div className="divide-y">
                  {todayTasks.length > 0 && (
                    <div>
                      <p className="px-3 py-1.5 text-xs text-muted-foreground bg-muted/40">Hoje ({todayTasks.length})</p>
                      {todayTasks.slice(0, 8).map((t) => <MyDayRow key={t.id} t={t} />)}
                    </div>
                  )}
                  {overdueTasks.length > 0 && (
                    <div>
                      <p className="px-3 py-1.5 text-xs text-red-700 bg-red-50">Atrasadas ({overdueTasks.length})</p>
                      {overdueTasks.slice(0, 8).map((t) => <MyDayRow key={t.id} t={t} />)}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-5 w-5 text-primary" /> Saúde por cliente
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {clientHealth.length === 0 ? (
                  <p className="text-sm text-muted-foreground px-4 pb-4">Nenhuma tarefa aberta</p>
                ) : (
                  <div className="divide-y max-h-[420px] overflow-y-auto">
                    {clientHealth.map((c) => {
                      const late = c.open > 0 ? c.overdue / c.open : 0;
                      const dot = c.overdue === 0 ? "bg-emerald-500" : late > 0.3 ? "bg-red-500" : "bg-amber-500";
                      return (
                        <button
                          key={c.id}
                          onClick={() => navigate(`/empresas/${c.id}`)}
                          className="w-full flex items-center gap-3 px-3 py-2 text-sm text-left hover:bg-accent/40"
                        >
                          <span className={cn("h-2 w-2 rounded-full shrink-0", dot)} />
                          <span className="flex-1 min-w-0 truncate">{c.name}</span>
                          <div className="hidden sm:block w-24 h-1.5 rounded-full bg-muted shrink-0">
                            <div
                              className={cn("h-1.5 rounded-full", dot)}
                              style={{ width: `${Math.round((1 - late) * 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground shrink-0 w-20 text-right">
                            {c.overdue > 0 ? <span className="text-red-600">{c.overdue} atrasadas</span> : `${c.open} abertas`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-4 min-w-0">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2">
                  <ListChecks className="h-5 w-5 text-primary" /> Lembretes
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {reminders.length > 0 && (
                <div className="space-y-1.5">
                  {reminders.map((r) => (
                    <div key={r.id} className="flex items-center gap-2 group">
                      <Checkbox checked={r.done} onCheckedChange={() => toggleReminder(r)} />
                      <span className={cn("text-sm flex-1", r.done && "line-through opacity-50")}>{r.text}</span>
                      <button
                        onClick={() => deleteReminder(r.id)}
                        aria-label="Excluir lembrete"
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  value={newReminderText}
                  onChange={(e) => setNewReminderText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addReminder()}
                  placeholder="Novo lembrete..."
                  className="h-9 text-sm"
                />
                <Button size="icon" variant="outline" className="h-9 w-9 shrink-0" onClick={addReminder} aria-label="Adicionar lembrete">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2">
                  <StickyNote className="h-5 w-5 text-primary" /> Anotações
                </span>
                {noteSaved && (
                  <span className="text-xs font-normal text-muted-foreground flex items-center gap-1">
                    <Check className="h-3 w-3" /> Salvo
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                value={noteContent}
                onChange={(e) => handleNoteChange(e.target.value)}
                placeholder="Escreva suas anotações..."
                className="min-h-[110px] resize-y text-sm"
              />
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CheckSquare className="h-5 w-5 text-primary" /> Carga da equipe
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {teamLoad.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem dados</p>
                ) : (
                  teamLoad.map((m) => (
                    <div key={m.id} className="flex items-center gap-2 text-sm">
                      <span className="w-24 truncate">{m.name}</span>
                      <div className="flex-1 h-1.5 rounded-full bg-muted">
                        <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.round((m.open / maxLoad) * 100)}%` }} />
                      </div>
                      <span className="text-xs text-muted-foreground w-8 text-right">{m.open}</span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-5 w-5 text-primary" /> Atividade recente
              </CardTitle>
            </CardHeader>
            <CardContent>
              {activity.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma atividade recente</p>
              ) : (
                <div className="space-y-3">
                  {activity.slice(0, 6).map((a) => {
                    const Icon = getActivityIcon(a.kind, a.action);
                    return (
                      <div key={a.id} className="flex items-start gap-2.5 text-sm">
                        <Icon className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <p className="truncate">
                            <span className="font-medium">{a.actorName}</span>{" "}
                            <span className="text-muted-foreground">{a.label}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(a.created_at), { addSuffix: true, locale: ptBR })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
