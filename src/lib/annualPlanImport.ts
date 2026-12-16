// Leitura de tabela colada do Docs/Planilhas para o Planejamento anual.
// Colunas aceitas (por nome do cabeçalho, em qualquer ordem): Mês, Categoria,
// Ação (ou Tarefa / O que fazer), Detalhes (ou Descrição), Responsáveis.
// Sem cabeçalho, assume essa ordem. Mês em branco herda o da linha de cima
// (células mescladas no Docs).

export type ParsedRow = {
  month: number;
  category: string;
  title: string;
  description: string;
  people: string[];
};

export const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const MONTH_KEYS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function parseMonth(raw: string): number | null {
  const v = norm(raw);
  if (!v) return null;
  if (/^\d{1,2}$/.test(v)) {
    const n = parseInt(v, 10);
    return n >= 1 && n <= 12 ? n : null;
  }
  const i = MONTH_KEYS.findIndex((k) => v.startsWith(k));
  return i >= 0 ? i + 1 : null;
}

const HEADER_ALIASES: Record<string, string[]> = {
  month: ["mes"],
  category: ["categoria", "area", "tipo"],
  title: ["acao", "acoes", "tarefa", "o que fazer", "o que precisa ser feito", "atividade", "titulo"],
  description: ["detalhes", "detalhe", "descricao", "observacao", "observacoes"],
  people: ["responsaveis", "responsavel", "pessoas", "quem", "equipe"],
};

export function splitPeople(raw: string): string[] {
  return raw
    .split(/[,;\/\n]| e /i)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parsePlanTable(text: string): { rows: ParsedRow[]; skipped: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return { rows: [], skipped: 0 };
  const delim = lines.some((l) => l.includes("\t")) ? "\t" : ";";
  const grid = lines.map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, "")));

  let order = ["month", "category", "title", "description", "people"];
  let body = grid;
  const first = grid[0].map(norm);
  const mapped = first.map((c) => Object.entries(HEADER_ALIASES).find(([, al]) => al.includes(c))?.[0] || "");
  if (mapped.filter(Boolean).length >= 2) {
    order = mapped;
    body = grid.slice(1);
  }

  const rows: ParsedRow[] = [];
  let skipped = 0;
  let lastMonth: number | null = null;
  for (const cells of body) {
    const get = (k: string) => {
      const i = order.indexOf(k);
      return i >= 0 ? cells[i] || "" : "";
    };
    const m = parseMonth(get("month"));
    if (m) lastMonth = m;
    const title = get("title");
    if (!title) {
      skipped++;
      continue;
    }
    if (!lastMonth) {
      skipped++;
      continue;
    }
    rows.push({
      month: lastMonth,
      category: get("category"),
      title,
      description: get("description"),
      people: splitPeople(get("people")),
    });
  }
  return { rows, skipped };
}

type P = { id: string; full_name: string | null; nickname: string | null };

// Procura a pessoa pelo nome (sem acento/caixa): nome completo, apelido ou
// primeiro nome. Só aceita se houver exatamente um candidato.
export function matchPerson(name: string, profiles: P[]): string | null {
  const n = norm(name);
  if (!n) return null;
  const exact = profiles.filter((p) => [p.nickname, p.full_name].some((x) => x && norm(x) === n));
  if (exact.length === 1) return exact[0].id;
  const first = profiles.filter((p) => [p.nickname, p.full_name].some((x) => x && norm(x).split(" ")[0] === n));
  if (first.length === 1) return first[0].id;
  const part = profiles.filter((p) => [p.nickname, p.full_name].some((x) => x && norm(x).includes(n)));
  return part.length === 1 ? part[0].id : null;
}
