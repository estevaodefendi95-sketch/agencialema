import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ClipboardPaste, ListPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AssigneeMultiSelect } from "@/components/AssigneeMultiSelect";
import { AssigneeAvatar } from "@/components/AssigneeAvatar";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { matchPerson, parsePlanTable } from "@/lib/annualPlanImport";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

type Profile = { id: string; full_name: string | null; nickname: string | null; avatar_url: string | null; email: string | null };
type Item = {
  id: string;
  month: number;
  category: string | null;
  title: string;
  description: string | null;
  position: number;
  assignees: string[];
  taskId: string | null;
};

const nameOf = (p?: Profile) => p?.nickname?.trim() || p?.full_name || p?.email || "";

// Planejamento anual do cliente: mês a mês, cada ação com categoria, descrição
// e um ou mais responsáveis — visão rápida antes de detalhar em tarefas.
export function AnnualPlan({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { toast } = useToast();
  const [year, setYear] = useState(new Date().getFullYear());
  const [items, setItems] = useState<Item[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [openMonths, setOpenMonths] = useState<Record<number, boolean>>({ [new Date().getMonth() + 1]: true });
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<{ id?: string; month: number } | null>(null);
  const [fCategory, setFCategory] = useState("");
  const [fTitle, setFTitle] = useState("");
  const [fDescription, setFDescription] = useState("");
  const [fAssignees, setFAssignees] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const preview = useMemo(() => {
    const { rows, skipped } = parsePlanTable(importText);
    const withPeople = rows.map((r) => {
      const ids: string[] = [];
      const unknown: string[] = [];
      r.people.forEach((n) => {
        const id = matchPerson(n, profiles);
        if (id) {
          if (!ids.includes(id)) ids.push(id);
        } else unknown.push(n);
      });
      return { ...r, ids, unknown };
    });
    return { rows: withPeople, skipped };
  }, [importText, profiles]);

  const runImport = async () => {
    if (preview.rows.length === 0) return;
    setImporting(true);
    const counters: Record<number, number> = {};
    items.forEach((i) => (counters[i.month] = Math.max(counters[i.month] || 0, i.position + 1)));
    const payload = preview.rows.map((r) => {
      const position = counters[r.month] || 0;
      counters[r.month] = position + 1;
      return { company_id: companyId, year, month: r.month, category: r.category || null, title: r.title, description: r.description || null, position };
    });
    const { data, error } = await (supabase.from as any)("annual_plan_items").insert(payload).select("id");
    let err = error;
    if (!err && data) {
      const links: { item_id: string; user_id: string }[] = [];
      (data as { id: string }[]).forEach((d, idx) => preview.rows[idx].ids.forEach((u) => links.push({ item_id: d.id, user_id: u })));
      if (links.length) ({ error: err } = await (supabase.from as any)("annual_plan_assignees").insert(links));
    }
    setImporting(false);
    if (err) {
      toast({ title: "Não foi possível importar a tabela", variant: "destructive" });
      return;
    }
    toast({ title: `${payload.length} ações importadas em ${year}` });
    setImportOpen(false);
    setImportText("");
    load();
  };

  async function generateTasks(month: number) {
    const pending = items.filter((i) => i.month === month && !i.taskId);
    if (pending.length === 0) {
      toast({ title: "Todas as ações deste mês já viraram tarefas" });
      return;
    }
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    const { data: proj } = await supabase
      .from("projects")
      .select("id")
      .eq("company_id", companyId)
      .eq("is_default", true)
      .maybeSingle();
    if (!uid || !proj) {
      toast({ title: "Este cliente não tem projeto Geral para receber as tarefas", variant: "destructive" });
      return;
    }
    const due = format(new Date(year, month, 0), "yyyy-MM-dd");
    let created = 0;
    for (const it of pending) {
      const { data: t, error } = await supabase
        .from("tasks")
        .insert({
          project_id: proj.id,
          title: it.category ? `${it.category}: ${it.title}` : it.title,
          description: it.description,
          priority: "media",
          status: "a_fazer",
          due_date: due,
          assigned_to: it.assignees[0] ?? null,
          created_by: uid,
          position: 0,
        } as any)
        .select("id")
        .single();
      if (error || !t) continue;
      if (it.assignees.length > 0) {
        await (supabase.from as any)("task_assignees").insert(
          it.assignees.map((u) => ({ task_id: t.id, user_id: u, added_by: uid })),
        );
      }
      await (supabase.from as any)("annual_plan_items").update({ task_id: t.id }).eq("id", it.id);
      created += 1;
    }
    toast({ title: `${created} ${created === 1 ? "tarefa criada" : "tarefas criadas"} em ${MONTHS[month - 1]}`, description: "Prazo no último dia do mês, no projeto Geral." });
    load();
  }

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await (supabase.from as any)("annual_plan_items")
      .select("id, month, category, title, description, position, task_id, annual_plan_assignees(user_id)")
      .eq("company_id", companyId)
      .eq("year", year)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });
    setItems(
      ((data || []) as any[]).map((r) => ({
        id: r.id,
        month: r.month,
        category: r.category,
        title: r.title,
        description: r.description,
        position: r.position,
        taskId: r.task_id ?? null,
        assignees: (r.annual_plan_assignees || []).map((a: any) => a.user_id),
      })),
    );
    setLoading(false);
  }, [companyId, year]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    supabase
      .from("profiles")
      .select("id, full_name, nickname, avatar_url, email")
      .eq("status", "aprovado")
      .order("full_name")
      .then(({ data }) => setProfiles((data || []) as Profile[]));
  }, []);

  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const categories = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean) as string[])], [items]);

  const openForm = (month: number, item?: Item) => {
    setEditing({ id: item?.id, month });
    setFCategory(item?.category || "");
    setFTitle(item?.title || "");
    setFDescription(item?.description || "");
    setFAssignees(item?.assignees || []);
  };

  const save = async () => {
    if (!editing) return;
    if (!fTitle.trim()) {
      toast({ title: "Informe o que precisa ser feito", variant: "destructive" });
      return;
    }
    setSaving(true);
    const payload = { category: fCategory.trim() || null, title: fTitle.trim(), description: fDescription.trim() || null };
    let itemId = editing.id;
    let err: any = null;
    if (itemId) {
      ({ error: err } = await (supabase.from as any)("annual_plan_items").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", itemId));
    } else {
      const position = items.filter((i) => i.month === editing.month).length;
      const { data, error } = await (supabase.from as any)("annual_plan_items")
        .insert({ ...payload, company_id: companyId, year, month: editing.month, position })
        .select("id")
        .single();
      err = error;
      itemId = data?.id;
    }
    if (!err && itemId) {
      await (supabase.from as any)("annual_plan_assignees").delete().eq("item_id", itemId);
      if (fAssignees.length) {
        const { error: e2 } = await (supabase.from as any)("annual_plan_assignees").insert(fAssignees.map((u) => ({ item_id: itemId, user_id: u })));
        err = e2;
      }
    }
    setSaving(false);
    if (err) {
      toast({ title: "Não foi possível salvar a ação", variant: "destructive" });
      return;
    }
    setEditing(null);
    setOpenMonths((m) => ({ ...m, [editing.month]: true }));
    load();
  };

  const remove = async (id: string) => {
    if (!window.confirm("Excluir esta ação do planejamento?")) return;
    const { error } = await (supabase.from as any)("annual_plan_items").delete().eq("id", id);
    if (error) {
      toast({ title: "Não foi possível excluir", variant: "destructive" });
      return;
    }
    load();
  };

  const currentMonth = new Date().getMonth() + 1;
  const isCurrentYear = year === new Date().getFullYear();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setYear((y) => y - 1)} aria-label="Ano anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="w-14 text-center text-lg font-semibold tabular-nums">{year}</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setYear((y) => y + 1)} aria-label="Próximo ano">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">{items.length} {items.length === 1 ? "ação" : "ações"} no ano</span>
          {canEdit && (
            <Button variant="outline" size="sm" className="gap-1" onClick={() => setImportOpen(true)}>
              <ClipboardPaste className="h-4 w-4" /> Importar tabela
            </Button>
          )}
        </div>
      </div>

      {MONTHS.map((label, idx) => {
        const month = idx + 1;
        const list = items.filter((i) => i.month === month);
        const open = !!openMonths[month];
        return (
          <Collapsible key={month} open={open} onOpenChange={(o) => setOpenMonths((m) => ({ ...m, [month]: o }))}>
            <div className={cn("rounded-lg border bg-card", isCurrentYear && month === currentMonth && "border-primary/50")}>
              <CollapsibleTrigger asChild>
                <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left">
                  <span className="flex items-center gap-2 font-medium">
                    <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} />
                    {label}
                    {isCurrentYear && month === currentMonth && <Badge variant="secondary">mês atual</Badge>}
                  </span>
                  <span className="text-xs text-muted-foreground">{list.length ? `${list.length} ${list.length === 1 ? "ação" : "ações"}` : "sem ações"}</span>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="border-t">
                  {loading && <p className="px-4 py-3 text-sm text-muted-foreground">Carregando…</p>}
                  {!loading && list.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">Nenhuma ação planejada neste mês.</p>}
                  {list.map((it) => (
                    <div key={it.id} className="flex items-start gap-3 border-b px-4 py-3 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {it.category && <Badge variant="outline">{it.category}</Badge>}
                          <span className="font-medium">{it.title}</span>
                          {it.taskId && <Badge variant="secondary" className="text-[10px]">Tarefa criada</Badge>}
                        </div>
                        {it.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{it.description}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="flex -space-x-2">
                          {it.assignees.length === 0 && <span className="text-xs text-muted-foreground">Sem responsável</span>}
                          {it.assignees.map((uid) => {
                            const p = profileById.get(uid);
                            return <AssigneeAvatar key={uid} url={p?.avatar_url} name={nameOf(p) || "?"} className="h-7 w-7 ring-2 ring-card" />;
                          })}
                        </div>
                        {canEdit && (
                          <>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openForm(month, it)} aria-label="Editar ação">
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => remove(it.id)} aria-label="Excluir ação">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {canEdit && (
                    <div className="px-4 py-2">
                      <Button variant="ghost" size="sm" className="gap-1" onClick={() => openForm(month)}>
                        <Plus className="h-4 w-4" /> Adicionar ação
                      </Button>
                      {list.some((i) => !i.taskId) && (
                        <Button variant="ghost" size="sm" className="gap-1" onClick={() => generateTasks(month)}>
                          <ListPlus className="h-4 w-4" /> Gerar tarefas
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        );
      })}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.id ? "Editar ação" : "Nova ação"} · {editing ? MONTHS[editing.month - 1] : ""} {year}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-medium">Categoria</label>
              <Input list="annual-plan-categories" value={fCategory} onChange={(e) => setFCategory(e.target.value)} placeholder="Ex.: Conteúdo, Tráfego, Eventos" />
              <datalist id="annual-plan-categories">
                {categories.map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">O que precisa ser feito</label>
              <Input value={fTitle} onChange={(e) => setFTitle(e.target.value)} placeholder="Ex.: Campanha do Dia das Mães" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Detalhes</label>
              <Textarea value={fDescription} onChange={(e) => setFDescription(e.target.value)} rows={4} placeholder="Entregas, referências, combinados" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Responsáveis</label>
              <AssigneeMultiSelect profiles={profiles} selected={fAssignees} onChange={setFAssignees} hidePrimaryNote />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Importar planejamento de {year}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Cole a tabela do Docs ou da planilha com as colunas Mês, Categoria, Ação, Detalhes e Responsáveis (vários responsáveis separados por vírgula). Mês em branco usa o da linha de cima.
          </p>
          <Textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={6} placeholder="Cole aqui" />
          {preview.rows.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-md border text-sm">
              {preview.rows.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 border-b px-3 py-2 last:border-b-0">
                  <Badge variant="secondary">{MONTHS[r.month - 1]}</Badge>
                  {r.category && <Badge variant="outline">{r.category}</Badge>}
                  <span className="font-medium">{r.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {r.ids.map((u) => nameOf(profileById.get(u))).join(", ")}
                  </span>
                  {r.unknown.length > 0 && (
                    <span className="w-full text-xs text-destructive">Não encontrei: {r.unknown.join(", ")} (a ação entra sem esse responsável)</span>
                  )}
                </div>
              ))}
            </div>
          )}
          {importText.trim() && preview.rows.length === 0 && (
            <p className="text-sm text-destructive">Não encontrei linhas válidas. Confira se a coluna Ação está preenchida e se há um mês.</p>
          )}
          {preview.skipped > 0 && <p className="text-xs text-muted-foreground">{preview.skipped} linhas ignoradas (sem ação ou sem mês).</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setImportOpen(false)}>Cancelar</Button>
            <Button onClick={runImport} disabled={importing || preview.rows.length === 0}>
              Importar {preview.rows.length || ""} {preview.rows.length === 1 ? "ação" : "ações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
