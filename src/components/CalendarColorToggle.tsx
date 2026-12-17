import { Button } from "@/components/ui/button";
import { Building2, User } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CalendarColorMode } from "@/hooks/useCalendarColorMode";

// Mesmo padrão visual do toggle Cards/Lista de Projects.tsx (Button
// default/ghost dentro de um container com borda), reutilizado em qualquer
// tela de calendário que colore tarefas por empresa ou por responsável.
export function CalendarColorToggle({
  colorMode,
  onChange,
  className,
}: {
  colorMode: CalendarColorMode;
  onChange: (mode: CalendarColorMode) => void;
  className?: string;
}) {
  const item = (active: boolean) =>
    cn(
      "h-7 gap-1.5 rounded-md px-2.5 text-xs font-normal",
      active ? "bg-background text-foreground shadow-sm hover:bg-background" : "text-muted-foreground hover:bg-transparent hover:text-foreground",
    );
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="hidden text-xs text-muted-foreground xl:inline">Colorir por</span>
      <div className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5">
        <Button variant="ghost" size="sm" className={item(colorMode === "empresa")} onClick={() => onChange("empresa")}>
          <Building2 className="h-3.5 w-3.5" /> Empresa
        </Button>
        <Button variant="ghost" size="sm" className={item(colorMode === "responsavel")} onClick={() => onChange("responsavel")}>
          <User className="h-3.5 w-3.5" /> Responsável
        </Button>
      </div>
    </div>
  );
}
