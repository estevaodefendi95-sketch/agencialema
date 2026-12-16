import { useCallback, useEffect, useState } from "react";
import { Link2, Lock, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

type Dep = { id: string; title: string; status: string };

const DONE = ["concluido", "aprovado"];

// "Depende de": tarefas que precisam terminar antes desta (estilo Asana).
export function TaskDependencies({ taskId, projectId, canEdit }: { taskId: string; projectId: string | null; canEdit: boolean }) {
  const { user } = useAuth();
  const [deps, setDeps] = useState<Dep[]>([]);
  const [options, setOptions] = useState<Dep[]>([]);

  const load = useCallback(async () => {
    const { data } = await (supabase.from as any)("task_dependencies")
      .select("depends_on_task_id, tasks:depends_on_task_id(id, title, status)")
      .eq("task_id", taskId);
    setDeps(((data || []) as any[]).filter((r) => r.tasks).map((r) => r.tasks as Dep));
    if (projectId) {
      const { data: ts } = await supabase.from("tasks").select("id, title, status").eq("project_id", projectId).is("parent_task_id", null).order("title");
      setOptions(((ts || []) as Dep[]).filter((t) => t.id !== taskId));
    }
  }, [taskId, projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (id: string) => {
    await (supabase.from as any)("task_dependencies").insert({ task_id: taskId, depends_on_task_id: id, created_by: user?.id });
    load();
  };
  const remove = async (id: string) => {
    await (supabase.from as any)("task_dependencies").delete().eq("task_id", taskId).eq("depends_on_task_id", id);
    load();
  };

  const blocking = deps.filter((d) => !DONE.includes(d.status));
  const available = options.filter((o) => !deps.some((d) => d.id === o.id));
  if (!canEdit && deps.length === 0) return null;

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <Link2 className="h-4 w-4" />
        <Label className="font-semibold">Depende de</Label>
        {blocking.length > 0 && (
          <Badge variant="destructive" className="gap-1">
            <Lock className="h-3 w-3" /> Bloqueada por {blocking.length}
          </Badge>
        )}
      </div>
      {deps.length > 0 && (
        <ul className="mb-2 space-y-1">
          {deps.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-sm">
              <span className={DONE.includes(d.status) ? "text-muted-foreground line-through" : ""}>{d.title}</span>
              {canEdit && (
                <button type="button" onClick={() => remove(d.id)} className="text-muted-foreground hover:text-destructive" aria-label="Remover dependência">
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && available.length > 0 && (
        <Select value="" onValueChange={add}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Adicionar tarefa que vem antes…" /></SelectTrigger>
          <SelectContent>
            {available.map((o) => (
              <SelectItem key={o.id} value={o.id}>{o.title}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
