import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Upload, X, Crown } from "lucide-react";
import ImageCropper from "@/components/ImageCropper";
import { CompanyDocuments } from "@/components/CompanyDocuments";
import { AssigneeMultiSelect } from "@/components/AssigneeMultiSelect";
import { ColorSwatchPicker } from "@/components/ColorSwatchPicker";
import { getEntityColor, PROJECT_COLOR_PALETTE } from "@/lib/colorPalette";
import { WORKFLOW_ROLES } from "@/lib/workflowRoles";

export interface Company {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  logo_url: string | null;
  website_url: string | null;
  instagram_url: string | null;
  planning_label: string | null;
  is_master: boolean;
  created_at: string;
  color: string | null;
}

type WorkflowProfile = { id: string; full_name: string | null; nickname: string | null; avatar_url: string | null };

// Janela de criar/editar empresa (cliente). Usada na lista de clientes e na
// página do cliente. `company = null` cria uma nova.
export function CompanyFormDialog({
  open,
  onOpenChange,
  company,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company: Company | null;
  onSaved: () => void;
}) {
  const { isAdmin, isEditor } = useAuth();
  const { toast } = useToast();
  const canManageDocs = isAdmin || isEditor;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [planningLabel, setPlanningLabel] = useState("");
  const [companyColor, setCompanyColor] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [workflowMembers, setWorkflowMembers] = useState<WorkflowProfile[]>([]);
  const [workflowSelection, setWorkflowSelection] = useState<Record<string, string[]>>({});

  // Carrega os campos sempre que a janela abre.
  useEffect(() => {
    if (!open) return;
    setName(company?.name || "");
    setDescription(company?.description || "");
    setLogoUrl(company?.logo_url || null);
    setWebsiteUrl(company?.website_url || "");
    setInstagramUrl(company?.instagram_url || "");
    setPlanningLabel(company?.planning_label || "");
    setCompanyColor(company?.color || null);
    setWorkflowSelection({});
    if (!company) return;
    (async () => {
      const { data } = await (supabase.from as any)("company_workflow_roles").select("role_key, user_id").eq("company_id", company.id);
      const selection: Record<string, string[]> = {};
      ((data || []) as { role_key: string; user_id: string }[]).forEach((r) => {
        (selection[r.role_key] ||= []).push(r.user_id);
      });
      setWorkflowSelection(selection);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, company?.id]);

  // Quem tem acesso à empresa em edição (mesmo critério do NewTaskDialog:
  // user_company_access aprovado, sem clientes, + admins) — pool de seleção
  // do Fluxo Operacional. Vazio pra empresa nova (ainda sem acesso liberado).
  useEffect(() => {
    if (!company || !open) {
      setWorkflowMembers([]);
      return;
    }
    (async () => {
      const [{ data: accessRows }, { data: adminProfiles }] = await Promise.all([
        (supabase.from as any)("user_company_access")
          .select("user_id, profiles(id, full_name, nickname, avatar_url, status)")
          .eq("company_id", company.id),
        (supabase.rpc as any)("get_admin_profiles"),
      ]);
      const candidateIds = Array.from(new Set((accessRows || []).map((r: any) => r.user_id)));
      let roleByUser: Record<string, string> = {};
      if (candidateIds.length > 0) {
        const { data: roleRows } = await (supabase.from as any)("user_roles").select("user_id, role").in("user_id", candidateIds);
        (roleRows || []).forEach((r: any) => { roleByUser[r.user_id] = r.role; });
      }
      const byId: Record<string, WorkflowProfile> = {};
      (accessRows || []).forEach((r: any) => {
        const p = r.profiles;
        if (p && p.status === "aprovado" && roleByUser[r.user_id] !== "cliente") {
          byId[p.id] = { id: p.id, full_name: p.full_name, nickname: p.nickname, avatar_url: p.avatar_url };
        }
      });
      (adminProfiles || []).forEach((p: any) => {
        byId[p.id] = { id: p.id, full_name: p.full_name, nickname: p.nickname, avatar_url: p.avatar_url };
      });
      setWorkflowMembers(Object.values(byId));
    })();
  }, [company, open]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setCropFile(file);
    e.target.value = "";
  };

  // Sincroniza o Fluxo Operacional da empresa: apaga tudo que já existia e
  // regrava a seleção atual — mais simples que diff, e só admin chega aqui.
  const saveWorkflowRoles = async (companyId: string) => {
    await (supabase.from as any)("company_workflow_roles").delete().eq("company_id", companyId);
    const rows: { company_id: string; role_key: string; user_id: string }[] = [];
    Object.entries(workflowSelection).forEach(([roleKey, userIds]) => {
      userIds.forEach((uid) => rows.push({ company_id: companyId, role_key: roleKey, user_id: uid }));
    });
    if (rows.length > 0) {
      await (supabase.from as any)("company_workflow_roles").insert(rows);
    }
  };

  const save = async () => {
    const slug = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const fields = {
      name,
      description,
      slug,
      logo_url: logoUrl,
      website_url: websiteUrl || null,
      instagram_url: instagramUrl || null,
      planning_label: planningLabel || null,
      color: companyColor,
    };
    if (company) {
      await supabase.from("companies").update(fields as any).eq("id", company.id);
      await saveWorkflowRoles(company.id);
      toast({ title: "Empresa atualizada" });
    } else {
      const { data: created } = await supabase.from("companies").insert(fields as any).select().single();
      if (created) await saveWorkflowRoles(created.id);
      toast({ title: "Empresa criada" });
    }
    onOpenChange(false);
    onSaved();
  };


  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scrollbar-hide">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {company ? "Editar Empresa" : "Nova Empresa"}
              {company?.is_master && (
                <Badge variant="outline" className="gap-1 text-[10px] font-normal">
                  <Crown className="h-3 w-3" /> Master
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nome</Label>
              <div className="flex items-center gap-3">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da empresa" className="flex-1" />
                <ColorSwatchPicker
                  value={companyColor}
                  onChange={setCompanyColor}
                  palette={PROJECT_COLOR_PALETTE}
                  allowNone
                  fallbackColor={getEntityColor(company?.id || "", null, PROJECT_COLOR_PALETTE)}
                />
              </div>
            </div>
            <div className="space-y-3">
              <Label>Fluxo Operacional</Label>
              {!company && (
                <p className="text-xs text-muted-foreground">
                  Disponível depois de criar a empresa e liberar acesso pra alguém.
                </p>
              )}
              {WORKFLOW_ROLES.map((role) => (
                <div key={role.key} className="space-y-1.5">
                  <Label className="text-xs font-normal text-muted-foreground">{role.label}</Label>
                  <AssigneeMultiSelect
                    profiles={workflowMembers}
                    selected={workflowSelection[role.key] || []}
                    onChange={(ids) => setWorkflowSelection((prev) => ({ ...prev, [role.key]: ids }))}
                    disabled={!company}
                    placeholder={company ? "Ninguém selecionado" : "—"}
                    hidePrimaryNote
                  />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Label>Descrição</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Breve descrição" rows={4} />
            </div>
            <div className="space-y-2">
              <Label>Link</Label>
              <Input type="url" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://exemplo.com" />
            </div>
            <div className="space-y-2">
              <Label>Instagram</Label>
              <Input value={instagramUrl} onChange={(e) => setInstagramUrl(e.target.value)} placeholder="https://instagram.com/exemplo" />
            </div>
            <div className="space-y-2">
              <Label>Nome do botão de planejamento</Label>
              <Input value={planningLabel} onChange={(e) => setPlanningLabel(e.target.value)} placeholder="Planejamento" />
            </div>
            <div className="space-y-2">
              <Label>Logo</Label>
              {logoUrl ? (
                <div className="flex items-center gap-3">
                  <img src={logoUrl} alt="Logo" className="h-12 w-12 object-cover rounded-full border-2 border-border shadow-sm" />
                  <Button variant="ghost" size="sm" onClick={() => setLogoUrl(null)}>
                    <X className="h-4 w-4 mr-1" /> Remover
                  </Button>
                </div>
              ) : (
                <label className="flex items-center gap-2 cursor-pointer text-sm text-muted-foreground hover:text-foreground transition-colors">
                  <Upload className="h-4 w-4" />
                  Upload logo
                  <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                </label>
              )}
            </div>

            {company && (
              <>
                <Separator />
                <CompanyDocuments companyId={company.id} canManage={canManageDocs} />
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button onClick={save}>{company ? "Salvar" : "Criar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {cropFile && (
        <ImageCropper
          file={cropFile}
          open={!!cropFile}
          onClose={() => setCropFile(null)}
          onCropped={(url) => setLogoUrl(url)}
          circular
          uploadPath={`logos/company-${Date.now()}.png`}
        />
      )}
    </>
  );
}
