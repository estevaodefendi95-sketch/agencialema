import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

export type ManagedColumn = { id: string; slug: string; label: string; color: string; position: number };

const PALETTE = ["#94a3b8", "#3B82F6", "#22c55e", "#16a34a", "#eab308", "#f97316", "#ef4444", "#ec4899", "#a855f7", "#14b8a6"];

export default function ManageColumnsDialog({
  open,
  onOpenChange,
  projectId,
  columns,
  taskCounts,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  columns: ManagedColumn[];
  taskCounts: Record<string, number>;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<ManagedColumn | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setLabels(Object.fromEntries(columns.map((c) => [c.id, c.label])));
  }, [open, columns]);

  const fail = (e: any) => toast({ title: "Não foi possível salvar", description: e?.message, variant: "destructive" });

  async function saveLabel(c: ManagedColumn) {
    const v = (labels[c.id] ?? "").trim();
    if (!v) { setLabels((l) => ({ ...l, [c.id]: c.label })); return; }
    if (v === c.label) return;
    const { error } = await (supabase.from as any)("project_columns").update({ label: v }).eq("id", c.id);
    if (error) return fail(error);
    onChanged();
  }

  async function saveColor(c: ManagedColumn, color: string) {
    const { error } = await (supabase.from as any)("project_columns").update({ color }).eq("id", c.id);
    if (error) return fail(error);
    onChanged();
  }

  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= columns.length) return;
    const list = [...columns];
    [list[index], list[j]] = [list[j], list[index]];
    setBusy(true);
    const results = await Promise.all(list.map((c, idx) => (supabase.from as any)("project_columns").update({ position: idx }).eq("id", c.id)));
    setBusy(false);
    const err = results.find((r: any) => r.error);
    if (err) return fail(err.error);
    onChanged();
  }

  async function add() {
    const maxPos = columns.reduce((m, c) => Math.max(m, c.position), -1);
    const { error } = await (supabase.from as any)("project_columns").insert({
      project_id: projectId,
      slug: `coluna_${Date.now()}`,
      label: "Nova coluna",
      color: "#3B82F6",
      position: maxPos + 1,
    });
    if (error) return fail(error);
    onChanged();
  }

  async function remove(c: ManagedColumn) {
    const other = columns.find((x) => x.id !== c.id);
    if (!other) return;
    setBusy(true);
    const { error: e1 } = await (supabase.from("tasks").update as any)({ status: other.slug }).eq("project_id", projectId).eq("status", c.slug);
    if (e1) { setBusy(false); return fail(e1); }
    const { error: e2 } = await (supabase.from as any)("project_columns").delete().eq("id", c.id);
    setBusy(false);
    setToDelete(null);
    if (e2) return fail(e2);
    onChanged();
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Colunas do projeto</DialogTitle>
            <DialogDescription>Renomeie, mude a cor, a ordem ou adicione colunas. As mudanças são salvas na hora.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
            {columns.map((c, i) => (
              <div key={c.id} className="rounded-lg border p-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="h-4 w-4 shrink-0 rounded-full border" style={{ backgroundColor: c.color }} />
                  <Input
                    value={labels[c.id] ?? c.label}
                    onChange={(e) => setLabels((l) => ({ ...l, [c.id]: e.target.value }))}
                    onBlur={() => saveLabel(c)}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    className="h-8"
                  />
                  <span className="text-xs text-muted-foreground w-12 text-right shrink-0">{taskCounts[c.slug] || 0} {(taskCounts[c.slug] || 0) === 1 ? "tarefa" : "tarefas"}</span>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Mover para a esquerda"><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busy || i === columns.length - 1} onClick={() => move(i, 1)} aria-label="Mover para a direita"><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" disabled={columns.length <= 1} onClick={() => setToDelete(c)} aria-label="Excluir coluna"><Trash2 className="h-4 w-4" /></Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {PALETTE.map((p) => (
                    <button key={p} type="button" onClick={() => saveColor(c, p)} className={`h-5 w-5 rounded-full border-2 ${c.color.toLowerCase() === p.toLowerCase() ? "border-foreground" : "border-transparent"}`} style={{ backgroundColor: p }} aria-label={`Cor ${p}`} />
                  ))}
                  <label className="h-5 w-5 rounded-full border-2 border-dashed border-muted-foreground flex items-center justify-center cursor-pointer" title="Cor personalizada">
                    <Pencil className="h-2.5 w-2.5 text-muted-foreground" />
                    <input type="color" className="sr-only" value={c.color} onChange={(e) => saveColor(c, e.target.value)} />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <Button variant="outline" className="gap-1.5" onClick={add}><Plus className="h-4 w-4" /> Adicionar coluna</Button>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a coluna "{toDelete?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {(toDelete && taskCounts[toDelete.slug]) ? `As ${taskCounts[toDelete.slug]} tarefas desta coluna serão movidas para a primeira coluna restante.` : "A coluna está vazia."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
