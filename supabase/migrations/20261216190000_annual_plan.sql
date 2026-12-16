-- Planejamento anual por cliente (empresa): ações mês a mês, com categoria e
-- um ou mais responsáveis.
CREATE TABLE IF NOT EXISTS public.annual_plan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year integer NOT NULL,
  month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  category text,
  title text NOT NULL,
  description text,
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS annual_plan_items_company_year_idx ON public.annual_plan_items (company_id, year, month, position);

CREATE TABLE IF NOT EXISTS public.annual_plan_assignees (
  item_id uuid NOT NULL REFERENCES public.annual_plan_items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, user_id)
);

ALTER TABLE public.annual_plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annual_plan_assignees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage annual plan" ON public.annual_plan_items FOR ALL
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Editors manage annual plan" ON public.annual_plan_items FOR ALL
  USING (public.is_approved(auth.uid()) AND public.has_role(auth.uid(), 'editor') AND public.has_company_access(auth.uid(), company_id))
  WITH CHECK (public.is_approved(auth.uid()) AND public.has_role(auth.uid(), 'editor') AND public.has_company_access(auth.uid(), company_id));
CREATE POLICY "Users view annual plan" ON public.annual_plan_items FOR SELECT
  USING (public.is_approved(auth.uid()) AND public.has_company_access(auth.uid(), company_id));

CREATE POLICY "Admins manage annual plan assignees" ON public.annual_plan_assignees FOR ALL
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Editors manage annual plan assignees" ON public.annual_plan_assignees FOR ALL
  USING (public.is_approved(auth.uid()) AND public.has_role(auth.uid(), 'editor') AND EXISTS (SELECT 1 FROM public.annual_plan_items i WHERE i.id = item_id AND public.has_company_access(auth.uid(), i.company_id)))
  WITH CHECK (public.is_approved(auth.uid()) AND public.has_role(auth.uid(), 'editor') AND EXISTS (SELECT 1 FROM public.annual_plan_items i WHERE i.id = item_id AND public.has_company_access(auth.uid(), i.company_id)));
CREATE POLICY "Users view annual plan assignees" ON public.annual_plan_assignees FOR SELECT
  USING (public.is_approved(auth.uid()) AND EXISTS (SELECT 1 FROM public.annual_plan_items i WHERE i.id = item_id AND public.has_company_access(auth.uid(), i.company_id)));
