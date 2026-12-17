import { useEffect, useMemo, useState } from "react";
import { addDays, differenceInCalendarDays, format, isSameDay, parseISO, startOfWeek } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface TimelineTask {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
  start_date?: string | null;
  color?: string | null;
  parent_task_id?: string | null;
}
export interface TimelineColumn {
  id: string;
  slug: string;
  label: string;
  color: string;
}

const DAY_W = 36;
const LABEL_W = 260;
const SPAN_DAYS = 42; // 6 semanas visíveis

// Cronograma estilo Asana: uma linha por tarefa agrupada por coluna, com
// marcador no dia do prazo, linha de "hoje" e navegação por semanas.
export function ProjectTimeline({
  tasks,
  columns,
  onOpenTask,
}: {
  tasks: TimelineTask[];
  columns: TimelineColumn[];
  onOpenTask: (id: string) => void;
}) {
  const today = new Date();
  // task_id -> tarefas (ainda não concluídas) que precisam vir antes dela
  const [blockers, setBlockers] = useState<Record<string, { title: string; due: string | null }[]>>({});
  const taskKey = tasks.map((t) => t.id).join(",");
  useEffect(() => {
    const ids = tasks.map((t) => t.id);
    if (ids.length === 0) return setBlockers({});
    (async () => {
      const { data } = await (supabase.from as any)("task_dependencies")
        .select("task_id, tasks:depends_on_task_id(title, status, due_date)")
        .in("task_id", ids);
      const map: Record<string, { title: string; due: string | null }[]> = {};
      ((data || []) as any[]).forEach((r) => {
        if (!r.tasks || ["concluido", "aprovado"].includes(r.tasks.status)) return;
        (map[r.task_id] ||= []).push({ title: r.tasks.title, due: r.tasks.due_date });
      });
      setBlockers(map);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskKey]);
  const [start, setStart] = useState(() => addDays(startOfWeek(today, { weekStartsOn: 1 }), -7));
  const days = useMemo(() => Array.from({ length: SPAN_DAYS }, (_, i) => addDays(start, i)), [start]);
  const todayIdx = differenceInCalendarDays(today, start);

  const groups = useMemo(
    () =>
      columns
        .map((c) => ({
          col: c,
          tasks: tasks
            .filter((t) => t.status === c.slug && !t.parent_task_id)
            .sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999")),
        }))
        .filter((g) => g.tasks.length > 0),
    [tasks, columns],
  );

  const months = useMemo(() => {
    const out: { label: string; span: number }[] = [];
    days.forEach((d) => {
      const label = format(d, "MMMM yyyy", { locale: ptBR });
      const last = out[out.length - 1];
      if (last && last.label === label) last.span += 1;
      else out.push({ label, span: 1 });
    });
    return out;
  }, [days]);

  const width = SPAN_DAYS * DAY_W;

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button variant="outline" size="sm" className="h-8 px-3 text-xs" onClick={() => setStart(addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), -7))}>
          Hoje
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setStart((s) => addDays(s, -7))} aria-label="Semana anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setStart((s) => addDays(s, 7))} aria-label="Próxima semana">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="text-xs text-muted-foreground">A barra vai da data de início ao prazo; sem início, vira um marcador no prazo. Clique para abrir.</span>
      </div>

      <div className="overflow-auto max-h-[70vh]">
        <div style={{ width: LABEL_W + width }} className="relative">
          {/* Cabeçalho */}
          <div className="sticky top-0 z-20 flex bg-muted/60 backdrop-blur border-b">
            <div style={{ width: LABEL_W }} className="sticky left-0 z-30 shrink-0 bg-muted px-3 py-2 text-xs font-medium text-muted-foreground border-r">
              Tarefa
            </div>
            <div style={{ width }}>
              <div className="flex">
                {months.map((m, i) => (
                  <div key={i} style={{ width: m.span * DAY_W }} className="px-2 py-1 text-[11px] font-medium capitalize text-muted-foreground border-l truncate">
                    {m.label}
                  </div>
                ))}
              </div>
              <div className="flex">
                {days.map((d, i) => (
                  <div
                    key={i}
                    style={{ width: DAY_W }}
                    className={cn(
                      "py-1 text-center text-[10px] border-l text-muted-foreground",
                      [0, 6].includes(d.getDay()) && "bg-muted/80",
                      isSameDay(d, today) && "font-bold text-primary",
                    )}
                  >
                    {format(d, "d")}
                    <div className="text-[9px] uppercase opacity-70">{format(d, "EEEEE", { locale: ptBR })}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {groups.length === 0 && (
            <div className="py-16 text-center text-sm text-muted-foreground">Nenhuma tarefa no projeto.</div>
          )}

          {groups.map(({ col, tasks: list }) => (
            <div key={col.id}>
              <div className="flex border-b bg-muted/30">
                <div style={{ width: LABEL_W }} className="sticky left-0 z-10 shrink-0 bg-muted/60 px-3 py-1.5 text-xs font-semibold flex items-center gap-2 border-r">
                  <span className="h-2 w-2 rounded-full" style={{ background: col.color }} />
                  {col.label} <span className="text-muted-foreground font-normal">{list.length}</span>
                </div>
                <div style={{ width }} />
              </div>
              {list.map((t) => {
                const due = t.due_date ? parseISO(t.due_date) : null;
                const startD = t.start_date ? parseISO(t.start_date) : null;
                const begin = startD && due && startD <= due ? startD : due;
                const idx = begin ? differenceInCalendarDays(begin, start) : -1;
                const endIdx = due ? differenceInCalendarDays(due, start) : -1;
                const inRange = !!due && endIdx >= 0 && idx < SPAN_DAYS;
                const barStart = Math.max(idx, 0);
                const barEnd = Math.min(endIdx, SPAN_DAYS - 1);
                const overdue = !!due && t.status !== "concluido" && due < new Date(new Date().setHours(0, 0, 0, 0));
                return (
                  <div key={t.id} className="flex border-b hover:bg-accent/30 group">
                    <button
                      onClick={() => onOpenTask(t.id)}
                      style={{ width: LABEL_W }}
                      className="sticky left-0 z-10 shrink-0 bg-card group-hover:bg-accent/30 px-3 py-2 text-left text-sm truncate border-r"
                      title={t.title}
                    >
                      {blockers[t.id]?.length ? (
                        <Lock className="mr-1 inline h-3 w-3 text-red-500" aria-label="Bloqueada" />
                      ) : null}
                      <span className={cn(t.status === "concluido" && "line-through text-muted-foreground")}>{t.title}</span>
                    </button>
                    <div style={{ width }} className="relative h-9">
                      {days.map((d, i) =>
                        [0, 6].includes(d.getDay()) ? (
                          <div key={i} className="absolute top-0 bottom-0 bg-muted/40" style={{ left: i * DAY_W, width: DAY_W }} />
                        ) : null,
                      )}
                      {todayIdx >= 0 && todayIdx < SPAN_DAYS && (
                        <div className="absolute top-0 bottom-0 w-px bg-primary/60" style={{ left: todayIdx * DAY_W + DAY_W / 2 }} />
                      )}
                      {inRange && (
                        <button
                          onClick={() => onOpenTask(t.id)}
                          className="absolute top-1.5 h-6 rounded-md text-[10px] font-medium text-white px-1.5 truncate shadow-sm hover:brightness-110 text-left"
                          style={{
                            left: barStart * DAY_W + 2,
                            width: (barEnd - barStart + 1) * DAY_W - 4,
                            background: overdue ? "#ef4444" : t.status === "concluido" ? "#22c55e" : t.color || col.color,
                          }}
                          title={`${blockers[t.id]?.length ? "Bloqueada por: " + blockers[t.id].map((b) => b.title).join(", ") + " — " : ""}${t.title} — ${startD ? format(begin!, "d MMM", { locale: ptBR }) + " a " : ""}${format(due!, "d 'de' MMM", { locale: ptBR })}`}
                        >
                          {barEnd > barStart ? t.title : format(due!, "d")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

          {todayIdx >= 0 && todayIdx < SPAN_DAYS && (
            <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-primary/30" style={{ left: LABEL_W + todayIdx * DAY_W + DAY_W / 2 }} />
          )}
        </div>
      </div>
    </div>
  );
}
