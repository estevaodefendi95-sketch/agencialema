-- Fluxos de trabalho: modelos de sequência de tarefas (com responsável padrão,
-- duração em dias e encadeamento) que a agência dispara ao iniciar um planejamento.
CREATE TABLE IF NOT EXISTS public.workflow_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.workflow_template_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.workflow_templates(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  title text NOT NULL,
  description text,
  default_assignee uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  duration_days integer NOT NULL DEFAULT 2 CHECK (duration_days >= 0),
  priority text NOT NULL DEFAULT 'media'
);
CREATE INDEX IF NOT EXISTS workflow_template_steps_tpl_idx ON public.workflow_template_steps (template_id, position);

ALTER TABLE public.workflow_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_template_steps ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Editors manage workflow templates" ON public.workflow_templates FOR ALL TO authenticated
  USING (public.is_approved(auth.uid()) AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')))
  WITH CHECK (public.is_approved(auth.uid()) AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')));
CREATE POLICY "Editors manage workflow template steps" ON public.workflow_template_steps FOR ALL TO authenticated
  USING (public.is_approved(auth.uid()) AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')))
  WITH CHECK (public.is_approved(auth.uid()) AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')));
