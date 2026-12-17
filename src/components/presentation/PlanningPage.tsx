import { useMemo, useState } from "react";
import { format, isToday, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Grid3x3, CalendarDays, Rocket, ChevronLeft, ChevronRight, Clock, Presentation as PresentationIcon, ArrowLeft, CheckCircle2, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import PresentationView, {
  InstagramPreview,
  type Block,
  type Post,
  type PostMediaRow,
  type PresentationData,
} from "./PresentationView";
import FeedTypeBadge from "./FeedTypeBadge";
import { getFeedItems, getPostMediaItems, type FeedItem, type FeedItemType } from "./mediaUtils";
import { DEFAULT_THEME, themeVars } from "./theme";
import { ReviewBox, StatusChip, latestStatus, useFeedback, type ReviewScope } from "./Feedback";

type Tab = "instagram" | "story" | "preview";

const isStory = (p: Post) => /story|stories/i.test(p.format_type || "");

function scheduledAt(p: Post): Date | null {
  if (!p.publish_date) return null;
  const d = parseISO(`${p.publish_date}T${(p.publish_time || "00:00:00").slice(0, 8)}`);
  return isNaN(d.getTime()) ? null : d;
}

// "Agendado" = post com data/hora ainda no futuro (ainda não foi ao ar).
const isScheduled = (p: Post) => {
  const d = scheduledAt(p);
  return !!d && d.getTime() > Date.now();
};

function Cover({ post, media }: { post: Post; media: PostMediaRow[] }) {
  const first = getPostMediaItems(post, media)[0];
  if (!first) return <div className="absolute inset-0 bg-[color:color-mix(in_srgb,var(--pres-fg)_8%,var(--pres-bg))]" />;
  if (first.media_type === "video") {
    return <video src={first.media_url} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />;
  }
  return <img src={first.media_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />;
}

function ScheduledTag() {
  return (
    <span className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-full bg-neutral-900/90 text-white text-[11px] font-semibold px-2 py-0.5">
      <Clock className="h-3 w-3" /> Agendado
    </span>
  );
}

export default function PlanningPage({
  pres,
  blocks,
  posts,
  postMedia = [],
  subtitle,
  review,
}: {
  pres: PresentationData;
  blocks: Block[];
  posts: Post[];
  postMedia?: PostMediaRow[];
  subtitle?: string;
  /** Quando presente, o cliente logado pode aprovar/comentar cada post e a apresentação. */
  review?: ReviewScope | null;
}) {
  const fb = useFeedback(review);
  const [tab, setTab] = useState<Tab>("instagram");
  const [open, setOpen] = useState<Post | null>(null);
  const [mediaIdx, setMediaIdx] = useState(0);
  const [deck, setDeck] = useState(false);
  const [slidePost, setSlidePost] = useState<FeedItem | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  const profile = useMemo(() => {
    const b = blocks.filter((x) => x.block_type === "instagram_preview").sort((a, c) => a.position - c.position)[0];
    return (b?.data || {}) as any;
  }, [blocks]);

  const sorted = useMemo(() => [...posts].sort((a, b) => a.position - b.position), [posts]);
  const feed = useMemo(() => sorted.filter((p) => !isStory(p)), [sorted]);
  const stories = useMemo(() => sorted.filter(isStory), [sorted]);

  const storyDays = useMemo(() => {
    const map = new Map<string, Post[]>();
    for (const s of stories) {
      const k = s.publish_date || "sem-data";
      map.set(k, [...(map.get(k) || []), s]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === "sem-data" ? 1 : b === "sem-data" ? -1 : a.localeCompare(b)));
  }, [stories]);

  // Feed montado pela equipe no bloco "Preview Instagram" (com fotos de carrossel).
  // Se ainda não foi montado, cai pros posts do planejamento.
  const assembledFeed = useMemo(() => getFeedItems(profile).filter((i) => !!i.url), [profile]);

  // Sequência de publicações: por data/hora (sem data vai pro fim), mantendo a ordem do planejamento.
  const upcoming = useMemo(() => {
    const list = [...sorted].sort((a, b) => {
      const da = scheduledAt(a)?.getTime() ?? Infinity;
      const db = scheduledAt(b)?.getTime() ?? Infinity;
      return da - db || a.position - b.position;
    });
    return list;
  }, [sorted]);
  const nextPost = upcoming.find(isScheduled) || null;

  // Status do planejamento = retorno mais recente da apresentação inteira; sem ele, vale "aprovado" se todos os posts estão aprovados.
  const overallStatus = latestStatus(fb.rows, null);
  const allPostsApproved = upcoming.length > 0 && upcoming.every((p) => latestStatus(fb.rows, p.id) === "aprovado");
  const planningStatus = overallStatus ?? (allPostsApproved ? "aprovado" : null);
  const planningApproved = planningStatus === "aprovado";
  const approvedAt = useMemo(() => {
    if (!planningApproved) return "";
    const rows = fb.rows.filter((r) => r.author_role === "cliente" && r.status === "aprovado");
    const last = rows[rows.length - 1];
    return last ? format(new Date(last.created_at), "dd/MM/yyyy", { locale: ptBR }) : "";
  }, [planningApproved, fb.rows]);

  const username = String(profile.username || "").replace(/^@/, "") || (pres.hero_title || "perfil").toLowerCase();
  const displayName = profile.display_name || pres.hero_title || "";
  const initials = (displayName || username).split(/\s+/).map((w: string) => w[0]).join("").slice(0, 2).toUpperCase();
  const title = pres.hero_title?.trim() || "Planejamento";

  const typeOf = (p: Post): FeedItemType => {
    const m = getPostMediaItems(p, postMedia);
    if (m.length > 1) return "carousel";
    return m[0]?.media_type === "video" ? "video" : "photo";
  };

  const previewData = {
    layout: "full_profile",
    username: profile.username || `@${username}`,
    display_name: displayName,
    bio: profile.bio,
    avatar_url: profile.avatar_url || pres.client_logo_url,
    posts_count: profile.posts_count,
    followers_count: profile.followers_count,
    following_count: profile.following_count,
    highlights: profile.highlights || [],
    items: assembledFeed.length > 0
      ? assembledFeed
      : feed.map((p) => {
          const m = getPostMediaItems(p, postMedia);
          return { url: m[0]?.media_url || "", type: typeOf(p) };
        }),
  };

  function openPost(p: Post) {
    setMediaIdx(0);
    setOpen(p);
  }

  if (deck) {
    return (
      <div>
        <button
          onClick={() => setDeck(false)}
          className="fixed top-4 left-4 z-[110] inline-flex items-center gap-1.5 rounded-full bg-black/70 text-white text-sm px-3.5 py-2 hover:bg-black/85"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </button>
        <PresentationView pres={pres} blocks={blocks} posts={posts} postMedia={postMedia} />
      </div>
    );
  }

  const openMedia = open ? getPostMediaItems(open, postMedia) : [];
  const openList = open && isStory(open) ? stories : feed;
  const openPos = open ? openList.findIndex((p) => p.id === open.id) + 1 : 0;
  const when = open ? scheduledAt(open) : null;

  // Story só aparece pro cliente quando há stories planejados.
  const tabs: { id: Tab; label: string }[] = [
    { id: "instagram", label: "Instagram" },
    ...(stories.length > 0 ? [{ id: "story" as Tab, label: "Story" }] : []),
    { id: "preview", label: "Preview" },
  ];

  return (
    <div style={{ ...themeVars(DEFAULT_THEME), background: "var(--pres-bg)", color: "var(--pres-fg)", fontFamily: "var(--pres-font)" }} className="min-h-screen">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{title}</h1>
            {subtitle && <p className="text-sm opacity-60 mt-1">{subtitle}</p>}
          </div>
          <button
            onClick={() => setDeck(true)}
            className="hidden md:inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold shrink-0"
            style={{ background: "var(--pres-accent)", color: "var(--pres-invert-fg)" }}
          >
            <PresentationIcon className="h-4 w-4" /> Modo apresentação
          </button>
        </div>

        {review && (
          <div className="mt-6 rounded-2xl bg-white border border-black/[0.07] p-4 sm:p-5 shadow-[0_1px_2px_rgba(20,20,20,0.04)]">
            {planningStatus && planningStatus !== "aprovado" && (
              <div className={cn("mb-4 flex items-center gap-3 rounded-xl border px-4 py-3", planningStatus === "reprovado" ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
                <MessageSquare className="h-6 w-6 shrink-0" />
                <div>
                  <p className="font-bold leading-tight">{planningStatus === "reprovado" ? "Planejamento reprovado" : "Ajustes pedidos no planejamento"}</p>
                  <p className="text-xs opacity-80">A equipe da Lema vai revisar e enviar uma nova versão.</p>
                </div>
              </div>
            )}
            {planningApproved && (
              <div className="mb-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-bold leading-tight">Planejamento aprovado</p>
                  <p className="text-xs opacity-80">Você já aprovou este planejamento{approvedAt ? ` em ${approvedAt}` : ""}. Obrigado! A equipe da Lema já foi avisada.</p>
                </div>
              </div>
            )}
            <div className="grid gap-5 md:grid-cols-[1fr_1.2fr] md:items-start">
              <div>
                <h2 className="font-extrabold text-lg tracking-tight">Sua aprovação</h2>
                <p className="text-sm opacity-65 mt-1">
                  Abra cada post para aprovar, pedir ajustes ou comentar. Ou avalie a apresentação inteira aqui.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="opacity-60">Posts:</span>
                  <span>{upcoming.filter((p) => latestStatus(fb.rows, p.id) === "aprovado").length} aprovados</span>
                  <span>· {upcoming.filter((p) => latestStatus(fb.rows, p.id) === "ajustes" || latestStatus(fb.rows, p.id) === "reprovado").length} com ajustes</span>
                  <span>· {upcoming.filter((p) => !latestStatus(fb.rows, p.id)).length} sem retorno</span>
                </div>
              </div>
              <ReviewBox rows={fb.rows} previous={fb.previous} postId={null} role="cliente" sending={fb.sending} onSubmit={(pid, st, c) => fb.submit(pid, st, c, "cliente")} label="Apresentação inteira" />
            </div>
          </div>
        )}

        <div className="mt-5 inline-flex rounded-xl bg-white p-1 shadow-sm border border-black/5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn("px-5 py-2 rounded-lg text-sm font-semibold transition-colors", tab === t.id ? "text-white" : "opacity-60 hover:opacity-100")}
              style={tab === t.id ? { background: "var(--pres-accent)" } : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "instagram" && (
          <>
            <div className="mt-8 rounded-2xl bg-white border border-black/5 shadow-sm px-4 py-5 sm:px-8 sm:py-7" style={{ color: "#141414" }}>
              <div className="flex items-start gap-4 sm:gap-12">
                <div className="shrink-0 rounded-full p-[3px]" style={{ background: "linear-gradient(45deg,#f9ce34,#ee2a7b,#6228d7)" }}>
                  <div className="rounded-full bg-white p-[3px]">
                    {(profile.avatar_url || pres.client_logo_url) ? (
                      <img src={profile.avatar_url || pres.client_logo_url} alt="" className="h-[72px] w-[72px] sm:h-32 sm:w-32 rounded-full object-cover" />
                    ) : (
                      <div className="h-[72px] w-[72px] sm:h-32 sm:w-32 rounded-full grid place-items-center text-white text-xl font-bold" style={{ background: "linear-gradient(135deg, var(--pres-accent), #e8795a)" }}>
                        {initials}
                      </div>
                    )}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="text-lg sm:text-xl font-semibold truncate">{username}</span>
                    <span className="rounded-lg bg-[#0095f6] px-4 py-1.5 text-sm font-semibold text-white">Seguir</span>
                    <span className="hidden sm:inline rounded-lg bg-neutral-100 px-4 py-1.5 text-sm font-semibold">Mensagem</span>
                  </div>
                  <div className="hidden sm:flex gap-8 mt-5 text-[15px]">
                    <span><b>{profile.posts_count ?? feed.length}</b> publicações</span>
                    <span><b>{profile.followers_count ?? "—"}</b> seguidores</span>
                    <span><b>{profile.following_count ?? "—"}</b> seguindo</span>
                  </div>
                  <div className="hidden sm:block mt-4 text-sm leading-snug">
                    {displayName && <div className="font-semibold">{displayName}</div>}
                    {profile.bio && <div className="whitespace-pre-line">{profile.bio}</div>}
                    {profile.website && <div className="font-semibold text-[#00376b] truncate">{String(profile.website).replace(/^https?:\/\//, "")}</div>}
                  </div>
                </div>
              </div>

              <div className="sm:hidden mt-3 text-sm leading-snug">
                {displayName && <div className="font-semibold">{displayName}</div>}
                {profile.bio && <div className="whitespace-pre-line">{profile.bio}</div>}
                {profile.website && <div className="font-semibold text-[#00376b] truncate">{String(profile.website).replace(/^https?:\/\//, "")}</div>}
              </div>
              <div className="sm:hidden mt-4 grid grid-cols-3 gap-2 border-t border-black/10 pt-3 text-center text-sm">
                <div><div className="font-semibold">{profile.posts_count ?? feed.length}</div><div className="text-xs opacity-70">publicações</div></div>
                <div><div className="font-semibold">{profile.followers_count ?? "—"}</div><div className="text-xs opacity-70">seguidores</div></div>
                <div><div className="font-semibold">{profile.following_count ?? "—"}</div><div className="text-xs opacity-70">seguindo</div></div>
              </div>

              {Array.isArray(profile.highlights) && profile.highlights.length > 0 && (
                <div className="mt-5 flex gap-5 overflow-x-auto pb-1">
                  {profile.highlights.map((h: any) => (
                    <div key={h.id} className="shrink-0 w-[68px] sm:w-20 text-center">
                      <div className="mx-auto h-[62px] w-[62px] sm:h-[74px] sm:w-[74px] rounded-full border border-black/15 p-[3px]">
                        {h.cover_url ? <img src={h.cover_url} alt="" className="h-full w-full rounded-full object-cover" /> : <div className="h-full w-full rounded-full bg-neutral-100" />}
                      </div>
                      <div className="mt-1 text-xs truncate">{h.title}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-5 -mx-4 sm:-mx-8 flex justify-center border-t border-black/10">
                <div className="flex items-center gap-2 border-t border-black -mt-px px-6 py-3 text-xs font-semibold tracking-widest uppercase">
                  <Grid3x3 className="h-3.5 w-3.5" /> Publicações
                </div>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="sr-only">Feed</h2>
                <span className="text-xs opacity-60 hidden sm:block">Clique num carrossel para ver todas as fotos</span>
              </div>
              {assembledFeed.length > 0 ? (
                <div className="grid grid-cols-3 gap-0.5 rounded-xl overflow-hidden border border-black/5">
                  {assembledFeed.map((it, i) => {
                    const hasSlides = it.type === "carousel" && (it.slides?.length || 0) > 0;
                    return (
                      <button
                        key={i}
                        onClick={() => { if (hasSlides) { setSlideIdx(0); setSlidePost(it); } }}
                        className={cn("relative aspect-square block overflow-hidden group", !hasSlides && "cursor-default")}
                      >
                        {it.type === "video" ? (
                          <video src={it.url} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />
                        ) : (
                          <img src={it.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                        )}
                        <FeedTypeBadge type={it.type} className="top-2 right-2" />
                        {hasSlides && <span className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />}
                      </button>
                    );
                  })}
                </div>
              ) : feed.length === 0 ? (
                <div className="rounded-xl border border-dashed border-black/15 py-16 text-center text-sm opacity-60">
                  Nenhum post planejado ainda.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-0.5 rounded-xl overflow-hidden border border-black/5">
                  {feed.map((p) => (
                    <button key={p.id} onClick={() => openPost(p)} className="relative aspect-square block overflow-hidden group">
                      <Cover post={p} media={postMedia} />
                      {isScheduled(p) && <ScheduledTag />}
                      <FeedTypeBadge type={typeOf(p)} className="top-2 right-2" />
                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === "story" && stories.length > 0 && (
          <div className="mt-6">
            <p className="text-sm opacity-60 max-w-xl">
              Registro diário dos stories — um grupo por dia, na ordem em que vão ao ar.
            </p>
            {storyDays.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-black/15 py-16 text-center text-sm opacity-60">
                Nenhum story planejado ainda.
              </div>
            ) : (
              storyDays.map(([day, list]) => {
                const d = day === "sem-data" ? null : parseISO(day);
                const label = d
                  ? `${format(d, "EEE, d 'de' MMMM", { locale: ptBR })}${isToday(d) ? " · hoje" : ""}`
                  : "Sem data";
                return (
                  <div key={day} className="mt-7">
                    <h3 className="text-xs font-bold tracking-wide uppercase opacity-60 mb-2.5">{label}</h3>
                    <div className="flex flex-wrap gap-2.5">
                      {list.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => openPost(s)}
                          className="relative w-[100px] sm:w-[110px] aspect-[9/16] rounded-xl overflow-hidden border-2 border-neutral-900"
                        >
                          <Cover post={s} media={postMedia} />
                          {isScheduled(s) && <ScheduledTag />}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === "preview" && (
          <div className="mt-6">
            <div className="text-center">
              <h2 className="text-lg font-bold">Como vai ficar no Instagram</h2>
              <p className="text-sm opacity-60">O perfil com os posts planejados, como o cliente vai ver.</p>
            </div>
            <div className="h-[780px] mt-2">
              <InstagramPreview data={previewData} hideHeading />
            </div>
          </div>
        )}

        {upcoming.length > 0 && (
          <section className="mt-12">
            <div className="flex items-end justify-between gap-3 mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">Planejamento de posts</h2>
                <p className="text-sm opacity-60">A sequência das publicações e quando cada uma vai ao ar.</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {upcoming.map((p) => {
                const m = getPostMediaItems(p, postMedia);
                const d = scheduledAt(p);
                const isNext = nextPost?.id === p.id;
                const future = isScheduled(p);
                return (
                  <button
                    key={p.id}
                    onClick={() => openPost(p)}
                    className={cn(
                      "relative flex gap-4 rounded-2xl p-3.5 text-left transition-shadow hover:shadow-md",
                      isNext ? "bg-white border-2 shadow-md" : "bg-white border border-black/[0.07]",
                      !future && "opacity-80",
                    )}
                    style={isNext ? { borderColor: "var(--pres-accent)" } : undefined}
                  >
                    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-black/5">
                      <Cover post={p} media={postMedia} />
                      {m.length > 1 && <FeedTypeBadge type="carousel" className="top-1.5 right-1.5" />}
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isNext && (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{ background: "var(--pres-accent)" }}>
                            <Rocket className="h-3 w-3" /> Próxima
                          </span>
                        )}
                        {review && <StatusChip status={latestStatus(fb.rows, p.id)} />}
                        {p.format_type && (
                          <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: "color-mix(in srgb, var(--pres-accent) 12%, white)", color: "var(--pres-accent)" }}>
                            {p.format_type}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 font-bold leading-snug line-clamp-2">{p.title?.trim() || "Post"}</div>
                      <div className="mt-auto pt-2 flex items-center gap-1.5 text-xs font-semibold opacity-75">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {d ? `${format(d, "EEE, d 'de' MMM", { locale: ptBR })}${p.publish_time ? ` · ${format(d, "HH:mm")}` : ""}` : "Data a definir"}
                        {d && !future && <span className="ml-1 opacity-60">· publicado</span>}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <Dialog open={!!slidePost} onOpenChange={(v) => !v && setSlidePost(null)}>
        <DialogContent className="max-w-lg p-0 overflow-hidden border-0 [&>button]:hidden bg-neutral-900">
          <DialogTitle className="sr-only">Carrossel</DialogTitle>
          {slidePost && (() => {
            const urls = [slidePost.url, ...(slidePost.slides || [])];
            return (
              <div className="relative flex items-center justify-center">
                <img src={urls[slideIdx]} alt="" className="max-h-[85vh] w-full object-contain" />
                {urls.length > 1 && (
                  <>
                    <button onClick={() => setSlideIdx((i) => Math.max(0, i - 1))} disabled={slideIdx === 0} className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 grid place-items-center disabled:opacity-30" aria-label="Anterior">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button onClick={() => setSlideIdx((i) => Math.min(urls.length - 1, i + 1))} disabled={slideIdx >= urls.length - 1} className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 grid place-items-center disabled:opacity-30" aria-label="Próxima">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 text-white text-xs px-2.5 py-0.5 tabular-nums">{slideIdx + 1} / {urls.length}</span>
                  </>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden gap-0 border-0 [&>button]:hidden">
          <DialogTitle className="sr-only">Post planejado</DialogTitle>
          {open && (
            <div className="grid md:grid-cols-[1.25fr_1fr] max-h-[88vh]" style={{ color: "#141414" }}>
              <div className="relative bg-neutral-900 min-h-[300px] md:min-h-[520px] flex items-center justify-center">
                {openMedia[mediaIdx]?.media_type === "video" ? (
                  <video key={openMedia[mediaIdx].id} src={openMedia[mediaIdx].media_url} controls playsInline className="max-h-[88vh] w-full object-contain" />
                ) : openMedia[mediaIdx] ? (
                  <img src={openMedia[mediaIdx].media_url} alt="" className="max-h-[88vh] w-full object-contain" />
                ) : null}
                {isScheduled(open) && <ScheduledTag />}
                {openMedia.length > 1 && (
                  <>
                    <button
                      onClick={() => setMediaIdx((i) => Math.max(0, i - 1))}
                      disabled={mediaIdx === 0}
                      className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 grid place-items-center disabled:opacity-30"
                      aria-label="Anterior"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      onClick={() => setMediaIdx((i) => Math.min(openMedia.length - 1, i + 1))}
                      disabled={mediaIdx >= openMedia.length - 1}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/85 grid place-items-center disabled:opacity-30"
                      aria-label="Próxima"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 text-white text-xs px-2.5 py-0.5 tabular-nums">
                      {mediaIdx + 1} / {openMedia.length}
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-col p-6 bg-white overflow-y-auto">
                <div className="flex items-center gap-3">
                  {profile.avatar_url ? (
                    <img src={profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" />
                  ) : (
                    <div className="h-10 w-10 rounded-full bg-[#eeeae2]" />
                  )}
                  <div>
                    <div className="font-bold text-sm">{username}</div>
                    <div className="text-xs opacity-60">
                      {isStory(open) ? "Story" : "Feed"} · {openPos} de {openList.length} posts
                    </div>
                  </div>
                </div>
                <div className="mt-5 text-[11px] font-bold tracking-wide uppercase opacity-55">Legenda</div>
                <p className="mt-1.5 text-[15px] leading-relaxed whitespace-pre-line">
                  {open.copy?.trim() || <span className="opacity-50">Sem legenda ainda.</span>}
                </p>
                {review && (
                  <div className="mt-5 border-t border-black/10 pt-4">
                    <ReviewBox rows={fb.rows} previous={fb.previous} postId={open.id} role="cliente" sending={fb.sending} onSubmit={(pid, st, c) => fb.submit(pid, st, c, "cliente")} label="Aprovação deste post" />
                  </div>
                )}
                <div className="mt-auto pt-6">
                  {when && (
                    <div className="border-t border-black/10 pt-4">
                      <div className="text-[11px] font-bold tracking-wide uppercase opacity-55">
                        {isScheduled(open) ? "Agendado para" : "Publicado em"}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-sm font-semibold">
                        <CalendarDays className="h-4 w-4 opacity-60" />
                        {format(when, "EEE, d 'de' MMMM", { locale: ptBR })}
                        {open.publish_time ? ` · ${format(when, "HH:mm")}` : ""}
                      </div>
                    </div>
                  )}
                  <button
                    onClick={() => setOpen(null)}
                    className="mt-4 w-full rounded-lg py-2.5 text-sm font-semibold text-white"
                    style={{ background: "var(--pres-accent, #1B1BC7)" }}
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
