import { useState, useRef, useCallback } from "react";
import { Minus, Plus } from "lucide-react";
import ReactCrop, { type Crop, centerCrop, makeAspectCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { supabase } from "@/integrations/supabase/client";

interface Props {
  file: File;
  open: boolean;
  onClose: () => void;
  onCropped: (url: string) => void;
  circular?: boolean;
  /** Aspect ratio. number like 1, 16/9, 4/5, or "free" for unrestricted, or "choice" to let the user pick. Default: 1 */
  aspect?: number | "free" | "choice";
  uploadPath: string;
  /** Quando true, troca o recorte manual por um modo "Instagram": a imagem inteira é sempre preservada (sem cortar conteúdo), ajustada dentro da proporção escolhida com um fundo desfocado preenchendo as sobras. Também libera a opção de manter o arquivo original, sem nenhum ajuste. */
  instagramFit?: boolean;
  /** Quantos arquivos ainda restam na fila além deste (pra oferecer "aplicar a todos"). */
  remainingCount?: number;
  /** Chamado quando o usuário marca "aplicar a todos" — recebe o modo escolhido pra processar o resto da fila sem abrir o modal de novo. */
  onApplyToRemaining?: (mode: string) => void;
}

function centerAspectCrop(mediaWidth: number, mediaHeight: number, aspect?: number) {
  if (!aspect) {
    return { unit: "%", x: 5, y: 5, width: 90, height: 90 } as Crop;
  }
  return centerCrop(
    makeAspectCrop({ unit: "%", width: 80 }, aspect, mediaWidth, mediaHeight),
    mediaWidth,
    mediaHeight
  );
}

const ASPECT_OPTIONS: { label: string; value: string; ratio: number | undefined }[] = [
  { label: "Livre", value: "free", ratio: undefined },
  { label: "1:1", value: "1", ratio: 1 },
  { label: "4:5", value: "4-5", ratio: 4 / 5 },
  { label: "16:9", value: "16-9", ratio: 16 / 9 },
  { label: "4:3", value: "4-3", ratio: 4 / 3 },
];

const INSTAGRAM_RATIOS: { label: string; value: string; ratio: number }[] = [
  { label: "Quadrado (1:1)", value: "1:1", ratio: 1 },
  { label: "Vertical (4:5)", value: "4:5", ratio: 4 / 5 },
  { label: "Paisagem (1.91:1)", value: "1.91:1", ratio: 1.91 },
  { label: "Stories/Reels (9:16)", value: "9:16", ratio: 9 / 16 },
];

function loadImageEl(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/** Processa um arquivo no modo Instagram (mesma lógica do modal) sem precisar abrir a UI. Usado pra aplicar a mesma escolha a vários arquivos de uma vez. */
export async function processInstagramFile(file: File, mode: string): Promise<Blob> {
  if (mode === "original") return file;
  const ratio = INSTAGRAM_RATIOS.find((o) => o.value === mode)?.ratio || 1;
  const image = await loadImageEl(file);
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;

  const canvas = document.createElement("canvas");
  const canvasW = 1080;
  const canvasH = Math.round(1080 / ratio);
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No ctx");

  const coverScale = Math.max(canvasW / iw, canvasH / ih) * 1.15;
  const bgW = iw * coverScale;
  const bgH = ih * coverScale;
  ctx.filter = "blur(24px)";
  ctx.drawImage(image, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
  ctx.filter = "none";
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(0, 0, canvasW, canvasH);

  const containScale = Math.min(canvasW / iw, canvasH / ih);
  const fgW = iw * containScale;
  const fgH = ih * containScale;
  ctx.drawImage(image, (canvasW - fgW) / 2, (canvasH - fgH) / 2, fgW, fgH);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject("Blob failed")), "image/png", 0.95);
  });
}

/** Envia um blob/arquivo já processado e devolve a URL pública. */
export async function uploadProcessedImage(blob: Blob, uploadPath: string): Promise<string> {
  const { error } = await supabase.storage.from("attachments").upload(uploadPath, blob, {
    contentType: blob.type || "image/png",
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from("attachments").getPublicUrl(uploadPath);
  return data.publicUrl + "?t=" + Date.now();
}

export default function ImageCropper({
  file,
  open,
  onClose,
  onCropped,
  circular = false,
  aspect = 1,
  uploadPath,
  instagramFit = false,
  remainingCount = 0,
  onApplyToRemaining,
}: Props) {
  const [crop, setCrop] = useState<Crop>();
  const [zoom, setZoom] = useState(100);
  const [uploading, setUploading] = useState(false);
  const [applyToAll, setApplyToAll] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [baseW, setBaseW] = useState<number | null>(null);
  const [imgSrc] = useState(() => URL.createObjectURL(file));
  const [instaMode, setInstaMode] = useState<string>("1:1");

  // For "choice" mode, let the user pick. Default to 1:1.
  const [chosenAspect, setChosenAspect] = useState<string>("1");
  const effectiveAspect: number | undefined =
    circular
      ? 1
      : aspect === "choice"
      ? ASPECT_OPTIONS.find((o) => o.value === chosenAspect)?.ratio
      : aspect === "free"
      ? undefined
      : (aspect as number);

  const onImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth, naturalHeight } = e.currentTarget;
      // Ajusta a imagem inteira dentro da área de prévia (sem cortar) em 100% de zoom.
      const availW = Math.max(240, (areaRef.current?.clientWidth ?? 560) - 24);
      const availH = Math.max(200, window.innerHeight * 0.5 - 24);
      setBaseW(Math.min(availW, availH * (naturalWidth / naturalHeight)));
      setCrop(centerAspectCrop(naturalWidth, naturalHeight, effectiveAspect));
    },
    [effectiveAspect]
  );

  const handleAspectChange = (v: string) => {
    if (!v) return;
    setChosenAspect(v);
    const ratio = ASPECT_OPTIONS.find((o) => o.value === v)?.ratio;
    if (imgRef.current) {
      const { naturalWidth, naturalHeight } = imgRef.current;
      setCrop(centerAspectCrop(naturalWidth, naturalHeight, ratio));
    }
  };

  const recenter = () => {
    setZoom(100);
    if (imgRef.current) {
      const { naturalWidth, naturalHeight } = imgRef.current;
      setCrop(centerAspectCrop(naturalWidth, naturalHeight, effectiveAspect));
    }
  };

  const getCroppedBlob = (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const image = imgRef.current;
      if (!image || !crop) return reject("No crop");

      const canvas = document.createElement("canvas");
      const scaleX = image.naturalWidth / image.width;
      const scaleY = image.naturalHeight / image.height;

      const pixelCrop = {
        x: (crop.unit === "%" ? (crop.x / 100) * image.width : crop.x) * scaleX,
        y: (crop.unit === "%" ? (crop.y / 100) * image.height : crop.y) * scaleY,
        width: (crop.unit === "%" ? (crop.width / 100) * image.width : crop.width) * scaleX,
        height: (crop.unit === "%" ? (crop.height / 100) * image.height : crop.height) * scaleY,
      };

      // Output dimensions: cap longest side at 1600px to keep files reasonable
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(pixelCrop.width, pixelCrop.height));
      const outW = Math.round(pixelCrop.width * scale);
      const outH = Math.round(pixelCrop.height * scale);

      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject("No ctx");

      if (circular) {
        ctx.beginPath();
        ctx.arc(outW / 2, outH / 2, Math.min(outW, outH) / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
      }

      ctx.drawImage(image, pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height, 0, 0, outW, outH);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject("Blob failed")), "image/png", 0.95);
    });
  };

  // Modo Instagram: preserva a imagem inteira (sem cortar), centralizada em
  // "contain" sobre um fundo desfocado que preenche a proporção escolhida.
  const getInstagramFitBlob = (ratio: number): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const image = imgRef.current;
      if (!image) return reject("No image");

      const iw = image.naturalWidth;
      const ih = image.naturalHeight;

      const canvas = document.createElement("canvas");
      const canvasW = 1080;
      const canvasH = Math.round(1080 / ratio);
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject("No ctx");

      // Fundo: cobre o canvas inteiro, desfocado e escurecido
      const coverScale = Math.max(canvasW / iw, canvasH / ih) * 1.15;
      const bgW = iw * coverScale;
      const bgH = ih * coverScale;
      ctx.filter = "blur(24px)";
      ctx.drawImage(image, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
      ctx.filter = "none";
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(0, 0, canvasW, canvasH);

      // Primeiro plano: imagem inteira, sem cortar nada
      const containScale = Math.min(canvasW / iw, canvasH / ih);
      const fgW = iw * containScale;
      const fgH = ih * containScale;
      ctx.drawImage(image, (canvasW - fgW) / 2, (canvasH - fgH) / 2, fgW, fgH);

      canvas.toBlob((blob) => (blob ? resolve(blob) : reject("Blob failed")), "image/png", 0.95);
    });
  };

  const upload = async (blob: Blob) => {
    const { error } = await supabase.storage.from("attachments").upload(uploadPath, blob, {
      contentType: blob.type || "image/png",
      upsert: true,
    });
    if (error) throw error;
    const { data } = supabase.storage.from("attachments").getPublicUrl(uploadPath);
    onCropped(data.publicUrl + "?t=" + Date.now());
    onClose();
  };

  const handleCrop = async () => {
    setUploading(true);
    try {
      if (instagramFit && applyToAll && remainingCount > 0 && onApplyToRemaining) {
        // Deixa o componente pai processar este arquivo + o resto da fila juntos,
        // pra não disputar com o avanço normal (um-a-um) da fila.
        onApplyToRemaining(instaMode);
        onClose();
        return;
      }
      if (instagramFit && instaMode === "original") {
        await upload(file);
      } else if (instagramFit) {
        const ratio = INSTAGRAM_RATIOS.find((o) => o.value === instaMode)?.ratio || 1;
        const blob = await getInstagramFitBlob(ratio);
        await upload(blob);
      } else {
        const blob = await getCroppedBlob();
        await upload(blob);
      }
    } catch (err) {
      console.error("Crop upload failed", err);
    } finally {
      setUploading(false);
    }
  };

  if (instagramFit) {
    const activeRatio = INSTAGRAM_RATIOS.find((o) => o.value === instaMode)?.ratio;
    return (
      <Dialog open={open} onOpenChange={() => onClose()}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Formatar imagem</DialogTitle>
          </DialogHeader>

          <div className="flex items-center gap-2 flex-wrap">
            <ToggleGroup type="single" value={instaMode} onValueChange={(v) => v && setInstaMode(v)} size="sm">
              <ToggleGroupItem value="original" className="text-xs h-7 px-2">
                Manter original
              </ToggleGroupItem>
              {INSTAGRAM_RATIOS.map((o) => (
                <ToggleGroupItem key={o.value} value={o.value} className="text-xs h-7 px-2">
                  {o.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <p className="text-xs text-muted-foreground">
            {instaMode === "original"
              ? "A imagem vai ser enviada sem nenhum ajuste."
              : "A foto inteira é preservada, sem cortes — o espaço ao redor é preenchido com um fundo desfocado."}
          </p>

          {remainingCount > 0 && onApplyToRemaining && (
            <label className="flex items-center gap-2 text-xs bg-muted/40 rounded p-2 cursor-pointer">
              <input type="checkbox" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} className="h-3.5 w-3.5" />
              Aplicar essa mesma opção às outras {remainingCount} imagens selecionadas
            </label>
          )}

          <div className="flex justify-center bg-muted/30 rounded p-2 max-h-[60vh] overflow-auto">
            {instaMode === "original" ? (
              <img src={imgSrc} alt="Prévia" className="max-h-[55vh] max-w-full object-contain" />
            ) : (
              <div className="relative w-full max-h-[55vh] overflow-hidden" style={{ aspectRatio: activeRatio }}>
                <img
                  src={imgSrc}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover scale-110"
                  style={{ filter: "blur(24px) brightness(0.65)" }}
                />
                <img
                  ref={imgRef}
                  src={imgSrc}
                  alt="Prévia"
                  className="absolute inset-0 w-full h-full object-contain"
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={handleCrop} disabled={uploading}>
              {uploading ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Recortar Imagem</DialogTitle>
        </DialogHeader>

        {aspect === "choice" && !circular && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Proporção:</span>
            <ToggleGroup type="single" value={chosenAspect} onValueChange={handleAspectChange} size="sm">
              {ASPECT_OPTIONS.map((o) => (
                <ToggleGroupItem key={o.value} value={o.value} className="text-xs h-7 px-2">
                  {o.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}

        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => setZoom((z) => Math.max(100, z - 25))} aria-label="Diminuir zoom">
            <Minus className="h-4 w-4" />
          </Button>
          <Slider min={100} max={300} step={5} value={[zoom]} onValueChange={([v]) => setZoom(v)} className="flex-1" />
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => setZoom((z) => Math.min(300, z + 25))} aria-label="Aumentar zoom">
            <Plus className="h-4 w-4" />
          </Button>
          <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{zoom}%</span>
          <Button variant="outline" size="sm" className="h-7 shrink-0 px-2 text-xs" onClick={recenter}>
            Redefinir
          </Button>
        </div>

        <div
          ref={areaRef}
          className="flex h-[50vh] overflow-auto rounded-lg border bg-[repeating-conic-gradient(hsl(var(--muted))_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-3"
        >
          <div className="m-auto">
            <ReactCrop
              crop={crop}
              onChange={(c) => setCrop(c)}
              aspect={effectiveAspect}
              circularCrop={circular}
            >
              <img
                ref={imgRef}
                src={imgSrc}
                onLoad={onImageLoad}
                alt="Crop"
                style={{ width: `${((baseW ?? 480) * zoom) / 100}px`, height: "auto", maxWidth: "none" }}
              />
            </ReactCrop>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Arraste os cantos para ajustar{circular ? " o recorte circular" : " a área"}; use o zoom para aproximar e role para mover a imagem.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleCrop} disabled={uploading}>
            {uploading ? "Salvando..." : "Recortar e Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
