import { Fragment, type ReactNode } from "react";

// Renderizador mínimo de markdown para o chat (negrito, código, listas, títulos).
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    out.push(
      tok.startsWith("**") ? (
        <strong key={i++} className="font-semibold">{tok.slice(2, -2)}</strong>
      ) : (
        <code key={i++} className="rounded bg-background/70 px-1 py-0.5 text-[0.85em]">{tok.slice(1, -1)}</code>
      ),
    );
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Item = { text: string; sub: string[] };

export function ChatMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: Item[] } | null = null;
  let para: string[] = [];
  let key = 0;

  const flushPara = () => {
    if (para.length) {
      blocks.push(<p key={key++} className="leading-relaxed">{inline(para.join(" "))}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={key++} className={list.ordered ? "space-y-2" : "list-disc space-y-1 pl-4"}>
        {list.items.map((it, idx) => (
          <li key={idx} className={list!.ordered ? "flex gap-2" : ""}>
            {list!.ordered && (
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-background text-[11px] font-medium text-muted-foreground">
                {idx + 1}
              </span>
            )}
            <div className="min-w-0">
              <div className="leading-snug">{inline(it.text)}</div>
              {it.sub.map((s, j) => (
                <div key={j} className="text-xs leading-snug text-muted-foreground">{inline(s)}</div>
              ))}
            </div>
          </li>
        ))}
      </Tag>,
    );
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); continue; }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const ul = line.match(/^(\s*)[-*•]\s+(.*)$/);
    const heading = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (ol) {
      flushPara();
      if (!list || !list.ordered) { flushList(); list = { ordered: true, items: [] }; }
      list.items.push({ text: ol[1], sub: [] });
    } else if (ul) {
      const indented = ul[1].length >= 2;
      if (indented && list && list.items.length) {
        list.items[list.items.length - 1].sub.push(ul[2]);
      } else {
        flushPara();
        if (!list || list.ordered) { flushList(); list = { ordered: false, items: [] }; }
        list.items.push({ text: ul[2], sub: [] });
      }
    } else if (heading) {
      flushPara(); flushList();
      blocks.push(<p key={key++} className="font-semibold">{inline(heading[1])}</p>);
    } else {
      if (list) flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className="space-y-2">{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}
