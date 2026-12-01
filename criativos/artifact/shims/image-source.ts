/**
 * Substitui `src/lib/image-source.ts` no build do artefato.
 *
 * Dentro do claude.ai a CSP da página bloqueia `fetch` e imagens de outros
 * sites. Por isso:
 * - link de `images.pexels.com` com o conector Pexels Gove ligado: a foto vem
 *   pelo conector (`get_image`), em data URI;
 * - qualquer outro link: tenta UMA vez pelo navegador (funciona fora do
 *   claude.ai, ou se o site liberar CORS e a página permitir); se falhar, a
 *   mensagem explica o bloqueio e oferece colar ou arrastar a imagem.
 */
import {
  ImageLinkError,
  dataUrlToBytes,
  fetchImageBlob,
  imageFileFromBytes,
  imageLinkMessage,
  type ParsedImageLink,
} from "../../src/lib/creative/image-link";
import { insideArtifact } from "../../../artifact-runtime/index";
import { connectorAvailable, connectorImage } from "../../../artifact-runtime/pexels";

export { ImageLinkError };

export const insideClaude = () => insideArtifact();

export async function imageFromLink(link: Extract<ParsedImageLink, { ok: true }>): Promise<File> {
  const inside = insideArtifact();
  if (link.pexels && inside && (await connectorAvailable())) {
    let dataUrl: string;
    try {
      dataUrl = await connectorImage(link.url);
    } catch (e) {
      throw new ImageLinkError("connector", imageLinkMessage("connector", e instanceof Error ? e.message : ""));
    }
    const parsed = dataUrlToBytes(dataUrl);
    if (!parsed) throw new ImageLinkError("not_image");
    return imageFileFromBytes(parsed.bytes, parsed.type, link.url);
  }
  return fetchImageBlob(link.url, { inside });
}
