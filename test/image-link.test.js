// Criativos: foto por link (validação de https, tipo e limite de 15 MB) e download pelo navegador.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

const {
  MAX_IMAGE_BYTES,
  BLOCKED_LINK_MESSAGE,
  ImageLinkError,
  checkImageData,
  dataUrlToBytes,
  fetchImageBlob,
  fileNameFromLink,
  parseImageLink,
  pickImageFiles,
  sniffImageType,
} = await import('../criativos/src/lib/creative/image-link.ts');

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

test('link: só https, endereço completo e Pexels reconhecido', () => {
  assert.equal(parseImageLink('').ok, false);
  assert.equal(parseImageLink('   ').code, 'empty');
  assert.equal(parseImageLink('http://exemplo.com/a.jpg').code, 'not_https');
  assert.equal(parseImageLink('ftp://exemplo.com/a.jpg').code, 'invalid');
  assert.equal(parseImageLink('javascript:alert(1)').code, 'invalid');
  assert.equal(parseImageLink('data:image/png;base64,AAAA').code, 'invalid');
  assert.equal(parseImageLink('https://localhost/a.png').code, 'invalid');
  assert.equal(parseImageLink('https://user:senha@exemplo.com/a.png').code, 'invalid');
  assert.equal(parseImageLink('https://exemplo .com/a.png').ok, false);
  const ok = parseImageLink(' https://Exemplo.com/fotos/praça.jpg?w=800 ');
  assert.equal(ok.ok, true);
  assert.equal(ok.host, 'exemplo.com');
  assert.equal(ok.pexels, false);
  // Sem protocolo: vira https
  assert.equal(parseImageLink('exemplo.com/a.webp').url, 'https://exemplo.com/a.webp');
  assert.equal(parseImageLink('https://images.pexels.com/photos/1/a.jpeg').pexels, true);
  assert.equal(parseImageLink('https://www.pexels.com/photo/1/').pexels, false);
});

test('tipo pelos bytes e limite de 15 MB', () => {
  assert.equal(sniffImageType(PNG), 'image/png');
  assert.equal(sniffImageType(JPG), 'image/jpeg');
  assert.equal(sniffImageType(WEBP), 'image/webp');
  assert.equal(sniffImageType(new TextEncoder().encode('<svg xmlns=')), null);
  assert.equal(MAX_IMAGE_BYTES, 15 * 1024 * 1024);
  assert.deepEqual(checkImageData('image/webp', 1000), { ok: true, type: 'image/webp' });
  assert.deepEqual(checkImageData('IMAGE/JPEG; charset=binary', 1000), { ok: true, type: 'image/jpeg' });
  // octet-stream com bytes de PNG: vale o que os bytes dizem
  assert.deepEqual(checkImageData('application/octet-stream', 1000, PNG), { ok: true, type: 'image/png' });
  assert.equal(checkImageData('image/png', MAX_IMAGE_BYTES + 1).code, 'too_large');
  assert.equal(checkImageData('image/png', MAX_IMAGE_BYTES).ok, true);
  assert.equal(checkImageData('text/html', 1000).code, 'not_image');
  assert.equal(checkImageData('image/svg+xml', 1000).code, 'not_image');
  assert.equal(checkImageData('image/png', 0).code, 'not_image');
});

test('nome do arquivo, data URI e seleção de imagens coladas', () => {
  assert.equal(fileNameFromLink('https://x.com/a/Praça%20Central.JPG?w=1', 'image/jpeg'), 'Praça-Central.jpg');
  assert.equal(fileNameFromLink('https://x.com/', 'image/png'), 'foto-por-link.png');
  const d = dataUrlToBytes('data:image/png;base64,' + Buffer.from(PNG).toString('base64'));
  assert.equal(d.type, 'image/png');
  assert.deepEqual([...d.bytes], [...PNG]);
  assert.equal(dataUrlToBytes('nada'), null);
  const files = [{ type: 'text/plain' }, { type: 'image/png' }, { type: 'image/svg+xml' }, { type: 'image/jpeg' }];
  assert.deepEqual(pickImageFiles(files).map((f) => f.type), ['image/png']);
  assert.deepEqual(pickImageFiles(files, true).map((f) => f.type), ['image/png', 'image/jpeg']);
});

test('download por link: CORS → File; erros com mensagem em PT-BR', async () => {
  const big = Buffer.alloc(MAX_IMAGE_BYTES + 10);
  Buffer.from(PNG).copy(big);
  const server = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*' };
    if (req.url === '/foto.webp') return res.writeHead(200, { ...cors, 'content-type': 'image/webp' }).end(Buffer.from(WEBP));
    if (req.url === '/sem-tipo') return res.writeHead(200, { ...cors, 'content-type': 'application/octet-stream' }).end(Buffer.from(PNG));
    if (req.url === '/pagina') return res.writeHead(200, { ...cors, 'content-type': 'text/html' }).end('<html>');
    if (req.url === '/grande') return res.writeHead(200, { ...cors, 'content-type': 'image/png' }).end(big);
    res.writeHead(404, cors).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const f = await fetchImageBlob(`${base}/foto.webp`, { inside: false });
    assert.equal(f.type, 'image/webp');
    assert.equal(f.name, 'foto.webp');
    assert.equal(f.size, WEBP.length);
    assert.equal((await fetchImageBlob(`${base}/sem-tipo`, { inside: false })).type, 'image/png');
    await assert.rejects(fetchImageBlob(`${base}/pagina`, { inside: false }), (e) => e instanceof ImageLinkError && e.code === 'not_image');
    await assert.rejects(fetchImageBlob(`${base}/grande`, { inside: false }), (e) => e.code === 'too_large');
    await assert.rejects(fetchImageBlob(`${base}/nada`, { inside: false }), (e) => e.code === 'http' && /404/.test(e.message));
    // Falha de rede: fora do claude.ai é CORS; dentro, a mensagem de bloqueio com colar e arrastar.
    const failing = () => Promise.reject(new TypeError('Failed to fetch'));
    await assert.rejects(fetchImageBlob('https://exemplo.com/a.png', { inside: false, fetcher: failing }), (e) => e.code === 'cors');
    await assert.rejects(
      fetchImageBlob('https://exemplo.com/a.png', { inside: true, fetcher: failing }),
      (e) => e.code === 'blocked' && e.message === BLOCKED_LINK_MESSAGE && /Copiar imagem/.test(e.message) && /arrastar/.test(e.message),
    );
  } finally {
    server.close();
  }
});
