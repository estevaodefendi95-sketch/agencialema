// Chat do assistente dentro do app. Roda como o usuário logado (RLS vale igual)
// e usa as mesmas ferramentas do conector Claude. Escritas pedem confirmação.
import { createClient } from "npm:@supabase/supabase-js@2";
import { tools } from "./tools.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const MODEL = Deno.env.get("ASSISTANT_MODEL") || "claude-haiku-5-5";
const MAX_STEPS = 6;
const MAX_RESULT_CHARS = 12000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const toolDefs = Object.entries(tools).map(([name, t]) => ({
  name,
  description: t.description,
  input_schema: t.schema,
}));

async function runTool(name: string, input: any, ctx: any): Promise<string> {
  const t = tools[name];
  if (!t) return `Ferramenta desconhecida: ${name}`;
  try {
    const r: any = await t.run(input || {}, ctx);
    const txt = (r?.content || []).map((c: any) => c.text).join("\n");
    return txt.length > MAX_RESULT_CHARS ? txt.slice(0, MAX_RESULT_CHARS) + "\n…(resultado cortado)" : txt;
  } catch (e) {
    return `Erro: ${e instanceof Error ? e.message : "inesperado"}`;
  }
}

async function callClaude(system: string, messages: any[]) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": API_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 1500, system, tools: toolDefs, messages }),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return await res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!API_KEY) return json({ error: "not_configured" }, 503);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!token) return json({ error: "unauthorized" }, 401);
  const sb = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u, error: uErr } = await sb.auth.getUser(token);
  if (uErr || !u?.user) return json({ error: "unauthorized" }, 401);
  const ctx = { sb, userId: u.user.id };

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "json" }, 400); }
  let messages: any[] = Array.isArray(body.messages) ? body.messages.slice(-30) : [];
  if (!messages.length) return json({ error: "empty" }, 400);

  const { data: prof } = await sb.from("profiles").select("full_name, nickname").eq("id", ctx.userId).maybeSingle();
  const me = (prof as any)?.nickname || (prof as any)?.full_name || "usuário";
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const system =
    `Você é o assistente da Agência Lema dentro do sistema de gestão. Está falando com ${me}. Hoje é ${hoje} (America/Sao_Paulo). ` +
    `Responda sempre em português do Brasil, de forma curta e direta. Use as ferramentas para consultar dados reais; nunca invente tarefas, clientes ou ids. ` +
    `Para criar ou alterar tarefas, primeiro descubra os ids certos (list_companies, list_projects, search_tasks) e então chame a ferramenta de escrita; o sistema pede a confirmação do usuário. ` +
    `Se faltar uma informação essencial (por exemplo, qual cliente), pergunte. Datas no formato AAAA-MM-DD ao chamar ferramentas, mas escreva dd/mm para o usuário.`;

  // Aprovação de ações pendentes (última mensagem é do assistente com tool_use).
  if (body.approve) {
    const last = messages[messages.length - 1];
    if (last?.role !== "assistant" || !Array.isArray(last.content)) return json({ error: "nothing_pending" }, 400);
    const results = [];
    for (const b of last.content.filter((x: any) => x.type === "tool_use")) {
      const content = body.approve.approved
        ? await runTool(b.name, b.input, ctx)
        : "O usuário cancelou esta ação.";
      results.push({ type: "tool_result", tool_use_id: b.id, content });
    }
    messages = [...messages, { role: "user", content: results }];
  }

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const resp = await callClaude(system, messages);
      messages = [...messages, { role: "assistant", content: resp.content }];
      const uses = (resp.content || []).filter((b: any) => b.type === "tool_use");
      if (resp.stop_reason !== "tool_use" || uses.length === 0) return json({ messages });

      if (uses.some((b: any) => tools[b.name] && !tools[b.name].readOnly)) {
        return json({
          messages,
          pending: uses.map((b: any) => ({ id: b.id, name: b.name, input: b.input, readOnly: !!tools[b.name]?.readOnly })),
        });
      }
      const results = [];
      for (const b of uses) results.push({ type: "tool_result", tool_use_id: b.id, content: await runTool(b.name, b.input, ctx) });
      messages = [...messages, { role: "user", content: results }];
    }
    return json({ messages: [...messages, { role: "assistant", content: [{ type: "text", text: "Não consegui concluir em poucos passos. Tente reformular o pedido." }] }] });
  } catch (e) {
    return json({ error: "upstream", detail: e instanceof Error ? e.message : "erro" }, 502);
  }
});
