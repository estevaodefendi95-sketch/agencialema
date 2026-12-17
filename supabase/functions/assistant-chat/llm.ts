// Camada de IA: Gemini (camada gratuita) ou Anthropic. O histórico do cliente
// fica sempre no formato "blocos" (text / tool_use / tool_result) e é convertido aqui.
export type Block = Record<string, any>;
export type Msg = { role: "user" | "assistant"; content: string | Block[] };
export type ToolDef = { name: string; description: string; input_schema: any };
export type LLMResult = { content: Block[]; stop_reason: string };

export class LLMError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY");
const ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY");
export const configured = () => !!(GEMINI_KEY || ANTHROPIC_KEY);

async function anthropic(system: string, messages: Msg[], tools: ToolDef[]): Promise<LLMResult> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("ASSISTANT_MODEL") || "claude-haiku-5-5", max_tokens: 1500, system, tools, messages }),
  });
  if (!res.ok) throw new LLMError(res.status, (await res.text()).slice(0, 300));
  const j = await res.json();
  return { content: j.content || [], stop_reason: j.stop_reason };
}

function cleanSchema(s: any): any {
  if (!s || typeof s !== "object") return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "properties") {
      out.properties = Object.fromEntries(Object.entries(v as any).map(([pk, pv]) => [pk, cleanSchema(pv)]));
    } else out[k] = v;
  }
  return out;
}

function toGeminiContents(messages: Msg[]) {
  const nameById: Record<string, string> = {};
  const contents: any[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      contents.push({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }] });
      continue;
    }
    if (m.role === "assistant") {
      const parts: any[] = [];
      for (const b of m.content) {
        if (b.type === "text" && b.text) parts.push({ text: b.text });
        if (b.type === "tool_use") {
          nameById[b.id] = b.name;
          const p: any = { functionCall: { name: b.name, args: b.input || {} } };
          if (b.thought_signature) p.thoughtSignature = b.thought_signature;
          parts.push(p);
        }
      }
      if (parts.length) contents.push({ role: "model", parts });
    } else {
      const parts: any[] = [];
      for (const b of m.content) {
        if (b.type === "tool_result") {
          parts.push({ functionResponse: { name: nameById[b.tool_use_id] || "tool", response: { result: b.content } } });
        } else if (b.type === "text") parts.push({ text: b.text });
      }
      if (parts.length) contents.push({ role: "user", parts });
    }
  }
  return contents;
}

async function gemini(system: string, messages: Msg[], tools: ToolDef[]): Promise<LLMResult> {
  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const decls = tools.map((t) => {
    const d: any = { name: t.name, description: t.description };
    if (t.input_schema?.properties && Object.keys(t.input_schema.properties).length) d.parameters = cleanSchema(t.input_schema);
    return d;
  });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": GEMINI_KEY!, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: toGeminiContents(messages),
      tools: [{ functionDeclarations: decls }],
      generationConfig: { maxOutputTokens: 1500 },
    }),
  });
  if (!res.ok) throw new LLMError(res.status, (await res.text()).slice(0, 300));
  const j = await res.json();
  const parts: any[] = j.candidates?.[0]?.content?.parts || [];
  const content: Block[] = [];
  for (const p of parts) {
    if (p.text && !p.thought) content.push({ type: "text", text: p.text });
    if (p.functionCall) {
      content.push({
        type: "tool_use", id: crypto.randomUUID(), name: p.functionCall.name, input: p.functionCall.args || {},
        ...(p.thoughtSignature ? { thought_signature: p.thoughtSignature } : {}),
      });
    }
  }
  if (!content.length) content.push({ type: "text", text: "Não consegui responder. Tente reformular." });
  return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" };
}

export const callLLM = (system: string, messages: Msg[], tools: ToolDef[]) =>
  GEMINI_KEY ? gemini(system, messages, tools) : anthropic(system, messages, tools);
