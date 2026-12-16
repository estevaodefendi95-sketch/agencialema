-- Data de início da tarefa (Cronograma com barras de duração).
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS start_date date;
