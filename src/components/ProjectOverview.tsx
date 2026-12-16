import { useEffect, useState } from "react";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface Member {
  id: string;
  user_id: string | null;
  role: string;
  invited_email?: string | null;
  profiles?: { full_name: string | null; nickname?: string | null; avatar_url: string | null; color?: string | null } | null;
}

// Visão geral do projeto (estilo Asana): descrição editável, prazo, progresso,
// membros e atividade recente.
export function ProjectOverview({
  projectId,
  canEdit,
  members,
  totalTasks,
  doneTasks,
}: {
  projectId: string;
  canEdit: boolean;
  members: Member[];
  totalTasks: number;
  doneTasks: number;
}) {
  const { toast } = useToast();
  const [description, setDescription] = useState("");
  const [saved, setSaved] = useState("");
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [activity, setActivity] = useState<{ id: string; action: string; created_at: string; who: string }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("projects").select("description, due_date").eq("id", projectId).maybeSingle();
      setDescription(data?.description || "");
      setSaved(data?.description || "");
      setDueDate(data?.due_date || null);
      const { data: h } = await supabase
        .from("project_history")
        .select("id, action, created_at, profiles:user_id(full_name, nickname)")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(8);
      setActivity(
        ((h || []) as any[]).map((x) => ({
          id: x.id,
          action: x.action,
          created_at: x.created_at,
          who: x.profiles?.nickname?.trim() || x.profiles?.full_name || "Alguém",
        })),
      );
    })();
  }, [projectId]);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from("projects").update({ description: description.trim() || null }).eq("id", projectId);
    setSaving(false);
    if (error) {
      toast({ title: "Não foi possível salvar a descrição", variant: "destructive" });
      return;
    }
    setSaved(description);
    toast({ title: "Descrição salva" });
  };

  const pct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const people = members.filter((m) => m.profiles?.full_name || m.invited_email);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Descrição do projeto</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {canEdit ? (
              <>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Objetivo, escopo e combinados do projeto"
                  rows={6}
                />
                {description !== saved && (
                  <Button size="sm" onClick={save} disabled={saving}>Salvar descrição</Button>
                )}
              </>
            ) : (
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{description || "Sem descrição."}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Atividade recente</CardTitle></CardHeader>
          <CardContent>
            {activity.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem atividade registrada.</p>
            ) : (
              <ul className="divide-y text-sm">
                {activity.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="truncate"><b className="font-medium">{a.who}</b> · {a.action}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDistanceToNow(parseISO(a.created_at), { addSuffix: true, locale: ptBR })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Progresso</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Progress value={pct} />
            <div className="text-sm text-muted-foreground">{doneTasks} de {totalTasks} tarefas concluídas ({pct}%)</div>
            {dueDate && (
              <div className="text-sm">Prazo do projeto: <b className="font-medium">{format(parseISO(dueDate), "d 'de' MMM 'de' yyyy", { locale: ptBR })}</b></div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Membros ({people.length})</CardTitle></CardHeader>
          <CardContent>
            {people.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum membro.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {people.map((m) => {
                  const name = m.profiles?.nickname?.trim() || m.profiles?.full_name || m.invited_email || "";
                  return (
                    <li key={m.id} className="flex items-center gap-2">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium text-white"
                        style={{ background: m.profiles?.color || "#64748b" }}
                      >
                        {name.charAt(0).toUpperCase()}
                      </span>
                      <span className="truncate">{name}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{m.role}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
