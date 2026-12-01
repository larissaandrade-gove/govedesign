/**
 * Foto por link, colar e arrastar: regras puras (sem DOM), usadas pelos campos
 * de imagem dos Criativos (mídia paga, vídeo, eventos, atualizações e studio)
 * e testadas em `test/image-link.test.js`.
 */

/** Limite de tamanho de uma foto vinda por link, colada ou arrastada. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** Tipos aceitos (o canvas desenha todos; SVG fica de fora por segurança). */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;

export type ImageLinkErrorCode =
  | "empty"
  | "invalid"
  | "not_https"
  | "blocked"
  | "cors"
  | "http"
  | "too_large"
  | "not_image"
  | "connector";

/** Erro com mensagem pronta (PT-BR) para mostrar junto do campo. */
export class ImageLinkError extends Error {
  code: ImageLinkErrorCode;
  constructor(code: ImageLinkErrorCode, message = imageLinkMessage(code)) {
    super(message);
    this.name = "ImageLinkError";
    this.code = code;
  }
}

/** Mensagem curta para cada erro. */
export function imageLinkMessage(code: ImageLinkErrorCode, detail?: string): string {
  switch (code) {
    case "empty":
      return "Cole o link da foto.";
    case "invalid":
      return "Esse link não é um endereço válido. Copie o endereço da imagem (começa com https://).";
    case "not_https":
      return "Use um link seguro, que comece com https://.";
    case "blocked":
      return BLOCKED_LINK_MESSAGE;
    case "cors":
      return "O site dessa foto não permite baixá-la por link. Salve a imagem e envie o arquivo, ou copie e cole a imagem aqui.";
    case "http":
      return `O site não entregou a imagem${detail ? ` (erro ${detail})` : ""}. Confira o link.`;
    case "too_large":
      return "A imagem passa de 15 MB. Use uma versão menor.";
    case "not_image":
      return "Esse link não é de uma imagem (JPG, PNG, WebP, GIF ou AVIF). Use o endereço da própria imagem: clique com o botão direito nela e escolha \"Copiar endereço da imagem\".";
    case "connector":
      return detail || "O conector Pexels Gove não conseguiu trazer essa foto.";
  }
}

/** Dentro do claude.ai: links de outros sites são bloqueados pela segurança da página. */
export const BLOCKED_LINK_MESSAGE =
  "Dentro do claude.ai, a segurança da página bloqueia fotos de outros sites, então o link não pode ser aberto aqui. " +
  "Faça assim: no navegador, clique com o botão direito na foto, escolha \"Copiar imagem\" e cole aqui com Ctrl+V (Cmd+V no Mac) " +
  "ou com o botão \"Colar imagem\". Também dá para arrastar o arquivo da foto para este campo.";

export type ParsedImageLink = { ok: true; url: string; host: string; pexels: boolean } | { ok: false; code: ImageLinkErrorCode; message: string };

/** Hosts que o conector Pexels Gove aceita em `get_image`. */
export const PEXELS_IMAGE_HOST = "images.pexels.com";

/** Valida o link colado: só https e endereço completo. */
export function parseImageLink(raw: string): ParsedImageLink {
  const text = (raw ?? "").trim();
  const fail = (code: ImageLinkErrorCode): ParsedImageLink => ({ ok: false, code, message: imageLinkMessage(code) });
  if (!text) return fail("empty");
  // Links colados sem protocolo ("site.com/foto.jpg") viram https.
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : /^\/\//.test(text) ? `https:${text}` : `https://${text}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return fail("invalid");
  }
  if (u.protocol === "http:") return fail("not_https");
  if (u.protocol !== "https:") return fail("invalid");
  if (!u.hostname || !u.hostname.includes(".") || /\s/.test(text)) return fail("invalid");
  if (u.username || u.password) return fail("invalid");
  return { ok: true, url: u.href, host: u.hostname.toLowerCase(), pexels: u.hostname.toLowerCase() === PEXELS_IMAGE_HOST };
}

/** Tipo pelos primeiros bytes (para respostas sem Content-Type confiável). */
export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (b.length >= 6 && (at(0, 0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || at(0, 0x47, 0x49, 0x46, 0x38, 0x39, 0x61))) return "image/gif";
  if (b.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "image/avif";
  return null;
}

const baseType = (t: string | null | undefined) => (t ?? "").split(";")[0]!.trim().toLowerCase();

/**
 * Confere tamanho e tipo. O tipo vale pelos bytes quando o servidor manda
 * `application/octet-stream` ou nada. Devolve o tipo final ou um erro.
 */
export function checkImageData(
  declaredType: string | null | undefined,
  size: number,
  head?: Uint8Array,
): { ok: true; type: string } | { ok: false; code: ImageLinkErrorCode; message: string } {
  if (size > MAX_IMAGE_BYTES) return { ok: false, code: "too_large", message: imageLinkMessage("too_large") };
  const declared = baseType(declaredType);
  const sniffed = head ? sniffImageType(head) : null;
  const type = sniffed ?? declared;
  if (!(IMAGE_TYPES as readonly string[]).includes(type) || size <= 0)
    return { ok: false, code: "not_image", message: imageLinkMessage("not_image") };
  return { ok: true, type };
}

/** Nome de arquivo a partir do link (sem a query), com a extensão do tipo. */
export function fileNameFromLink(url: string, type: string): string {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" }[type] ?? "img";
  let base = "foto-por-link";
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "");
    const clean = last.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    if (clean) base = clean;
  } catch {
    /* mantém o nome padrão */
  }
  return `${base}.${ext}`;
}

/** Primeira imagem de uma lista de arquivos (colar/arrastar); ignora o resto. */
export function pickImageFiles<T extends { type: string; name?: string }>(files: ArrayLike<T> | null | undefined, multiple = false): T[] {
  const list = Array.from(files ?? []).filter((f) => /^image\//i.test(f.type) && !/svg/i.test(f.type));
  return multiple ? list : list.slice(0, 1);
}

/** Data URI (base64) → bytes e tipo, sem `fetch` (a CSP do claude.ai bloqueia `fetch(data:)`). */
export function dataUrlToBytes(dataUrl: string): { type: string; bytes: Uint8Array } | null {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return null;
  const type = (m[1] ?? "").toLowerCase();
  const body = m[3] ?? "";
  if (!m[2]) return { type, bytes: new TextEncoder().encode(decodeURIComponent(body)) };
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type, bytes };
}

/** Lê a resposta com teto de bytes (não baixa 200 MB para descobrir que passou do limite). */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) throw new ImageLinkError("too_large");
  const reader = res.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > max) throw new ImageLinkError("too_large");
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      void reader.cancel().catch(() => null);
      throw new ImageLinkError("too_large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Bytes já validados → `File` pronto para o mesmo caminho do envio. */
export function imageFileFromBytes(bytes: Uint8Array, declaredType: string | null, url: string): File {
  const check = checkImageData(declaredType, bytes.length, bytes.subarray(0, 16));
  if (!check.ok) throw new ImageLinkError(check.code);
  return new File([bytes as BlobPart], fileNameFromLink(url, check.type), { type: check.type });
}

/**
 * Baixa a foto do link pelo navegador (`fetch` com CORS). `inside`: o app está
 * dentro do claude.ai, onde a CSP bloqueia outros sites (a falha vira a
 * mensagem de bloqueio, com as alternativas de colar e arrastar).
 */
export async function fetchImageBlob(url: string, opts: { inside: boolean; fetcher?: typeof fetch }): Promise<File> {
  const doFetch = opts.fetcher ?? fetch;
  let cspBlocked = false;
  const onViolation = (e: Event) => {
    const v = e as Event & { blockedURI?: string };
    if (!v.blockedURI || url.startsWith(v.blockedURI) || v.blockedURI === new URL(url).origin) cspBlocked = true;
  };
  const doc = typeof document !== "undefined" ? document : null;
  doc?.addEventListener("securitypolicyviolation", onViolation);
  let res: Response;
  try {
    res = await doFetch(url, { mode: "cors", credentials: "omit", redirect: "follow" });
  } catch {
    // O evento de violação da CSP pode chegar logo depois da rejeição.
    await new Promise((r) => setTimeout(r, 0));
    throw new ImageLinkError(opts.inside || cspBlocked ? "blocked" : "cors");
  } finally {
    doc?.removeEventListener("securitypolicyviolation", onViolation);
  }
  if (!res.ok) throw new ImageLinkError("http", imageLinkMessage("http", String(res.status)));
  const bytes = await readCapped(res, MAX_IMAGE_BYTES);
  return imageFileFromBytes(bytes, res.headers.get("content-type"), url);
}
