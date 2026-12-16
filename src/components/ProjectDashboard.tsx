import { useMemo } from "react";
import { format, parseISO, addDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, CheckCircle2, Clock, ListChecks } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface DashTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
  assignee_name: string | null;
  assigned_to: string | null;
  parent_task_id?: string | null;
}
export interface DashColumn {
  id: string;
  slug: string;
  label: string;
  color: string;
}

function Stat({ icon: Icon, label, value, tone }: { icon: any; label: string; value: number; tone?: string }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center justify-between">
        <div>
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="text-3xl font-semibold mt-1">{value}</div>
        </div>
        <Icon className={`h-6 w-6 ${tone || "text-muted-foreground"}`} />
      </CardContent>
    </Card>
  );
}

function Bars({ rows }: { rows: { key: string; label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.every((r) => r.value === 0)) return <p className="text-sm text-muted-foreground py-6 text-center">Sem dados.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-3 text-sm">
          <div className="w-32 shrink-0 truncate text-muted-foreground" title={r.label}>{r.label}</div>
          <div className="flex-1 h-5 rounded bg-muted overflow-hidden">
            <div className="h-full rounded" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
          </div>
          <div className="w-8 text-right tabular-nums">{r.value}</div>
        </div>
      ))}
    </div>
  );
}

// Painel do projeto estilo Asana: totais, tarefas por coluna, por
// responsável, por prioridade e próximos prazos.
export function ProjectDashboard({
  tasks,
  columns,
  onOpenTask,
}: {
  tasks: DashTask[];
  columns: DashColumn[];
  onOpenTask: (id: string) => void;
}) {
  const data = useMemo(() => {
    const list = tasks.filter((t) => !t.parent_task_id);
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const done = list.filter((t) => t.status === "concluido");
    const overdue = list.filter((t) => t.status !== "concluido" && t.due_date && t.due_date < todayStr);
    const open = list.filter((t) => t.status !== "concluido");
    const byCol = columns.map((c) => ({ key: c.id, label: c.label, value: list.filter((t) => t.status === c.slug).length, color: c.color }));
    const people = new Map<string, number>();
    open.forEach((t) => {
      const n = t.assignee_name || (t.assigned_to ? "Responsável" : "Sem responsável");
      people.set(n, (people.get(n) || 0) + 1);
    });
    const byPerson = [...people.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ key: label, label, value, color: "hsl(var(--primary))" }));
    const prios: [string, string, string][] = [["urgente", "Urgente", "#ef4444"], ["alta", "Alta", "#f97316"], ["media", "Média", "#eab308"], ["baixa", "Baixa", "#94a3b8"]];
    const byPrio = prios.map(([k, label, color]) => ({ key: k, label, value: open.filter((t) => t.priority === k).length, color }));
    const limit = format(addDays(new Date(), 14), "yyyy-MM-dd");
    const upcoming = open
      .filter((t) => t.due_date && t.due_date >= todayStr && t.due_date <= limit)
      .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
      .slice(0, 8);
    return { total: list.length, done: done.length, open: open.length, overdue, byCol, byPerson, byPrio, upcoming };
  }, [tasks, columns]);

  const pct = data.total ? Math.round((data.done / data.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat icon={ListChecks} label="Total de tarefas" value={data.total} />
        <Stat icon={CheckCircle2} label={`Concluídas (${pct}%)`} value={data.done} tone="text-green-500" />
        <Stat icon={Clock} label="Em aberto" value={data.open} tone="text-blue-500" />
        <Stat icon={AlertTriangle} label="Atrasadas" value={data.overdue.length} tone="text-red-500" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Tarefas por coluna</CardTitle></CardHeader>
          <CardContent><Bars rows={data.byCol} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Em aberto por responsável</CardTitle></CardHeader>
          <CardContent><Bars rows={data.byPerson} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Em aberto por prioridade</CardTitle></CardHeader>
          <CardContent><Bars rows={data.byPrio} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Próximos prazos (14 dias)</CardTitle></CardHeader>
          <CardContent>
            {data.upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Nenhum prazo nos próximos dias.</p>
            ) : (
              <ul className="divide-y">
                {data.upcoming.map((t) => (
                  <li key={t.id}>
                    <button onClick={() => onOpenTask(t.id)} className="w-full flex items-center justify-between gap-3 py-2 text-left text-sm hover:text-primary">
                      <span className="truncate">{t.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{format(parseISO(t.due_date!), "d 'de' MMM", { locale: ptBR })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
