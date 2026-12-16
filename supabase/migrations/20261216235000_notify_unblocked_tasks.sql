-- Quando uma tarefa é concluída, avisa o responsável das tarefas que dependiam
-- dela e que ficaram totalmente liberadas (fluxos de trabalho em cadeia).
CREATE OR REPLACE FUNCTION public.notify_unblocked_tasks()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  d RECORD;
BEGIN
  IF NEW.status IN ('concluido', 'aprovado') AND OLD.status IS DISTINCT FROM NEW.status THEN
    FOR d IN
      SELECT t.id, t.title, t.project_id, t.assigned_to
      FROM public.task_dependencies td
      JOIN public.tasks t ON t.id = td.task_id
      WHERE td.depends_on_task_id = NEW.id
        AND t.assigned_to IS NOT NULL
        AND t.status NOT IN ('concluido', 'aprovado')
        AND NOT EXISTS (
          SELECT 1 FROM public.task_dependencies td2
          JOIN public.tasks p ON p.id = td2.depends_on_task_id
          WHERE td2.task_id = t.id AND p.status NOT IN ('concluido', 'aprovado')
        )
    LOOP
      INSERT INTO public.notifications (user_id, title, message, link)
      VALUES (
        d.assigned_to,
        'Sua etapa foi liberada',
        d.title || ' — a etapa anterior foi concluída',
        CASE WHEN d.project_id IS NOT NULL THEN '/projetos/' || d.project_id || '?task=' || d.id ELSE '/minhas-tarefas?task=' || d.id END
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_unblocked_tasks ON public.tasks;
CREATE TRIGGER trg_notify_unblocked_tasks
  AFTER UPDATE OF status ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.notify_unblocked_tasks();
