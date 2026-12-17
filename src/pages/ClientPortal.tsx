import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext, type CarouselApi } from "@/components/ui/carousel";
import { cn } from "@/lib/utils";
import * as Icons from "lucide-react";
import { Presentation as PresentationIcon, ChevronDown, Building2, ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { format } from "date-fns";
import PlanningPage from "@/components/presentation/PlanningPage";
import { getFeedItems } from "@/components/presentation/mediaUtils";
import type { PresentationData, Block, Post, PostMediaRow } from "@/components/presentation/PresentationView";
import { ptBR } from "date-fns/locale";

type Snapshot = { pres: PresentationData; blocks: Block[]; posts: Post[]; postMedia: PostMediaRow[] };

type VersionRow = {
  id: string;
  presentation_id: string;
  name: string;
  created_at: string;
  slug: string;
  hero_title: string | null;
  client_logo_url: string | null;
  projectName: string;
};

type Banner = { id: string; image_url: string; image_mobile_url: string | null; title: string | null; link_url: string | null };
type About = { title: string | null; body: string | null; image_url: string | null; image_mobile_url: string | null; cta_label: string | null; cta_url: string | null; active: boolean };
type ServiceItem = { id: string; title: string; description: string | null; icon: string | null };

const VISIBLE_ROWS = 3;

export default function ClientPortal() {
  const { user } = useAuth();

  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [companiesReady, setCompaniesReady] = useState(false);

  const [banners, setBanners] = useState<Banner[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);

  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedVersionId = searchParams.get("v");
  const setSelectedVersionId = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("v", id); else next.delete("v");
    setSearchParams(next);
  };
  const [about, setAbout] = useState<About | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [postCount, setPostCount] = useState<number | null>(null);
  // versões com a apresentação inteira aprovada pelo cliente (post_id nulo) + posts aprovados por versão
  const [overallByVersion, setOverallByVersion] = useState<Record<string, string>>({});
  const [approvedPostsByVersion, setApprovedPostsByVersion] = useState<Record<string, number>>({});
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);

  // Empresas do cliente + conteúdo global (banners/serviços)
  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: access } = await supabase.from("user_company_access").select("company_id").eq("user_id", user.id);
      const companyIds = Array.from(new Set((access || []).map((a: any) => a.company_id)));
      if (companyIds.length > 0) {
        const { data: companiesData } = await supabase.from("companies").select("id, name").in("id", companyIds);
        const list = (companiesData || []) as { id: string; name: string }[];
        setCompanies(list);
        setCompanyId(list[0]?.id ?? null);
      }
      setCompaniesReady(true);

      const [{ data: bannersData }, { data: servicesData }, { data: aboutData }] = await Promise.all([
        supabase.from("portal_banners").select("id, image_url, image_mobile_url, title, link_url").eq("active", true).order("position"),
        supabase.from("portal_services").select("id, title, description, icon").eq("active", true).order("position"),
        supabase.from("portal_about").select("title, body, image_url, image_mobile_url, cta_label, cta_url, active").maybeSingle(),
      ]);
      setAbout((aboutData as About | null) || null);
      setBanners(((bannersData || []) as Banner[]).filter((b) => b.image_url));
      setServices((servicesData || []) as ServiceItem[]);
    })();
  }, [user]);

  // Publicações da empresa selecionada
  useEffect(() => {
    if (!companyId) {
      setVersions([]);
      // Enquanto as empresas não carregam, continua "carregando" (sem piscar "nenhuma apresentação").
      setLoadingVersions(!companiesReady);
      return;
    }
    (async () => {
      setLoadingVersions(true);
      setShowAllVersions(false);

      const { data: projectsData } = await supabase.from("projects").select("id, name").eq("company_id", companyId);
      const projects = (projectsData || []) as { id: string; name: string }[];
      const projectIds = projects.map((p) => p.id);
      if (projectIds.length === 0) {
        setVersions([]);
        setLoadingVersions(false);
        return;
      }
      const projectNameMap = new Map(projects.map((p) => [p.id, p.name]));

      const { data: presData } = await supabase
        .from("project_presentations")
        .select("id, project_id, slug, hero_title, client_logo_url")
        .in("project_id", projectIds)
        .eq("status", "publicado")
        .eq("released", true);
      const presentations = (presData || []) as { id: string; project_id: string; slug: string; hero_title: string | null; client_logo_url: string | null }[];
      const presentationIds = presentations.map((p) => p.id);
      if (presentationIds.length === 0) {
        setVersions([]);
        setLoadingVersions(false);
        return;
      }
      const presMap = new Map(presentations.map((p) => [p.id, p]));

      const { data: versionsData } = await supabase
        .from("presentation_versions")
        .select("id, name, created_at, presentation_id")
        .in("presentation_id", presentationIds)
        .eq("visible_to_client", true)
        .order("created_at", { ascending: false });

      const list: VersionRow[] = ((versionsData || []) as any[])
        .map((v) => {
          const pres = presMap.get(v.presentation_id);
          if (!pres) return null;
          return {
            id: v.id,
            presentation_id: v.presentation_id,
            name: v.name,
            created_at: v.created_at,
            slug: pres.slug,
            hero_title: pres.hero_title,
            client_logo_url: pres.client_logo_url,
            projectName: projectNameMap.get(pres.project_id) || "Projeto",
          };
        })
        .filter((v): v is VersionRow => v !== null);
      setVersions(list);
      setLoadingVersions(false);
    })();
  }, [companyId, companiesReady]);

  // Capa da última apresentação (primeiras imagens do feed montado).
  const featuredId = versions[0]?.id ?? null;
  useEffect(() => {
    setCover(null);
    setPostCount(null);
    if (!featuredId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("presentation_versions").select("snapshot").eq("id", featuredId).maybeSingle();
      if (cancelled) return;
      const snap = data?.snapshot as unknown as Snapshot | undefined;
      const ig = snap?.blocks?.find((b: any) => b.block_type === "instagram_preview");
      const first = ig ? getFeedItems(ig.data).find((i) => i.type !== "video" && i.url) : null;
      setCover(first?.url || null);
      setPostCount(snap?.posts?.length ?? null);
    })();
    return () => { cancelled = true; };
  }, [featuredId]);

  useEffect(() => {
    if (!selectedVersionId) {
      setSnapshot(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingSnapshot(true);
      const { data } = await supabase.from("presentation_versions").select("snapshot").eq("id", selectedVersionId).maybeSingle();
      if (cancelled) return;
      setSnapshot((data?.snapshot as unknown as Snapshot) || null);
      setLoadingSnapshot(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedVersionId]);

  const featured = versions[0] || null;

  useEffect(() => {
    const ids = versions.map((v) => v.id);
    if (ids.length === 0) return;
    (async () => {
      const { data } = await supabase
        .from("presentation_feedback" as any)
        .select("version_id, post_id, status, author_role, created_at")
        .in("version_id", ids)
        .eq("author_role", "cliente")
        .order("created_at", { ascending: true });
      const overall = new Map<string, string | null>();
      const posts = new Map<string, Map<string, string | null>>();
      ((data || []) as any[]).forEach((r) => {
        if (!r.status) return;
        if (!r.post_id) overall.set(r.version_id, r.status);
        else {
          if (!posts.has(r.version_id)) posts.set(r.version_id, new Map());
          posts.get(r.version_id)!.set(r.post_id, r.status);
        }
      });
      setOverallByVersion(Object.fromEntries([...overall].filter(([, st]) => !!st).map(([id, st]) => [id, st as string])));
      const counts: Record<string, number> = {};
      posts.forEach((m, id) => { counts[id] = [...m.values()].filter((st) => st === "aprovado").length; });
      setApprovedPostsByVersion(counts);
    })();
  }, [versions, selectedVersionId]);
  // Status atual da versão: retorno mais recente da apresentação inteira; sem ele, "aprovado" se todos os posts foram aprovados.
  const statusOf = (id: string, total?: number | null): string | null =>
    overallByVersion[id] ?? (total && total > 0 && (approvedPostsByVersion[id] || 0) >= total ? "aprovado" : null);
  const statusChip = (st: string | null) => {
    if (!st) return null;
    const map: Record<string, [string, string]> = {
      aprovado: ["Aprovado", "bg-emerald-100 text-emerald-800"],
      ajustes: ["Ajustes pedidos", "bg-amber-100 text-amber-800"],
      reprovado: ["Reprovado", "bg-red-100 text-red-800"],
    };
    const m = map[st];
    if (!m) return null;
    return (
      <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold", m[1])}>
        {st === "aprovado" && <CheckCircle2 className="h-3 w-3" />} {m[0]}
      </span>
    );
  };
  const older = useMemo(() => versions.slice(1), [versions]);
  const olderVisible = showAllVersions ? older : older.slice(0, VISIBLE_ROWS);
  const fmt = (d: string) => format(new Date(d), "d 'de' MMM 'de' yyyy", { locale: ptBR });
  const openedVersion = selectedVersionId ? versions.find((v) => v.id === selectedVersionId) || null : null;

  const companySelect = companies.length > 1 && (
    <div className="flex items-center gap-2">
      <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
      <Select value={companyId ?? undefined} onValueChange={setCompanyId}>
        <SelectTrigger className="w-full max-w-xs">
          <SelectValue placeholder="Selecione a empresa" />
        </SelectTrigger>
        <SelectContent>
          {companies.map((c) => (
            <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  // ---- Apresentação aberta ----
  if (selectedVersionId) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" className="gap-1.5 -ml-2" onClick={() => setSelectedVersionId(null)}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Button>
          {versions.length > 1 && (
            <Select value={selectedVersionId} onValueChange={setSelectedVersionId}>
              <SelectTrigger className="w-full max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {versions.map((v, i) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.projectName} — {v.name}{i === 0 ? " (mais recente)" : ""} · {format(new Date(v.created_at), "d MMM", { locale: ptBR })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {loadingVersions || loadingSnapshot || !snapshot ? (
          <div className="text-center py-16 text-muted-foreground">Carregando apresentação...</div>
        ) : (
          <div className="-mx-4 sm:-mx-6 overflow-hidden rounded-xl">
            <PlanningPage
              key={selectedVersionId}
              pres={snapshot.pres}
              blocks={snapshot.blocks}
              posts={snapshot.posts}
              postMedia={snapshot.postMedia}
              review={openedVersion ? { presentationId: openedVersion.presentation_id, versionId: selectedVersionId } : null}
            />
          </div>
        )}
      </div>
    );
  }

  // ---- Home do cliente ----
  return (
    <div className="space-y-10">
      {banners.length > 0 && <BannerCarousel banners={banners} />}

      {companySelect}

      {loadingVersions ? (
        <div className="text-center py-16 text-muted-foreground">Carregando...</div>
      ) : !featured ? (
        <div className="text-center py-16 text-muted-foreground">
          <PresentationIcon className="mx-auto h-12 w-12 mb-4 opacity-50" />
          <p>Nenhuma apresentação disponível no momento</p>
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Última apresentação</h2>
            <button
              type="button"
              onClick={() => setSelectedVersionId(featured.id)}
              className="group w-full text-left rounded-2xl border bg-card p-4 sm:p-5 flex items-center gap-4 sm:gap-6 hover:shadow-md hover:border-primary/30 transition"
            >
              <div className="shrink-0 h-24 w-20 sm:h-32 sm:w-28 rounded-xl overflow-hidden bg-muted border flex items-center justify-center">
                {cover ? (
                  <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : featured.client_logo_url ? (
                  <img src={featured.client_logo_url} alt={featured.projectName} className="h-full w-full object-contain p-3" />
                ) : (
                  <PresentationIcon className="h-8 w-8 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">Mais recente</span>
                  {statusChip(statusOf(featured.id, postCount))}
                </div>
                <p className="text-lg sm:text-2xl font-bold leading-tight line-clamp-2">
                  {featured.hero_title?.trim() || featured.name}
                </p>
                <p className="text-sm text-muted-foreground truncate">
                  {featured.projectName}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Lançado em {fmt(featured.created_at)}</span>
                  {postCount != null && postCount > 0 && <span>{postCount} {postCount === 1 ? "post" : "posts"}</span>}
                </div>
              </div>
              <span className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground group-hover:opacity-90">
                Abrir e avaliar <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
              <ArrowRight className="sm:hidden h-5 w-5 shrink-0 text-primary" />
            </button>
          </section>

          {older.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Apresentações anteriores</h2>
              <div className="space-y-2">
                {olderVisible.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => setSelectedVersionId(v.id)}
                    className="w-full flex items-center justify-between gap-3 text-left border rounded-lg px-4 py-3 hover:bg-accent/50 transition-colors"
                  >
                    <span className="font-medium truncate min-w-0 flex-1">{v.projectName} — {v.name}</span>
                    {statusChip(overallByVersion[v.id] ?? null)}
                    <span className="text-sm text-muted-foreground shrink-0 flex items-center gap-2">
                      <span className="hidden sm:inline">{fmt(v.created_at)}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ))}
              </div>
              {older.length > VISIBLE_ROWS && (
                <Button variant="ghost" size="sm" className="gap-1 text-muted-foreground" onClick={() => setShowAllVersions((x) => !x)}>
                  {showAllVersions ? "Ver menos" : `Ver mais (${older.length - VISIBLE_ROWS})`}
                  <ChevronDown className={cn("h-4 w-4 transition-transform", showAllVersions && "rotate-180")} />
                </Button>
              )}
            </section>
          )}
        </>
      )}

      {about && about.active && (about.title || about.body || about.image_url) && (
        <section className={cn("rounded-2xl border overflow-hidden bg-card", about.image_url && "md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
          {about.image_url && (
            <picture>
              {about.image_mobile_url && <source media="(max-width: 639px)" srcSet={about.image_mobile_url} />}
              <img src={about.image_url} alt={about.title || ""} className="w-full h-44 md:h-full md:min-h-[260px] object-cover" loading="lazy" />
            </picture>
          )}
          <div className="p-5 sm:p-8 space-y-3 self-center">
            {about.title && <h2 className="text-xl sm:text-2xl font-bold">{about.title}</h2>}
            {about.body && <p className="text-sm sm:text-base text-muted-foreground whitespace-pre-line">{about.body}</p>}
            {about.cta_url && (
              <Button asChild className="mt-1">
                <a href={about.cta_url} target="_blank" rel="noreferrer">{about.cta_label || "Saiba mais"}</a>
              </Button>
            )}
          </div>
        </section>
      )}

      {services.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Nossos serviços</h2>
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((s) => {
              const Icon = (s.icon && (Icons as any)[s.icon]) || Icons.Sparkles;
              return (
                <div key={s.id} className="rounded-xl border p-5 space-y-2 bg-background">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                  <h3 className="font-semibold">{s.title}</h3>
                  {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function BannerCarousel({ banners }: { banners: Banner[] }) {
  const [api, setApi] = useState<CarouselApi>();
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!api) return;
    setSelected(api.selectedScrollSnap());
    const onSelect = () => setSelected(api.selectedScrollSnap());
    api.on("select", onSelect);
    return () => {
      api.off("select", onSelect);
    };
  }, [api]);

  useEffect(() => {
    if (!api || banners.length < 2) return;
    const id = setInterval(() => {
      api.scrollNext();
    }, 6000);
    return () => clearInterval(id);
  }, [api, banners.length]);

  const Wrapper = ({ banner, children }: { banner: Banner; children: React.ReactNode }) =>
    banner.link_url ? (
      <a href={banner.link_url} target="_blank" rel="noreferrer" className="block">{children}</a>
    ) : (
      <>{children}</>
    );

  return (
    <div className="relative">
      <Carousel setApi={setApi} opts={{ loop: true }} className="w-full">
        <CarouselContent>
          {banners.map((b) => (
            <CarouselItem key={b.id}>
              <Wrapper banner={b}>
                <div className={cn("relative w-full rounded-xl overflow-hidden bg-muted sm:aspect-[4/1]", b.image_mobile_url ? "aspect-square" : "aspect-[16/9]")}>
                  <picture>
                    {b.image_mobile_url && <source media="(max-width: 639px)" srcSet={b.image_mobile_url} />}
                    <img src={b.image_url} alt={b.title || ""} className="w-full h-full object-cover" />
                  </picture>
                  {b.title && (
                    <>
                      <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/75 via-black/40 to-transparent pointer-events-none" />
                      <div className="absolute left-5 right-5 bottom-5 sm:left-8 sm:right-8 sm:bottom-6">
                        <span className="block max-w-[85%] sm:max-w-xl text-lg sm:text-2xl lg:text-3xl font-extrabold leading-snug text-balance text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">{b.title}</span>
                      </div>
                    </>
                  )}
                </div>
              </Wrapper>
            </CarouselItem>
          ))}
        </CarouselContent>
        {banners.length > 1 && (
          <>
            <CarouselPrevious className="left-2" />
            <CarouselNext className="right-2" />
          </>
        )}
      </Carousel>
      {banners.length > 1 && (
        <div className="flex justify-center gap-1.5 mt-3">
          {banners.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => api?.scrollTo(i)}
              className={cn("h-1.5 rounded-full transition-all", i === selected ? "w-4 bg-primary" : "w-1.5 bg-muted-foreground/30")}
              aria-label={`Ir para banner ${i + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
