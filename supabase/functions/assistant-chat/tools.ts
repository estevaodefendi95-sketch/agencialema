// Ferramentas compartilhadas com o conector MCP (cópia de supabase/functions/mcp/index.ts).
import { createClient } from "npm:@supabase/supabase-js@2";

export type Sb = ReturnType<typeof createClient>;
export type Ctx = { sb: Sb; userId: string };

const text = (data: unknown) => ({ content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: "text", text: message }] });

const DONE = "(concluido,aprovado)";
const today = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); // America/Sao_Paulo
const plusDays = (n: number) => new Date(Date.now() - 3 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
const nameOf = (p: any) => p?.nickname?.trim() || p?.full_name || p?.email || null;

const TASK_SELECT =
  "id, title, status, priority, due_date, assigned_to, project_id, projects(name, company_id, companies(id, name))";

function shapeTask(t: any) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    priority: t.priority,
    due_date: t.due_date,
    project: t.projects?.name ?? null,
    client: t.projects?.companies?.name ?? null,
    project_id: t.project_id,
    assigned_to: t.assigned_to,
  };
}

export const tools: Record<string, {
  description: string;
  readOnly: boolean;
  schema: Record<string, unknown>;
  run: (a: any, c: Ctx) => Promise<unknown>;
}> = {
  whoami: {
    description: "Mostra quem está conectado (nome, e-mail e papel).",
    readOnly: true,
    schema: { type: "object", properties: {} },
    run: async (_a, { sb, userId }) => {
      const { data: p } = await sb.from("profiles").select("full_name, nickname, email").eq("id", userId).maybeSingle();
      const { data: r } = await sb.from("user_roles").select("role").eq("user_id", userId);
      return text({ id: userId, name: nameOf(p), email: p?.email, roles: (r || []).map((x: any) => x.role) });
    },
  },
  list_companies: {
    description: "Lista os clientes (empresas) que você pode ver. Use 'query' para filtrar pelo nome.",
    readOnly: true,
    schema: { type: "object", properties: { query: { type: "string" } } },
    run: async (a, { sb }) => {
      let q = sb.from("companies").select("id, name, description").order("name").limit(100);
      if (a.query) q = q.ilike("name", `%${a.query}%`);
      const { data, error } = await q;
      return error ? fail(error.message) : text(data);
    },
  },
  list_projects: {
    description: "Lista projetos ativos, opcionalmente de um cliente (company_id).",
    readOnly: true,
    schema: { type: "object", properties: { company_id: { type: "string" } } },
    run: async (a, { sb }) => {
      let q = sb.from("projects").select("id, name, company_id, due_date, is_default, companies(name)").eq("archived", false).order("name").limit(200);
      if (a.company_id) q = q.eq("company_id", a.company_id);
      const { data, error } = await q;
      return error ? fail(error.message) : text(data);
    },
  },
  list_my_tasks: {
    description: "Tarefas abertas atribuídas a você. due: overdue (atrasadas), today, week, no_date ou all.",
    readOnly: true,
    schema: {
      type: "object",
      properties: { due: { type: "string", enum: ["all", "overdue", "today", "week", "no_date"] }, limit: { type: "number" } },
    },
    run: async (a, { sb, userId }) => {
      let q = sb.from("tasks").select(TASK_SELECT).eq("assigned_to", userId).not("status", "in", DONE)
        .order("due_date", { ascending: true, nullsFirst: false }).limit(Math.min(Number(a.limit) || 50, 200));
      const due = a.due || "all";
      if (due === "overdue") q = q.lt("due_date", today());
      else if (due === "today") q = q.eq("due_date", today());
      else if (due === "week") q = q.gte("due_date", today()).lte("due_date", plusDays(6));
      else if (due === "no_date") q = q.is("due_date", null);
      const { data, error } = await q;
      return error ? fail(error.message) : text((data || []).map(shapeTask));
    },
  },
  search_tasks: {
    description: "Busca tarefas pelo título, opcionalmente de um cliente ou projeto. Inclui concluídas se include_done=true.",
    readOnly: true,
    schema: {
      type: "object",
      properties: {
        query: { type: "string" }, company_id: { type: "string" }, project_id: { type: "string" },
        include_done: { type: "boolean" }, limit: { type: "number" },
      },
      required: ["query"],
    },
    run: async (a, { sb }) => {
      let q = sb.from("tasks").select(TASK_SELECT).ilike("title", `%${a.query}%`).limit(Math.min(Number(a.limit) || 30, 100));
      if (!a.include_done) q = q.not("status", "in", DONE);
      if (a.project_id) q = q.eq("project_id", a.project_id);
      const { data, error } = await q;
      if (error) return fail(error.message);
      let rows = (data || []) as any[];
      if (a.company_id) rows = rows.filter((t) => t.projects?.company_id === a.company_id);
      return text(rows.map(shapeTask));
    },
  },
  get_task: {
    description: "Detalhes de uma tarefa: descrição, responsáveis, dependências e comentários.",
    readOnly: true,
    schema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"] },
    run: async (a, { sb }) => {
      const { data: t, error } = await sb.from("tasks").select(`${TASK_SELECT}, description, start_date`).eq("id", a.task_id).maybeSingle();
      if (error) return fail(error.message);
      if (!t) return fail("Tarefa não encontrada ou sem acesso.");
      const [{ data: comments }, { data: assignees }, { data: deps }] = await Promise.all([
        sb.from("task_comments").select("content, created_at, user_id").eq("task_id", a.task_id).order("created_at"),
        (sb.from as any)("task_assignees").select("user_id").eq("task_id", a.task_id),
        (sb.from as any)("task_dependencies").select("depends_on:depends_on_task_id(id, title, status)").eq("task_id", a.task_id),
      ]);
      // Nomes buscados à parte: task_comments/task_assignees não têm FK direta para profiles.
      const ids = [...new Set([...((comments || []) as any[]), ...((assignees || []) as any[])].map((x) => x.user_id).filter(Boolean))];
      const names: Record<string, string | null> = {};
      if (ids.length) {
        const { data: profs } = await sb.from("profiles").select("id, full_name, nickname, email").in("id", ids);
        for (const p of (profs || []) as any[]) names[p.id] = nameOf(p);
      }
      return text({
        ...shapeTask(t),
        description: (t as any).description,
        start_date: (t as any).start_date,
        extra_assignees: ((assignees || []) as any[]).map((x) => names[x.user_id] ?? x.user_id),
        blocked_by: ((deps || []) as any[]).map((x) => x.depends_on),
        comments: ((comments || []) as any[]).map((c) => ({ by: names[c.user_id] ?? null, at: c.created_at, text: c.content })),
      });
    },
  },
  client_health: {
    description: "Resumo por cliente: tarefas abertas e atrasadas, ordenado pelos mais atrasados.",
    readOnly: true,
    schema: { type: "object", properties: {} },
    run: async (_a, { sb }) => {
      const { data, error } = await sb.from("tasks").select("due_date, projects(companies(id, name))").not("status", "in", DONE).limit(3000);
      if (error) return fail(error.message);
      const t0 = today();
      const m = new Map<string, { client: string; open: number; overdue: number }>();
      for (const r of (data || []) as any[]) {
        const c = r.projects?.companies;
        if (!c) continue;
        const cur = m.get(c.id) || { client: c.name, open: 0, overdue: 0 };
        cur.open++;
        if (r.due_date && r.due_date < t0) cur.overdue++;
        m.set(c.id, cur);
      }
      return text([...m.entries()].map(([company_id, v]) => ({ company_id, ...v })).sort((x, y) => y.overdue - x.overdue));
    },
  },
  create_task: {
    description: "Cria uma tarefa em um projeto. Informe project_id (use list_projects). assignee_email é opcional.",
    readOnly: false,
    schema: {
      type: "object",
      properties: {
        project_id: { type: "string" }, title: { type: "string" }, description: { type: "string" },
        due_date: { type: "string", description: "AAAA-MM-DD" },
        priority: { type: "string", enum: ["baixa", "media", "alta", "urgente"] },
        assignee_email: { type: "string" },
      },
      required: ["project_id", "title"],
    },
    run: async (a, { sb, userId }) => {
      let assigned: string | null = null;
      if (a.assignee_email) {
        const { data: p } = await sb.from("profiles").select("id").eq("email", a.assignee_email).maybeSingle();
        if (!p) return fail(`Não encontrei o usuário ${a.assignee_email}.`);
        assigned = p.id;
      }
      const { data, error } = await sb.from("tasks").insert({
        project_id: a.project_id, title: a.title, description: a.description ?? null,
        due_date: a.due_date ?? null, priority: a.priority ?? "media", status: "a_fazer",
        assigned_to: assigned, created_by: userId, position: 0,
      } as any).select("id, title").single();
      return error ? fail(error.message) : text({ created: data });
    },
  },
  update_task: {
    description: "Altera uma tarefa: status (slug da coluna, ex.: concluido), prazo, prioridade ou título.",
    readOnly: false,
    schema: {
      type: "object",
      properties: {
        task_id: { type: "string" }, status: { type: "string" }, due_date: { type: "string" },
        priority: { type: "string", enum: ["baixa", "media", "alta", "urgente"] }, title: { type: "string" },
      },
      required: ["task_id"],
    },
    run: async (a, { sb }) => {
      const upd: Record<string, unknown> = {};
      for (const k of ["status", "due_date", "priority", "title"]) if (a[k] !== undefined) upd[k] = a[k];
      if (Object.keys(upd).length === 0) return fail("Nada para alterar.");
      const { data, error } = await sb.from("tasks").update(upd).eq("id", a.task_id).select("id, title, status, due_date, priority");
      if (error) return fail(error.message);
      if (!data || data.length === 0) return fail("Tarefa não encontrada ou sem permissão para editar.");
      return text({ updated: data[0] });
    },
  },
  add_comment: {
    description: "Adiciona um comentário a uma tarefa.",
    readOnly: false,
    schema: {
      type: "object",
      properties: { task_id: { type: "string" }, content: { type: "string" } },
      required: ["task_id", "content"],
    },
    run: async (a, { sb, userId }) => {
      const { error } = await sb.from("task_comments").insert({ task_id: a.task_id, user_id: userId, content: a.content });
      return error ? fail(error.message) : text("Comentário adicionado.");
    },
  },
};

