import type { ReactNode, MouseEvent } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Check, ChevronRight, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { AssigneeAvatar } from "@/components/AssigneeAvatar";
import { Badge } from "@/components/ui/badge";
import { formatDueTime } from "@/lib/taskReminders";

// Corpo do card do quadro (visão "Card" do projeto) no estilo do Asana:
// nome da tarefa mãe em cinza em cima, check redondo + título, e uma linha
// de rodapé com avatar do responsável, prazo (vermelho se atrasado),
// comentários e a bolinha de cor. Não inclui o wrapper de drag-and-drop,
// o preview de mídia nem os botões de aprovar/ajustar — esses continuam
// em KanbanBoard.

interface Props {
  task: {
    title: string;
    status: string;
    priority: string;
    due_date: string | null;
    due_time: string | null;
  };
  parentTitle?: string;
  commentCount: number;
  assignee: { name: string; avatarUrl?: string | null } | null;
  onOpen: () => void;
  onToggleDone: (e: MouseEvent) => void;
  titleTrailingSlot?: ReactNode;
  colorSlot?: ReactNode;
}

const PRIORITY_LABEL: Record<string, string> = { alta: "Alta", urgente: "Urgente" };
const PRIORITY_CLASS: Record<string, string> = {
  alta: "bg-orange-100 text-orange-800",
  urgente: "bg-red-100 text-red-800",
};

function formatDue(dateStr: string): string {
  const d = parseISO(dateStr);
  const today = format(new Date(), "yyyy-MM-dd");
  if (dateStr === today) return "Hoje";
  return format(d, "d MMM", { locale: ptBR }).replace(".", "");
}

export function KanbanCardBody({
  task,
  parentTitle,
  commentCount,
  assignee,
  onOpen,
  onToggleDone,
  titleTrailingSlot,
  colorSlot,
}: Props) {
  const done = task.status === "concluido";
  const today = format(new Date(), "yyyy-MM-dd");
  const overdue = !!task.due_date && task.due_date < today && !done;
  const priorityLabel = PRIORITY_LABEL[task.priority];

  return (
    <div className="min-w-0">
      {parentTitle && (
        <p className="text-xs text-muted-foreground truncate mb-1 flex items-center gap-0.5">
          <span className="truncate">{parentTitle}</span>
          <ChevronRight className="h-3 w-3 shrink-0" />
        </p>
      )}

      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={done ? "Reabrir tarefa" : "Concluir tarefa"}
          title={done ? "Reabrir tarefa" : "Concluir tarefa"}
          className={cn(
            "mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full border flex items-center justify-center transition-colors",
            done
              ? "bg-emerald-500 border-emerald-500 text-white"
              : "border-muted-foreground/50 text-transparent hover:border-emerald-500 hover:text-emerald-500",
          )}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </button>
        <p
          className={cn(
            "flex-1 text-sm font-medium leading-snug break-words cursor-pointer hover:text-primary line-clamp-3",
            done && "line-through text-muted-foreground",
          )}
          onClick={onOpen}
        >
          {task.title}
        </p>
        {titleTrailingSlot}
      </div>

      <div className="flex items-center gap-2 mt-3 min-h-[24px]">
        {assignee ? (
          <AssigneeAvatar url={assignee.avatarUrl} name={assignee.name} className="h-6 w-6 shrink-0" />
        ) : (
          <span className="h-6 w-6 shrink-0 rounded-full border border-dashed border-muted-foreground/40" title="Sem responsável" />
        )}
        {task.due_date && (
          <span className={cn("text-xs", overdue ? "text-red-600 font-medium" : "text-muted-foreground")}>
            {formatDue(task.due_date)}
            {task.due_time && ` ${formatDueTime(task.due_time)}`}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {priorityLabel && (
            <Badge variant="secondary" className={cn("text-[10px] px-1.5 py-0", PRIORITY_CLASS[task.priority])}>
              {priorityLabel}
            </Badge>
          )}
          {commentCount > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground" title="Comentários">
              {commentCount}
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
          )}
          {colorSlot}
        </div>
      </div>
    </div>
  );
}

export default KanbanCardBody;
