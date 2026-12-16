import { useMemo, useState } from "react";
import { format, isToday, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Presentation as PresentationIcon, ArrowLeft } from "lucide-react";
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
import { getPostMediaItems, type FeedItemType } from "./mediaUtils";
import { DEFAULT_THEME, themeVars } from "./theme";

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
}: {
  pres: PresentationData;
  blocks: Block[];
  posts: Post[];
  postMedia?: PostMediaRow[];
  subtitle?: string;
}) {
  const [tab, setTab] = useState<Tab>("instagram");
  const [open, setOpen] = useState<Post | null>(null);
  const [mediaIdx, setMediaIdx] = useState(0);
  const [deck, setDeck] = useState(false);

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
    avatar_url: profile.avatar_url,
    posts_count: profile.posts_count,
    followers_count: profile.followers_count,
    following_count: profile.following_count,
    highlights: profile.highlights || [],
    items: feed.map((p) => {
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

  const tabs: { id: Tab; label: string }[] = [
    { id: "instagram", label: "Instagram" },
    { id: "story", label: "Story" },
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
            <div className="mt-8 flex items-center gap-5">
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt="" className="h-20 w-20 rounded-full object-cover shrink-0" />
              ) : (
                <div
                  className="h-20 w-20 rounded-full shrink-0 grid place-items-center text-white text-xl font-bold"
                  style={{ background: "linear-gradient(135deg, var(--pres-accent), #e8795a)" }}
                >
                  {initials}
                </div>
              )}
              <div className="min-w-0 text-sm">
                <div className="text-lg font-bold">{username}</div>
                <div className="flex flex-wrap gap-x-5 gap-y-0.5 mt-1">
                  <span><b>{profile.posts_count ?? feed.length}</b> publicações</span>
                  {profile.followers_count != null && <span><b>{profile.followers_count}</b> seguidores</span>}
                  {profile.following_count != null && <span><b>{profile.following_count}</b> seguindo</span>}
                </div>
                {displayName && <div className="font-semibold mt-1.5">{displayName}</div>}
                {profile.bio && <div className="whitespace-pre-line opacity-80">{profile.bio}</div>}
              </div>
            </div>

            <div className="mt-6 border-t border-black/10 pt-6">
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="font-bold">Feed</h2>
                <span className="text-xs opacity-60 hidden sm:block">Clique numa foto para ver a legenda e a data</span>
              </div>
              {feed.length === 0 ? (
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

        {tab === "story" && (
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
      </div>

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
