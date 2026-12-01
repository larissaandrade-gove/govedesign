/**
 * Baixa uma foto por link (fora do artefato): `fetch` com CORS → Blob, com as
 * mesmas regras de tipo e tamanho do envio. No build do artefato este módulo é
 * trocado por `artifact/shims/image-source.ts` (CSP do claude.ai e conector Pexels).
 */
import { ImageLinkError, fetchImageBlob, type ParsedImageLink } from "@/lib/creative/image-link";

export { ImageLinkError };

/** Onde o app está rodando: muda só a mensagem de bloqueio. */
export const insideClaude = () => false;

export async function imageFromLink(link: Extract<ParsedImageLink, { ok: true }>): Promise<File> {
  return fetchImageBlob(link.url, { inside: false });
}
