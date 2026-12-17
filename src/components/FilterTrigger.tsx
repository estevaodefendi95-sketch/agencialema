import { SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// Gatilho padrão dos filtros: pílula compacta. Sem filtro mostra só o nome
// ("Projeto"); com filtro ativo fica destacada e mostra "Projeto: valor".
export function FilterTrigger({ label, active, className }: { label: string; active: boolean; className?: string }) {
  return (
    <SelectTrigger
      className={cn(
        "h-8 w-full gap-1.5 rounded-full px-3 py-0 text-xs sm:w-auto sm:max-w-[240px]",
        active ? "border-primary/40 bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted/60",
        className,
      )}
    >
      {active ? (
        <span className="flex min-w-0 items-center gap-1">
          <span className="shrink-0 opacity-70">{label}:</span>
          <SelectValue />
        </span>
      ) : (
        <span>{label}</span>
      )}
    </SelectTrigger>
  );
}
