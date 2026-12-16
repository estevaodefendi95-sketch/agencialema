import { useCallback, useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import { ArrowDown, ArrowUp, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Profile = { id: string; full_name: string | null; nickname: string | null };
type Step = { key: string; title: string; description: string; assignee: string; days: number };
type Template = { id: string; name: string; description: string | null; steps: Step[] };
type Project = { id: string; name: string; is_default: boolean | null };

const NONE = "none";
const nameOf = (p: Profile) => p.nickname?.trim() || p.full_name || "Sem nome";
const newKey = () => Math.random().toString(36).slice(2);

// Fluxos de trabalho: modelos de sequência de tarefas que a agência personaliza
// e dispara de uma vez ao iniciar um planejamento. Cada tarefa nasce com
// responsável, prazo acumulado e dependência da anterior (cadeia).
export function WorkflowFlows({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [eName, setEName] = useState("");
  const [eDesc, setEDesc] = useState("");
  const [eSteps, setESteps] = useState<Step[]>([]);
  const [saving, setSaving] = useState(false);

  const [starting, setStarting] = useState<Template | null>(null);
  const [sProject, setSProject] = useState("");
  const [sDate, setSDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [sSteps, setSSteps] = useState<Step[]>([]);
  const [launching, setLaunching] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: tpls }, { data: profs }, { data: projs }] = await Promise.all([
      (supabase.from as any)("workflow_templates")
        .select("id, name, description, workflow_template_steps(id, position, title, description, default_assignee, duration_days)")
        .order("created_at", { ascending: true }),
      supabase.from("profiles").select("id, full_name, nickname").eq("status", "aprovado"),
      supabase.from("projects").select("id, name, is_default").eq("company_id", companyId).eq("archived", false),
    ]);
    setTemplates(
      ((tpls || []) as any[]).map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        steps: ((t.workflow_template_steps || []) as any[])
          .sort((a, b) => a.position - b.position)
          .map((s) => ({
            key: s.id,
            title: s.title,
            description: s.description || "",
            assignee: s.default_assignee || NONE,
            days: s.duration_days,
          })),
      })),
    );
    setProfiles((profs || []) as Profile[]);
    setProjects((projs || []) as Project[]);
    setLoading(false);
  }, [companyId]);

  useEffect(() => {
    load();
  }, [load]);

  function openEdit(t?: Template) {
    setEditing({ id: t?.id });
    setEName(t?.name || "");
    setEDesc(t?.description || "");
    setESteps(t ? t.steps.map((s) => ({ ...s })) : [{ key: newKey(), title: "", description: "", assignee: NONE, days: 2 }]);
  }

  function moveStep(i: number, dir: -1 | 1) {
    setESteps((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function saveTemplate() {
    const steps = eSteps.filter((s) => s.title.trim());
    if (!eName.trim() || steps.length === 0 || !user) {
      toast({ title: "Informe o nome e ao menos uma etapa", variant: "destructive" });
      return;
    }
    setSaving(true);
    let id = editing?.id;
    if (id) {
      await (supabase.from as any)("workflow_templates").update({ name: eName.trim(), description: eDesc.trim() || null }).eq("id", id);
      await (supabase.from as any)("workflow_template_steps").delete().eq("template_id", id);
    } else {
      const { data, error } = await (supabase.from as any)("workflow_templates")
        .insert({ name: eName.trim(), description: eDesc.trim() || null, created_by: user.id })
        .select("id")
        .single();
      if (error || !data) {
        setSaving(false);
        toast({ title: "Não foi possível salvar o fluxo", variant: "destructive" });
        return;
      }
      id = data.id;
    }
    const { error: stepsErr } = await (supabase.from as any)("workflow_template_steps").insert(
      steps.map((s, i) => ({
        template_id: id,
        position: i,
        title: s.title.trim(),
        description: s.description.trim() || null,
        default_assignee: s.assignee === NONE ? null : s.assignee,
        duration_days: Math.max(0, Number(s.days) || 0),
      })),
    );
    setSaving(false);
    if (stepsErr) {
      toast({ title: "Erro ao salvar etapas", variant: "destructive" });
      return;
    }
    toast({ title: "Fluxo salvo" });
    setEditing(null);
    load();
  }

  async function removeTemplate(t: Template) {
    if (!window.confirm(`Excluir o fluxo "${t.name}"? As tarefas já criadas não são afetadas.`)) return;
    await (supabase.from as any)("workflow_templates").delete().eq("id", t.id);
    load();
  }

  function openStart(t: Template) {
    setStarting(t);
    setSSteps(t.steps.map((s) => ({ ...s })));
    setSDate(format(new Date(), "yyyy-MM-dd"));
    const def = projects.find((p) => p.is_default) || projects[0];
    setSProject(def?.id || "");
  }

  function dueFor(index: number): string {
    const total = sSteps.slice(0, index + 1).reduce((sum, s) => sum + (Number(s.days) || 0), 0);
    return format(addDays(new Date(sDate + "T00:00:00"), total), "yyyy-MM-dd");
  }

  async function launch() {
    if (!starting || !user || !sProject) {
      toast({ title: "Escolha o projeto que recebe as tarefas", variant: "destructive" });
      return;
    }
    setLaunching(true);
    let previousId: string | null = null;
    let created = 0;
    for (let i = 0; i < sSteps.length; i++) {
      const s = sSteps[i];
      const { data: t, error } = await supabase
        .from("tasks")
        .insert({
          project_id: sProject,
          title: s.title,
          description: s.description || null,
          priority: "media",
          status: "a_fazer",
          due_date: dueFor(i),
          assigned_to: s.assignee === NONE ? null : s.assignee,
          created_by: user.id,
          position: 0,
        } as any)
        .select("id")
        .single();
      if (error || !t) break;
      created += 1;
      if (s.assignee !== NONE) {
        await (supabase.from as any)("task_assignees").insert({ task_id: t.id, user_id: s.assignee, added_by: user.id });
      }
      if (previousId) {
        await (supabase.from as any)("task_dependencies").insert({ task_id: t.id, depends_on_task_id: previousId, created_by: user.id });
      }
      previousId = t.id;
    }
    setLaunching(false);
    setStarting(null);
    toast({
      title: `${created} ${created === 1 ? "tarefa criada" : "tarefas criadas"} em cadeia`,
      description: "Cada etapa fica bloqueada até a anterior ser concluída.",
    });
  }

  const assigneeSelect = (value: string, onChange: (v: string) => void) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 w-full sm:w-[170px]">
        <SelectValue placeholder="Responsável" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Sem responsável</SelectItem>
        {profiles.map((p) => (
          <SelectItem key={p.id} value={p.id}>{nameOf(p)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Sequências prontas de tarefas, com responsáveis e prazos em cadeia. Escolha um fluxo ao começar um planejamento.
        </p>
        {canEdit && (
          <Button size="sm" className="gap-1 shrink-0" onClick={() => openEdit()}>
            <Plus className="h-4 w-4" /> Novo fluxo
          </Button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : templates.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Nenhum fluxo criado ainda. Crie o primeiro, por exemplo "Post do feed" ou "Campanha mensal".</p>
      ) : (
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-lg border bg-card p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t.name}</p>
                  {t.description && <p className="text-sm text-muted-foreground">{t.description}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {t.steps.map((s, i) => (
                      <span key={s.key} className="flex items-center gap-1.5">
                        <Badge variant="outline" className="font-normal">{s.title}</Badge>
                        {i < t.steps.length - 1 && <span className="text-muted-foreground">→</span>}
                      </span>
                    ))}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button size="sm" className="gap-1" onClick={() => openStart(t)}>
                      <Play className="h-3.5 w-3.5" /> Iniciar
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(t)} aria-label="Editar fluxo">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeTemplate(t)} aria-label="Excluir fluxo">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Editar fluxo" : "Novo fluxo"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={eName} onChange={(e) => setEName(e.target.value)} placeholder="Nome do fluxo (ex.: Post do feed)" />
            <Textarea value={eDesc} onChange={(e) => setEDesc(e.target.value)} rows={2} placeholder="Quando usar este fluxo" />
            <div className="space-y-2">
              {eSteps.map((s, i) => (
                <div key={s.key} className="rounded-lg border p-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground w-5">{i + 1}.</span>
                    <Input
                      value={s.title}
                      onChange={(e) => setESteps((prev) => prev.map((x) => (x.key === s.key ? { ...x, title: e.target.value } : x)))}
                      placeholder="Etapa (ex.: Briefing)"
                      className="h-9"
                    />
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => moveStep(i, -1)} aria-label="Subir etapa">
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => moveStep(i, 1)} aria-label="Descer etapa">
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-destructive" onClick={() => setESteps((prev) => prev.filter((x) => x.key !== s.key))} aria-label="Remover etapa">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 pl-7">
                    {assigneeSelect(s.assignee, (v) => setESteps((prev) => prev.map((x) => (x.key === s.key ? { ...x, assignee: v } : x))))}
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={0}
                        value={s.days}
                        onChange={(e) => setESteps((prev) => prev.map((x) => (x.key === s.key ? { ...x, days: Number(e.target.value) } : x)))}
                        className="h-9 w-20"
                      />
                      <span className="text-xs text-muted-foreground">dias nesta etapa</span>
                    </div>
                  </div>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={() => setESteps((prev) => [...prev, { key: newKey(), title: "", description: "", assignee: NONE, days: 2 }])}
              >
                <Plus className="h-4 w-4" /> Adicionar etapa
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={saveTemplate} disabled={saving}>{saving ? "Salvando…" : "Salvar fluxo"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!starting} onOpenChange={(o) => !o && setStarting(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Iniciar "{starting?.name}"</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <Select value={sProject} onValueChange={setSProject}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Projeto que recebe as tarefas" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input type="date" value={sDate} onChange={(e) => setSDate(e.target.value)} className="h-9 sm:w-[170px]" />
            </div>
            <div className="rounded-lg border divide-y">
              {sSteps.map((s, i) => (
                <div key={s.key} className="flex flex-col sm:flex-row sm:items-center gap-2 p-2">
                  <span className="flex-1 min-w-0 text-sm">
                    <span className="text-muted-foreground mr-1">{i + 1}.</span>
                    {s.title}
                  </span>
                  {assigneeSelect(s.assignee, (v) => setSSteps((prev) => prev.map((x) => (x.key === s.key ? { ...x, assignee: v } : x))))}
                  <span className="text-xs text-muted-foreground w-16 sm:text-right">
                    {format(new Date(dueFor(i) + "T00:00:00"), "dd/MM")}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              As tarefas são criadas de uma vez; cada uma fica bloqueada até a anterior ser concluída. Você pode trocar os responsáveis só desta vez.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStarting(null)}>Cancelar</Button>
            <Button onClick={launch} disabled={launching} className="gap-1">
              <Play className="h-4 w-4" /> {launching ? "Criando…" : "Disparar fluxo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default WorkflowFlows;
