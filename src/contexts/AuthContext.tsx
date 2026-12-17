import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";

type UserRole = "admin" | "editor" | "visualizador" | "cliente" | null;
type UserStatus = "pendente" | "aprovado" | "bloqueado" | null;

interface AuthContextType {
  user: User | null;
  session: Session | null;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  isAdmin: boolean;
  isEditor: boolean;
  isViewer: boolean;
  isClient: boolean;
  canEdit: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<UserRole>(null);
  const [status, setStatus] = useState<UserStatus>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [baseLoading, setLoading] = useState(true);
  // Só considera o login pronto depois de saber o papel do usuário — senão o
  // cliente vê por um instante a tela interna antes de ser levado ao portal.
  const [metaUserId, setMetaUserId] = useState<string | null>(null);

  const fetchUserMeta = async (userId: string) => {
    try {
      await loadUserMeta(userId);
    } finally {
      setMetaUserId(userId);
    }
  };

  const loadUserMeta = async (userId: string) => {
    const { data: profile } = await supabase
      .from("profiles")
      .select("status, avatar_url")
      .eq("id", userId)
      .single();
    setStatus((profile?.status as UserStatus) ?? null);
    setAvatarUrl((profile as any)?.avatar_url ?? null);

    const { data: roleData } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .single();
    setRole((roleData?.role as UserRole) ?? null);

    // Auto-import OAuth avatar (Google/Apple) if profile has none yet
    if (profile && !(profile as any).avatar_url) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      const meta: any = authUser?.user_metadata || {};
      const providerAvatar: string | undefined = meta.avatar_url || meta.picture;
      if (providerAvatar) {
        await supabase
          .from("profiles")
          .update({ avatar_url: providerAvatar } as any)
          .eq("id", userId);
        setAvatarUrl(providerAvatar);
      }
    }
  };

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          setTimeout(() => fetchUserMeta(session.user.id), 0);
        } else {
          setRole(null);
          setStatus(null);
          setMetaUserId(null);
        }
        setLoading(false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchUserMeta(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setRole(null);
    setStatus(null);
    setAvatarUrl(null);
  };

  const loading = baseLoading || (!!user && metaUserId !== user.id);

  const isAdmin = role === "admin";
  const isEditor = role === "editor";
  const isViewer = role === "visualizador";
  const isClient = role === "cliente";
  const canEdit = isAdmin || isEditor;

  return (
    <AuthContext.Provider
      value={{ user, session, role, status, avatarUrl, loading, signIn, signUp, signOut, isAdmin, isEditor, isViewer, isClient, canEdit }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
