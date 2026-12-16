import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const RETURN_KEY = "oauth-return";

type Details = { clientName: string; redirectUri: string; scopes: string[] };

// Tela de consentimento do login OAuth 2.1 do Supabase: é para onde o Claude
// (ou outro app) manda a pessoa para autorizar o acesso aos dados dela.
export default function OAuthConsent() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const authorizationId = params.get("authorization_id");
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!authorizationId) {
      setError("Pedido de autorização inválido.");
      return;
    }
    if (!user) {
      // Volta para cá depois do login (ver OAuthReturn em App.tsx).
      try {
        sessionStorage.setItem(RETURN_KEY, window.location.pathname + window.location.search);
      } catch { /* ignore */ }
      navigate("/login", { replace: true });
      return;
    }
    try {
      sessionStorage.removeItem(RETURN_KEY);
    } catch { /* ignore */ }
    (async () => {
      const oauth = (supabase.auth as any).oauth;
      if (!oauth?.getAuthorizationDetails) {
        setError("Este ambiente não suporta o servidor OAuth do Supabase.");
        return;
      }
      const { data, error: err } = await oauth.getAuthorizationDetails(authorizationId);
      if (err || !data) {
        setError(err?.message || "Não foi possível carregar o pedido de autorização.");
        return;
      }
      if (!data.authorization_id && data.redirect_url) {
        window.location.href = data.redirect_url; // já autorizado antes
        return;
      }
      setDetails({
        clientName: data.client?.name || "Aplicativo",
        redirectUri: data.redirect_uri || "",
        scopes: String(data.scope || "").split(" ").filter(Boolean),
      });
    })();
  }, [loading, user, authorizationId, navigate]);

  async function decide(approve: boolean) {
    if (!authorizationId) return;
    setBusy(true);
    const oauth = (supabase.auth as any).oauth;
    const { data, error: err } = approve
      ? await oauth.approveAuthorization(authorizationId)
      : await oauth.denyAuthorization(authorizationId);
    if (err || !data?.redirect_url) {
      setBusy(false);
      setError(err?.message || "Não foi possível concluir.");
      return;
    }
    window.location.href = data.redirect_url;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="h-5 w-5 text-primary" /> Autorizar acesso
          </CardTitle>
          <CardDescription>Agência Lema</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : !details ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <p className="text-sm">
                <span className="font-medium">{details.clientName}</span> quer acessar sua conta
                {user?.email ? <> (<span className="font-medium">{user.email}</span>)</> : null}.
              </p>
              <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
                <li>Ver clientes, projetos e tarefas que você já vê no sistema</li>
                <li>Criar e alterar tarefas e comentários em seu nome</li>
              </ul>
              <p className="text-xs text-muted-foreground">
                O acesso usa as mesmas permissões da sua conta. Você pode revogá-lo quando quiser.
              </p>
              <div className="flex gap-2 pt-1">
                <Button variant="outline" className="flex-1" disabled={busy} onClick={() => decide(false)}>
                  Negar
                </Button>
                <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>
                  {busy ? "Aguarde…" : "Permitir"}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
