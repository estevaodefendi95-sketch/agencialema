import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Check, MessageSquare, RotateCcw, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export type FeedbackStatus = "aprovado" | "reprovado" | "ajustes";
export type FeedbackRow = {
  id: string;
  presentation_id: string;
  version_id: string | null;
  post_id: string | null;
  status: FeedbackStatus | null;
  comment: string | null;
  author_id: string;
  author_name: string | null;
  author_role: "cliente" | "equipe";
  created_at: string;
};

export const STATUS_LABEL: Record<FeedbackStatus, string> = {
  aprovado: "Aprovado",
  ajustes: "Ajustes pedidos",
  reprovado: "Reprovado",
};

const STATUS_STYLE: Record<FeedbackStatus, string> = {
  aprovado: "bg-emerald-100 text-emerald-800",
  ajustes: "bg-amber-100 text-amber-800",
  reprovado: "bg-red-100 text-red-800",
};

export type ReviewScope = { presentationId: string; versionId: string };

// Carrega e grava o retorno do cliente (aprovação/comentários) de uma versão lançada.
export function useFeedback(scope?: ReviewScope | null) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [allRows, setAllRows] = useState<FeedbackRow[]>([]);
  const [sending, setSending] = useState(false);

  const presentationId = scope?.presentationId;
  const versionId = scope?.versionId;

  const reload = useCallback(async () => {
    if (!presentationId || !versionId) {
      setAllRows([]);
      return;
    }
    const { data } = await supabase
      .from("presentation_feedback" as any)
      .select("*")
      .eq("presentation_id", presentationId)
      .order("created_at", { ascending: true });
    setAllRows((data || []) as unknown as FeedbackRow[]);
  }, [presentationId, versionId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const submit = useCallback(
    async (postId: string | null, status: FeedbackStatus | null, comment: string, role: "cliente" | "equipe") => {
      if (!presentationId || !versionId || !user) return false;
      const text = comment.trim();
      if (!status && !text) return false;
      setSending(true);
      const name = (user.user_metadata as any)?.full_name || user.email || "Usuário";
      const { error } = await supabase.from("presentation_feedback" as any).insert({
        presentation_id: presentationId,
        version_id: versionId,
        post_id: postId,
        status,
        comment: text || null,
        author_id: user.id,
        author_name: name,
        author_role: role,
      } as any);
      setSending(false);
      if (error) {
        toast({ title: "Não foi possível enviar", description: error.message, variant: "destructive" });
        return false;
      }
      await reload();
      return true;
    },
    [presentationId, versionId, user, toast, reload],
  );

  // Rodada atual = versão aberta; as demais ficam como histórico (somente leitura).
  const rows = useMemo(() => allRows.filter((r) => r.version_id === versionId), [allRows, versionId]);
  const previous = useMemo(() => allRows.filter((r) => r.version_id !== versionId), [allRows, versionId]);

  return { rows, previous, reload, submit, sending };
}

// Último status dado pelo cliente (post_id null = apresentação inteira).
export function latestStatus(rows: FeedbackRow[], postId: string | null): FeedbackStatus | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.author_role === "cliente" && r.status && (r.post_id ?? null) === postId) return r.status;
  }
  return null;
}

export function StatusChip({ status, className }: { status: FeedbackStatus | null; className?: string }) {
  if (!status) return null;
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold", STATUS_STYLE[status], className)}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function Thread({ rows }: { rows: FeedbackRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li
          key={r.id}
          className={cn(
            "rounded-lg px-3 py-2 text-sm",
            r.author_role === "equipe" ? "bg-[#1B1BC7]/[0.07]" : "bg-black/[0.04]",
          )}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] opacity-70">
            <b>{r.author_role === "equipe" ? `${r.author_name || "Equipe"} · Equipe Lema` : r.author_name || "Cliente"}</b>
            <span>{format(new Date(r.created_at), "d MMM, HH:mm", { locale: ptBR })}</span>
            <StatusChip status={r.status} />
          </div>
          {r.comment && <p className="mt-1 whitespace-pre-line">{r.comment}</p>}
        </li>
      ))}
    </ul>
  );
}

// Caixa de revisão de um post (ou da apresentação inteira, postId = null).
export function ReviewBox({
  rows,
  postId,
  role,
  sending,
  onSubmit,
  label = "Sua avaliação",
  previous = [],
}: {
  previous?: FeedbackRow[];
  rows: FeedbackRow[];
  postId: string | null;
  role: "cliente" | "equipe";
  sending: boolean;
  onSubmit: (postId: string | null, status: FeedbackStatus | null, comment: string) => Promise<boolean>;
  label?: string;
}) {
  const [text, setText] = useState("");
  const mine = useMemo(() => rows.filter((r) => (r.post_id ?? null) === postId), [rows, postId]);
  const current = latestStatus(rows, postId);
  const before = useMemo(() => previous.filter((r) => (r.post_id ?? null) === postId), [previous, postId]);

  async function send(status: FeedbackStatus | null) {
    if ((status === "ajustes" || status === "reprovado") && !text.trim()) return;
    const ok = await onSubmit(postId, status, text);
    if (ok) setText("");
  }

  const needsNote = !text.trim();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold tracking-wide uppercase opacity-55">{label}</div>
        <StatusChip status={current} />
      </div>
      {before.length > 0 && (
        <details className="rounded-lg border border-black/10 bg-black/[0.02] px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold opacity-70">Rodada anterior ({before.length})</summary>
          <div className="mt-2">
            <Thread rows={before} />
          </div>
        </details>
      )}
      <Thread rows={mine} />
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={role === "cliente" ? "Escreva uma observação (obrigatória para ajustes ou reprovar)" : "Responda ao cliente…"}
        className="w-full resize-y rounded-lg border border-black/10 bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#1B1BC7]/30"
      />
      {role === "cliente" ? (
        <div className="grid grid-cols-3 gap-2">
          <button
            disabled={sending}
            onClick={() => send("aprovado")}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-2 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" /> Aprovar
          </button>
          <button
            disabled={sending || needsNote}
            onClick={() => send("ajustes")}
            title={needsNote ? "Escreva o que precisa ajustar" : undefined}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-2 py-2 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Ajustes
          </button>
          <button
            disabled={sending || needsNote}
            onClick={() => send("reprovado")}
            title={needsNote ? "Escreva o motivo" : undefined}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-2 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" /> Reprovar
          </button>
          <button
            disabled={sending || needsNote}
            onClick={() => send(null)}
            className="col-span-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-black/10 bg-white px-2 py-2 text-xs font-semibold hover:bg-black/[0.03] disabled:opacity-40"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Só comentar
          </button>
        </div>
      ) : (
        <button
          disabled={sending || needsNote}
          onClick={() => send(null)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B1BC7] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
        >
          <MessageSquare className="h-3.5 w-3.5" /> Responder
        </button>
      )}
    </div>
  );
}

// Painel da equipe: retorno do cliente sobre a última versão lançada.
export function TeamFeedbackPanel({
  presentationId,
  version,
  posts,
}: {
  presentationId: string;
  version: { id: string; name: string };
  posts: { id: string; title: string | null; format_type: string | null }[];
}) {
  const fb = useFeedback({ presentationId, versionId: version.id });
  const [open, setOpen] = useState<string | null>(null);

  const touched = posts.filter((p) => fb.rows.some((r) => r.post_id === p.id) || fb.previous.some((r) => r.post_id === p.id));
  const overall = latestStatus(fb.rows, null);
  const approved = posts.filter((p) => latestStatus(fb.rows, p.id) === "aprovado").length;
  const changes = posts.filter((p) => ["ajustes", "reprovado"].includes(latestStatus(fb.rows, p.id) || "")).length;
  const noReply = posts.length - approved - changes;

  return (
    <div className="rounded-2xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <MessageSquare className="h-4 w-4 text-[#1B1BC7]" />
        <p className="font-semibold text-sm">Retorno do cliente</p>
        <span className="text-xs text-muted-foreground">versão “{version.name}”</span>
        <div className="flex-1" />
        <StatusChip status={overall} />
        <span className="text-xs text-muted-foreground">
          {approved} aprovados · {changes} com ajustes · {noReply} sem retorno
        </span>
      </div>

      <button
        type="button"
        className="text-xs font-semibold text-[#1B1BC7] hover:underline"
        onClick={() => setOpen(open === "__all" ? null : "__all")}
      >
        {open === "__all" ? "Fechar" : "Ver conversa da apresentação inteira"}
      </button>
      {open === "__all" && (
        <ReviewBox rows={fb.rows} previous={fb.previous} postId={null} role="equipe" sending={fb.sending} onSubmit={(pid, st, c) => fb.submit(pid, st, c, "equipe")} label="Apresentação inteira" />
      )}

      {touched.length === 0 ? (
        <p className="text-xs text-muted-foreground">O cliente ainda não avaliou nenhum post desta versão.</p>
      ) : (
        <ul className="divide-y">
          {touched.map((p) => (
            <li key={p.id} className="py-2">
              <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(open === p.id ? null : p.id)}>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.title?.trim() || "Post"}</span>
                {p.format_type && <span className="text-[11px] text-muted-foreground">{p.format_type}</span>}
                <StatusChip status={latestStatus(fb.rows, p.id)} />
                <span className="text-[11px] text-muted-foreground">{fb.rows.filter((r) => r.post_id === p.id).length} msg</span>
              </button>
              {open === p.id && (
                <div className="mt-2">
                  <ReviewBox rows={fb.rows} previous={fb.previous} postId={p.id} role="equipe" sending={fb.sending} onSubmit={(pid, st, c) => fb.submit(pid, st, c, "equipe")} label="Conversa do post" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        Faça as correções nos posts abaixo e use “Lançar e Salvar” para enviar uma nova versão ao cliente aprovar.
      </p>
    </div>
  );
}
