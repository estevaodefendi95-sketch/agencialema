import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "assistant"; content: any };
type Pending = { id: string; name: string; input: any; readOnly: boolean };

const SUGGESTIONS = [
  "Quais são minhas tarefas atrasadas?",
  "O que vence nesta semana?",
  "Quais clientes estão mais atrasados?",
];

const ACTION_LABEL: Record<string, string> = {
  create_task: "Criar tarefa",
  update_task: "Alterar tarefa",
  add_comment: "Comentar na tarefa",
};

function describe(p: Pending) {
  const i = p.input || {};
  if (p.name === "create_task") {
    return `${i.title}${i.due_date ? ` · prazo ${i.due_date}` : ""}${i.priority ? ` · ${i.priority}` : ""}${i.assignee_email ? ` · ${i.assignee_email}` : ""}`;
  }
  if (p.name === "update_task") {
    return [i.title && `título: ${i.title}`, i.status && `status: ${i.status}`, i.due_date && `prazo: ${i.due_date}`, i.priority && `prioridade: ${i.priority}`]
      .filter(Boolean)
      .join(" · ");
  }
  if (p.name === "add_comment") return `“${i.content}”`;
  return JSON.stringify(i);
}

function visibleText(m: Msg): string {
  if (typeof m.content === "string") return m.content;
  if (!Array.isArray(m.content)) return "";
  return m.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
}

export function AssistantChat() {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending, loading, open]);

  const call = async (msgs: Msg[], approve?: { approved: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke("assistant-chat", { body: { messages: msgs, approve } });
      if (err) {
        let code = "";
        try { code = (await (err as any).context?.json?.())?.error || ""; } catch { /* ignore */ }
        setError(
          code === "not_configured"
            ? "O assistente ainda não foi ativado (falta a chave da API no servidor)."
            : code === "rate_limited"
              ? "Muitas perguntas em pouco tempo (limite do plano gratuito). Aguarde um minuto e tente de novo."
              : "Não consegui falar com o assistente agora. Tente de novo.",
        );
        return;
      }
      setMessages(data.messages);
      setPending(data.pending ?? null);
    } finally {
      setLoading(false);
    }
  };

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || loading || pending) return;
    setInput("");
    const next = [...messages, { role: "user" as const, content: t }];
    setMessages(next);
    await call(next);
  };

  const decide = async (approved: boolean) => {
    setPending(null);
    await call(messages, { approved });
  };

  const shown = messages.filter((m) => visibleText(m));

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        size="icon"
        className="fixed z-40 h-12 w-12 rounded-full shadow-lg"
        style={{
          right: "1rem",
          bottom: isMobile ? "calc(5rem + env(safe-area-inset-bottom))" : "1.5rem",
        }}
        aria-label="Abrir assistente"
      >
        <Sparkles className="h-5 w-5" />
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b px-4 py-3">
            <div className="flex items-center justify-between pr-6">
              <SheetTitle className="flex items-center gap-2 text-base">
                <Bot className="h-4 w-4" /> Assistente
              </SheetTitle>
              {messages.length > 0 && (
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setMessages([]); setPending(null); setError(null); }} aria-label="Nova conversa">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </SheetHeader>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {shown.length === 0 && !loading && (
              <div className="space-y-2 pt-2">
                <p className="text-sm text-muted-foreground">Pergunte sobre tarefas e clientes, ou peça para criar e atualizar tarefas.</p>
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="block w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-muted">
                    {s}
                  </button>
                ))}
              </div>
            )}

            {shown.map((m, i) => (
              <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cn("rounded-lg px-3 py-2 text-sm", m.role === "user" ? "max-w-[85%] whitespace-pre-wrap bg-primary text-primary-foreground" : "w-full bg-muted")}>
                  {m.role === "user" ? visibleText(m) : <ChatMarkdown text={visibleText(m)} />}
                </div>
              </div>
            ))}

            {pending && (
              <div className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                <p className="font-medium">Confirmar ação?</p>
                {pending.map((p) => (
                  <div key={p.id}>
                    <span className="font-medium">{ACTION_LABEL[p.name] || p.name}:</span> {describe(p)}
                  </div>
                ))}
                <div className="flex gap-2 pt-1">
                  <Button size="sm" onClick={() => decide(true)} disabled={loading}>Confirmar</Button>
                  <Button size="sm" variant="outline" onClick={() => decide(false)} disabled={loading}>Cancelar</Button>
                </div>
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Pensando…
              </div>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-end gap-2 border-t p-3"
            style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
            onSubmit={(e) => { e.preventDefault(); send(input); }}
          >
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
              placeholder="Pergunte ou peça algo…"
              rows={1}
              className="min-h-[40px] resize-none"
              disabled={!!pending}
            />
            <Button type="submit" size="icon" disabled={loading || !!pending || !input.trim()} aria-label="Enviar">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
