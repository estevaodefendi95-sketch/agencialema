import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// Perfil do Instagram fixo do cliente. Todo novo planejamento começa com estes
// dados (e a Lema ainda pode ajustar dentro de cada planejamento).
export default function CompanyIgProfile({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const { toast } = useToast();
  const [data, setData] = useState<any>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from("companies").select("ig_profile").eq("id", companyId).maybeSingle().then(({ data: row }) => {
      setData((row as any)?.ig_profile || {});
    });
  }, [companyId]);

  const set = (k: string, v: string) => setData((d: any) => ({ ...d, [k]: v }));

  async function save() {
    setSaving(true);
    const { error } = await supabase.from("companies").update({ ig_profile: data } as any).eq("id", companyId);
    setSaving(false);
    toast(error ? { title: "Não foi possível salvar", description: error.message, variant: "destructive" } : { title: "Perfil salvo" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Perfil do Instagram</CardTitle>
        <CardDescription>
          Bio e dados fixos do cliente. Novos planejamentos já começam com estas informações; o avatar usa a logo do cadastro e os destaques são salvos dentro do planejamento (botão "Salvar como padrão do cliente").
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 max-w-xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>@usuário</Label>
            <Input value={data.username || ""} onChange={(e) => set("username", e.target.value)} placeholder="@cliente" disabled={!canEdit} />
          </div>
          <div className="space-y-2">
            <Label>Nome de exibição</Label>
            <Input value={data.display_name || ""} onChange={(e) => set("display_name", e.target.value)} disabled={!canEdit} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Bio</Label>
          <Textarea rows={4} value={data.bio || ""} onChange={(e) => set("bio", e.target.value)} placeholder="Use quebras de linha" disabled={!canEdit} />
        </div>
        <div className="space-y-2">
          <Label>Link da bio</Label>
          <Input value={data.website || ""} onChange={(e) => set("website", e.target.value)} placeholder="seusite.com.br" disabled={!canEdit} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {([["posts_count", "Posts"], ["followers_count", "Seguidores"], ["following_count", "Seguindo"]] as const).map(([k, label]) => (
            <div key={k} className="space-y-2">
              <Label>{label}</Label>
              <Input value={data[k] ?? ""} onChange={(e) => set(k, e.target.value)} disabled={!canEdit} />
            </div>
          ))}
        </div>
        {canEdit && <Button onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar perfil"}</Button>}
      </CardContent>
    </Card>
  );
}
