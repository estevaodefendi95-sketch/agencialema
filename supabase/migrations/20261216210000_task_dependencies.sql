-- Dependências entre tarefas: task_id só pode ser concluída depois de depends_on_task_id.
CREATE TABLE IF NOT EXISTS public.task_dependencies (
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  depends_on_task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, depends_on_task_id),
  CHECK (task_id <> depends_on_task_id)
);
CREATE INDEX IF NOT EXISTS task_dependencies_depends_idx ON public.task_dependencies (depends_on_task_id);
ALTER TABLE public.task_dependencies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view task dependencies" ON public.task_dependencies FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id));
CREATE POLICY "Editors manage task dependencies" ON public.task_dependencies FOR ALL TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id))
  WITH CHECK ((public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id) AND EXISTS (SELECT 1 FROM public.tasks t2 WHERE t2.id = depends_on_task_id));
