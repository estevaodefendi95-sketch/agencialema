import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  LayoutDashboard, Building2, Users, Bell, LogOut, Sun, Moon, Settings, CalendarDays, UserCircle, ChevronRight, CheckSquare, Upload, FileLock2, Star,
} from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppSettings } from "@/hooks/useAppSettings";
import { supabase } from "@/integrations/supabase/client";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { AssigneeAvatar } from "@/components/AssigneeAvatar";
import { cn } from "@/lib/utils";
import { useFavoriteProjects } from "@/hooks/useFavoriteProjects";

const COMPANIES_OPEN_KEY = "sidebar-empresas-open";

type SectionItem = { title: string; url: string; icon: typeof LayoutDashboard };
type Section = { label: string; items: SectionItem[]; defaultOpen: boolean };

const STORAGE_KEY = "sidebar-sections-open";

export function AppSidebar() {
  const { isAdmin, canEdit, signOut, avatarUrl, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { state } = useSidebar();
  const { app_name, logo_url } = useAppSettings();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { favorites } = useFavoriteProjects();

  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [companiesOpen, setCompaniesOpen] = useState(() => {
    try {
      return localStorage.getItem(COMPANIES_OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    supabase.from("companies").select("id, name").order("name").then(({ data }) => {
      setCompanies(data || []);
    });
  }, []);

  const toggleCompaniesOpen = () => {
    setCompaniesOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COMPANIES_OPEN_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  const sections: Section[] = [
    {
      label: "Principal",
      defaultOpen: true,
      items: [
        { title: "Dashboard", url: "/", icon: LayoutDashboard },
        { title: "Minhas Tarefas", url: "/minhas-tarefas", icon: CheckSquare },
        { title: "Calendário", url: "/calendario", icon: CalendarDays },
      ],
    },
    {
      label: "Gestão",
      defaultOpen: false,
      items: [
        { title: "Empresas", url: "/empresas", icon: Building2 },
        ...(canEdit ? [{ title: "Equipe", url: "/equipe", icon: Users }] : []),
      ],
    },
    ...(isAdmin
      ? [{
          label: "Admin",
          defaultOpen: false,
          items: [
            { title: "Usuários", url: "/admin/usuarios", icon: Users },
            { title: "Clientes & Contratos", url: "/admin/clientes", icon: FileLock2 },
            { title: "Configurações", url: "/admin/configuracoes", icon: Settings },
            { title: "Importar do Asana", url: "/admin/importar-asana", icon: Upload },
          ],
        } as Section]
      : []),
    {
      label: "Conta",
      defaultOpen: false,
      items: [
        { title: "Notificações", url: "/notificacoes", icon: Bell },
        { title: "Meu Perfil", url: "/perfil", icon: UserCircle },
      ],
    },
  ];

  const isItemActive = (url: string) =>
    url === "/" ? location.pathname === "/" : location.pathname.startsWith(url);

  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => {
    let stored: Record<string, boolean> = {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) stored = JSON.parse(raw);
    } catch {}
    const initial: Record<string, boolean> = {};
    for (const s of sections) {
      initial[s.label] = stored[s.label] ?? s.defaultOpen;
    }
    return initial;
  });

  // Auto-abrir seção da rota ativa
  useEffect(() => {
    setOpenMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const s of sections) {
        if (s.items.some((i) => isItemActive(i.url)) && !next[s.label]) {
          next[s.label] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, isAdmin]);

  const handleOpenChange = (label: string, open: boolean) => {
    setOpenMap((prev) => {
      const next = { ...prev, [label]: open };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const renderMenu = (items: SectionItem[]) => (
    <SidebarMenu>
      {items.map((item) => {
        const isProfile = item.url === "/perfil";
        const isCompanies = item.url === "/empresas";

        if (isCompanies) {
          return (
            <SidebarMenuItem key={item.title}>
              <div className="flex items-center gap-0.5">
                <SidebarMenuButton asChild className="flex-1">
                  <NavLink
                    to={item.url}
                    end
                    className="hover:bg-sidebar-accent/50"
                    activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
                  >
                    <item.icon className="mr-2 h-4 w-4" />
                    {!collapsed && <span>{item.title}</span>}
                  </NavLink>
                </SidebarMenuButton>
                {!collapsed && companies.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleCompaniesOpen}
                    className="shrink-0 p-1.5 rounded-md hover:bg-sidebar-accent/50 text-muted-foreground hover:text-foreground transition-colors"
                    title={companiesOpen ? "Recolher empresas" : "Expandir empresas"}
                  >
                    <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", companiesOpen && "rotate-90")} />
                  </button>
                )}
              </div>
              {!collapsed && companiesOpen && companies.length > 0 && (
                <SidebarMenuSub>
                  {companies.map((c) => (
                    <SidebarMenuSubItem key={c.id}>
                      <SidebarMenuSubButton asChild>
                        <NavLink
                          to={`/empresas/${c.id}`}
                          className="hover:bg-sidebar-accent/50"
                          activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
                        >
                          <span className="truncate">{c.name}</span>
                        </NavLink>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              )}
            </SidebarMenuItem>
          );
        }

        return (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton asChild>
              <NavLink
                to={item.url}
                end={item.url === "/"}
                className="hover:bg-sidebar-accent/50"
                activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
              >
                {isProfile ? (
                  <AssigneeAvatar
                    url={avatarUrl}
                    name={user?.email || "Eu"}
                    className="mr-2 h-4 w-4"
                  />
                ) : (
                  <item.icon className="mr-2 h-4 w-4" />
                )}
                {!collapsed && <span>{item.title}</span>}
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className={cn("flex flex-row items-center border-b border-sidebar-border", collapsed ? "h-14 px-2 justify-center" : "h-[72px] px-4")}>
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={cn(
              "flex items-center justify-center shrink-0 overflow-hidden rounded-full bg-white border border-border shadow-sm",
              collapsed ? "h-9 w-9" : "h-12 w-12",
            )}
          >
            {logo_url ? (
              <img src={logo_url} alt="Logo" className="h-full w-full object-cover" />
            ) : (
              <LayoutDashboard className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
          {!collapsed && <span className="font-bold text-lg leading-tight truncate">{app_name}</span>}
        </div>
      </SidebarHeader>
      <SidebarContent>
        {!collapsed && favorites.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-xs uppercase tracking-wider text-muted-foreground">Favoritos</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {favorites.map((f) => (
                  <SidebarMenuItem key={f.id}>
                    <SidebarMenuButton asChild>
                      <NavLink
                        to={`/projetos/${f.id}`}
                        className="hover:bg-sidebar-accent/50"
                        activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
                      >
                        <Star className="mr-2 h-4 w-4 fill-yellow-400 text-yellow-400" />
                        <span className="truncate">{f.name}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {sections.map((section) => {
          // Modo colapsado: sem agrupamento visual, só ícones
          if (collapsed) {
            return (
              <SidebarGroup key={section.label}>
                <SidebarGroupContent>{renderMenu(section.items)}</SidebarGroupContent>
              </SidebarGroup>
            );
          }

          const open = openMap[section.label] ?? section.defaultOpen;
          return (
            <Collapsible
              key={section.label}
              open={open}
              onOpenChange={(o) => handleOpenChange(section.label, o)}
            >
              <SidebarGroup>
                <CollapsibleTrigger asChild>
                  <SidebarGroupLabel
                    className="text-xs uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground flex items-center justify-between w-full transition-colors"
                  >
                    <span>{section.label}</span>
                    <ChevronRight
                      className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`}
                    />
                  </SidebarGroupLabel>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarGroupContent>{renderMenu(section.items)}</SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          );
        })}
      </SidebarContent>
      <SidebarFooter className="space-y-1 p-2">
        <Button variant="ghost" size="sm" className="w-full justify-start gap-2" onClick={toggleTheme}>
          {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          {!collapsed && (theme === "light" ? "Modo escuro" : "Modo claro")}
        </Button>
        <Button variant="ghost" size="sm" className="w-full justify-start gap-2 text-destructive" onClick={signOut}>
          <LogOut className="h-4 w-4" />
          {!collapsed && "Sair"}
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
