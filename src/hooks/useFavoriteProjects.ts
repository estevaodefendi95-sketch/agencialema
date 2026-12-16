import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export interface FavoriteProject {
  id: string;
  name: string;
}

const EVENT = "favorite-projects-changed";

// Projetos favoritos do usuário logado. Mudanças disparam um evento de janela
// pra manter a estrela do projeto e a lateral sincronizadas.
export function useFavoriteProjects() {
  const { user } = useAuth();
  const [favorites, setFavorites] = useState<FavoriteProject[]>([]);

  const load = useCallback(async () => {
    if (!user) return setFavorites([]);
    const { data } = await (supabase.from as any)("project_favorites")
      .select("project_id, projects(id, name)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    setFavorites(
      ((data || []) as any[])
        .filter((r) => r.projects)
        .map((r) => ({ id: r.projects.id, name: r.projects.name })),
    );
  }, [user]);

  useEffect(() => {
    load();
    window.addEventListener(EVENT, load);
    return () => window.removeEventListener(EVENT, load);
  }, [load]);

  const isFavorite = (projectId: string) => favorites.some((f) => f.id === projectId);

  const toggle = async (projectId: string) => {
    if (!user) return;
    if (isFavorite(projectId)) {
      await (supabase.from as any)("project_favorites").delete().eq("user_id", user.id).eq("project_id", projectId);
    } else {
      await (supabase.from as any)("project_favorites").insert({ user_id: user.id, project_id: projectId });
    }
    window.dispatchEvent(new Event(EVENT));
  };

  return { favorites, isFavorite, toggle };
}
