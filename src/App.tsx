import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AppLayout } from "@/components/AppLayout";
import { ClientPortalLayout } from "@/components/ClientPortalLayout";
import { InstallAppPrompt } from "@/components/InstallAppPrompt";
import { UpdateAvailableBanner } from "@/components/UpdateAvailableBanner";
import Login from "@/pages/Login";
import PendingApproval from "@/pages/PendingApproval";
import Dashboard from "@/pages/Dashboard";
import Companies from "@/pages/Companies";
import CompanyDetail from "@/pages/CompanyDetail";
import Projects from "@/pages/Projects";
import KanbanBoard from "@/pages/KanbanBoard";
import TaskCalendar from "@/pages/TaskCalendar";
import AdminUsers from "@/pages/AdminUsers";
import AdminSettings from "@/pages/AdminSettings";
import AsanaImport from "@/pages/AsanaImport";
import AdminClients from "@/pages/AdminClients";
import AdminClientDetail from "@/pages/AdminClientDetail";
import Profile from "@/pages/Profile";

import Notifications from "@/pages/Notifications";
import MyTasks from "@/pages/MyTasks";
import OAuthConsent from "@/pages/OAuthConsent";
import Team from "@/pages/Team";
import ClientLanding from "@/pages/ClientLanding";
import ClientPortal from "@/pages/ClientPortal";
import ClientTasks from "@/pages/ClientTasks";
import ClientCalendar from "@/pages/ClientCalendar";
import PresentationPreview from "@/pages/PresentationPreview";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient();

const PORTAL_PATH = "/portal";

function RequireAuth() {
  const { user, loading, status, isClient } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (status === "pendente" || status === "bloqueado") return <PendingApproval />;

  // Clientes só podem acessar o portal dedicado (e suas sub-rotas); qualquer outra rota interna redireciona para lá.
  if (isClient && !location.pathname.startsWith(PORTAL_PATH)) return <Navigate to={PORTAL_PATH} replace />;
  // Equipe interna (não-cliente) não deve acessar o portal do cliente.
  if (!isClient && location.pathname.startsWith(PORTAL_PATH)) return <Navigate to="/" replace />;

  return <Outlet />;
}

function RequireAdmin() {
  const { isAdmin } = useAuth();

  if (!isAdmin) return <Navigate to="/" replace />;

  return <Outlet />;
}

// Depois do login, volta para a tela de consentimento OAuth (se foi de lá que veio).
function OAuthReturn() {
  const { user } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!user) return;
    let target: string | null = null;
    try {
      target = sessionStorage.getItem("oauth-return");
    } catch { /* ignore */ }
    if (target && target.startsWith("/oauth/consent")) navigate(target, { replace: true });
  }, [user, navigate]);
  return null;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <>
    <OAuthReturn />
    <Routes>
      <Route path="/oauth/consent" element={<OAuthConsent />} />
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/c/:slug" element={<ClientLanding />} />
      <Route element={<RequireAuth />}>
        <Route path="/projetos/:projectId/apresentacao/preview" element={<PresentationPreview />} />
        <Route element={<ClientPortalLayout />}>
          <Route path="/portal" element={<ClientPortal />} />
          <Route path="/portal/tarefas" element={<ClientTasks />} />
          <Route path="/portal/calendario" element={<ClientCalendar />} />
        </Route>
        <Route element={<AppLayout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/empresas" element={<Companies />} />
          <Route path="/empresas/:companyId" element={<CompanyDetail />} />
          <Route path="/projetos" element={<Projects />} />
          <Route path="/projetos/:id" element={<KanbanBoard />} />
          <Route path="/calendario" element={<TaskCalendar />} />
          <Route path="/equipe" element={<Team />} />
          <Route path="/minhas-tarefas" element={<MyTasks />} />
          <Route element={<RequireAdmin />}>
            <Route path="/admin/usuarios" element={<AdminUsers />} />
            <Route path="/admin/configuracoes" element={<AdminSettings />} />
            <Route path="/admin/importar-asana" element={<AsanaImport />} />
            <Route path="/admin/clientes" element={<AdminClients />} />
            <Route path="/admin/clientes/:companyId" element={<AdminClientDetail />} />
          </Route>
          <Route path="/notificacoes" element={<Notifications />} />
          <Route path="/perfil" element={<Profile />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
    </>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
          <InstallAppPrompt />
          <UpdateAvailableBanner />
        </TooltipProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
