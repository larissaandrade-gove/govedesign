/**
 * Campo de imagem com três entradas extras, além do envio e do Pexels:
 * "Colar link da foto", colar a imagem (Ctrl/Cmd+V ou botão "Colar imagem") e
 * arrastar um arquivo. Todas entregam `File`s ao MESMO tratamento do envio.
 *
 * Dentro do claude.ai a segurança da página bloqueia links de outros sites:
 * a mensagem explica isso e aponta colar ou arrastar, que funcionam sem rede.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { ClipboardText, LinkSimple, SpinnerGap } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  checkImageData,
  imageLinkMessage,
  parseImageLink,
  pickImageFiles,
} from "@/lib/creative/image-link";
import { imageFromLink, insideClaude } from "@/lib/image-source";

type Props = {
  /** Nome do campo no texto de acessibilidade (ex.: "foto do colaborador"). */
  label: string;
  /** Mesmo tratamento do envio de arquivo. */
  onFiles: (files: File[]) => void | Promise<void>;
  /** Aceita várias imagens de uma vez (fundos do lote). */
  multiple?: boolean;
  children?: ReactNode;
};

const PASTE_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform) ? "Cmd+V" : "Ctrl+V";

/** Mensagem curta de erro do link ou do arquivo; `null` = ok. */
function validFiles(files: File[]): { ok: File[]; error: string | null } {
  const ok: File[] = [];
  let error: string | null = null;
  for (const f of files) {
    const c = checkImageData(f.type, f.size);
    if (c.ok) ok.push(f);
    else error = c.message;
  }
  return { ok, error };
}

export function ImageSlot({ label, onFiles, multiple = false, children }: Props) {
  const id = useId();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "error" | "info" } | null>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const zone = useRef<HTMLDivElement>(null);

  const deliver = async (files: File[], source: string) => {
    const picked = pickImageFiles(files, multiple);
    if (!picked.length) {
      setMessage({ text: `Nenhuma imagem ${source}. Use JPG, PNG, WebP, GIF ou AVIF.`, tone: "error" });
      return false;
    }
    const { ok, error } = validFiles(picked);
    setMessage(error ? { text: error, tone: "error" } : null);
    if (ok.length) await onFiles(ok);
    return ok.length > 0;
  };

  const importLink = async (raw: string) => {
    const parsed = parseImageLink(raw);
    if (!parsed.ok) {
      setMessage({ text: parsed.message, tone: "error" });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const file = await imageFromLink(parsed);
      if (await deliver([file], "no link")) setLink("");
    } catch (e) {
      const text =
        e instanceof Error && e.name === "ImageLinkError" && e.message
          ? e.message
          : insideClaude()
            ? imageLinkMessage("blocked")
            : imageLinkMessage("cors");
      setMessage({ text, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  /** Botão "Colar imagem": lê a área de transferência quando o navegador permite. */
  const pasteFromClipboard = async () => {
    const fallback = `O navegador não liberou o botão aqui. Clique neste campo e use ${PASTE_KEY} para colar a imagem copiada.`;
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clip?.read) {
      zone.current?.focus();
      setMessage({ text: fallback, tone: "info" });
      return;
    }
    try {
      const items = await clip.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        files.push(new File([blob], `imagem-colada.${type.split("/")[1] ?? "png"}`, { type }));
      }
      if (!files.length) {
        setMessage({
          text: "Não há imagem copiada. No navegador, clique com o botão direito na foto e escolha \"Copiar imagem\".",
          tone: "info",
        });
        return;
      }
      await deliver(files, "colada");
    } catch {
      zone.current?.focus();
      setMessage({ text: fallback, tone: "info" });
    }
  };

  const hasFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).some((t) => t === "Files" || t === "text/uri-list");

  return (
    <div
      ref={zone}
      tabIndex={-1}
      data-image-slot={label}
      aria-label={`Campo de imagem: ${label}. Cole com ${PASTE_KEY} ou arraste um arquivo.`}
      role="group"
      onDragEnter={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        depth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      }}
      onDrop={(e) => {
        depth.current = 0;
        setDragging(false);
        const dt = e.dataTransfer;
        if (!dt) return;
        e.preventDefault();
        const files = Array.from(dt.files ?? []);
        if (files.length) {
          void deliver(files, "no arquivo arrastado");
          return;
        }
        // Foto arrastada de outra aba: vem como link.
        const uri = (dt.getData("text/uri-list") || dt.getData("text/plain")).split(/\r?\n/).find((l) => l && !l.startsWith("#"));
        if (uri) {
          setLink(uri);
          void importLink(uri);
        }
      }}
      onPaste={(e) => {
        const dt = e.clipboardData;
        if (!dt) return;
        const files = Array.from(dt.files ?? []);
        if (!files.length)
          for (const item of Array.from(dt.items ?? [])) {
            const f = item.kind === "file" ? item.getAsFile() : null;
            if (f) files.push(f);
          }
        const images = pickImageFiles(files, true);
        if (!images.length) return; // texto: segue para o campo focado (ex.: o link)
        e.preventDefault();
        void deliver(images, "colada");
      }}
      className={`space-y-2 rounded-lg outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring ${
        dragging ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : ""
      }`}
    >
      {children}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void importLink(link);
        }}
      >
        <div className="relative min-w-0 flex-1">
          <LinkSimple
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id={`${id}-link`}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Colar link da foto (https://…)"
            aria-label={`Link da ${label}`}
            aria-describedby={message ? `${id}-msg` : `${id}-hint`}
            className="h-11 pl-9"
          />
        </div>
        <Button type="submit" variant="outline" className="min-h-11 shrink-0" disabled={busy || !link.trim()}>
          {busy ? <SpinnerGap className="animate-spin" aria-hidden="true" /> : null}
          Usar link
        </Button>
      </form>
      <div className="flex items-center gap-2">
        <p id={`${id}-hint`} className="min-w-0 flex-1 text-xs text-muted-foreground">
          Ou cole a imagem ({PASTE_KEY}) ou arraste o arquivo para cá.
        </p>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 shrink-0 px-2 text-xs"
          onClick={() => void pasteFromClipboard()}
          aria-label={`Colar imagem na ${label}`}
        >
          <ClipboardText aria-hidden="true" />
          Colar imagem
        </Button>
      </div>
      {message && (
        <p
          id={`${id}-msg`}
          role={message.tone === "error" ? "alert" : "status"}
          className={`text-xs ${message.tone === "error" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
