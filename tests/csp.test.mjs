// CSP de decidelo.app: vigila public/_headers, el HTML construido (dist/) y las
// cabeceras de las respuestas del Worker. Necesita `dist/` (npm test lo
// construye antes). Se ejecuta con `node --test tests/csp.test.mjs`.
//
// La política va en public/_headers, sin hashes: por eso el HTML no puede
// contener código en línea (astro.config.mjs: inlineStylesheets 'never' y
// assetsInlineLimit 0). Si alguien reintroduce un <script> o <style> en línea,
// la página dejaría de funcionar en producción y esta prueba lo dice antes.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

const RAIZ = new URL('..', import.meta.url).pathname;

// --- Política ---------------------------------------------------------------
const lineasHeaders = readFileSync(join(RAIZ, 'public/_headers'), 'utf8').split('\n');
const bloqueGlobal = [];
for (const linea of lineasHeaders.slice(1)) {
  if (!linea.startsWith('  ')) break;
  bloqueGlobal.push(linea.trim());
}
const lineaCsp = bloqueGlobal.find((l) => l.startsWith('Content-Security-Policy:'));

function parsear(texto) {
  const directivas = new Map();
  for (const parte of texto.split(';')) {
    const [nombre, ...fuentes] = parte.trim().split(/\s+/);
    if (nombre) directivas.set(nombre, fuentes);
  }
  return directivas;
}
const politica = parsear(lineaCsp?.slice('Content-Security-Policy:'.length) ?? '');

test('_headers: la CSP existe en el bloque /* y cabe en una línea de Cloudflare', () => {
  assert.equal(lineasHeaders[0], '/*');
  assert.ok(lineaCsp, 'falta Content-Security-Policy en el bloque /*');
  assert.ok(lineaCsp.length < 2000, `la línea mide ${lineaCsp.length} (límite de Cloudflare: 2000)`);
  assert.ok(lineasHeaders.filter((l) => l.trim() && !l.startsWith(' ')).length <= 100, 'más de 100 reglas');
});

test('_headers: conserva las demás cabeceras de seguridad', () => {
  const nombres = bloqueGlobal.map((l) => l.split(':')[0]);
  for (const n of ['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'X-Frame-Options', 'Strict-Transport-Security']) {
    assert.ok(nombres.includes(n), `falta ${n}`);
  }
});

test('CSP: script-src sin unsafe-inline, unsafe-eval ni comodines, con orígenes exactos', () => {
  const scripts = politica.get('script-src');
  assert.deepEqual(scripts, ["'self'", 'https://static.cloudflareinsights.com']);
});

test('CSP: ninguna directiva admite unsafe-eval, comodines, data:, blob: ni http:', () => {
  for (const [nombre, fuentes] of politica) {
    for (const f of fuentes) {
      assert.notEqual(f, "'unsafe-eval'", `${nombre}: unsafe-eval`);
      assert.ok(!f.includes('*'), `${nombre}: comodín en ${f}`);
      assert.ok(!/^(data|blob|http|ws|filesystem):/.test(f), `${nombre}: esquema abierto ${f}`);
    }
  }
});

test("CSP: 'unsafe-inline' solo en style-src-attr (deuda documentada)", () => {
  for (const [nombre, fuentes] of politica) {
    if (nombre === 'style-src-attr') continue;
    assert.ok(!fuentes.includes("'unsafe-inline'"), `${nombre} permite unsafe-inline`);
  }
  assert.deepEqual(politica.get('style-src-attr'), ["'unsafe-inline'"]);
});

test('CSP: orígenes exactos y solo los que el sitio usa', () => {
  assert.deepEqual(politica.get('style-src'), ["'self'", 'https://fonts.googleapis.com']);
  assert.deepEqual(politica.get('font-src'), ['https://fonts.gstatic.com']);
  assert.deepEqual(politica.get('img-src'), ["'self'"]);
  assert.deepEqual(politica.get('connect-src'), ["'self'", 'wss://decidelo.app', 'https://cloudflareinsights.com']);
  assert.deepEqual(politica.get('default-src'), ["'self'"]);
});

test('CSP: bloquea plugins, base y formularios ajenos y el embebido en otros sitios', () => {
  assert.deepEqual(politica.get('object-src'), ["'none'"]);
  assert.deepEqual(politica.get('base-uri'), ["'self'"]);
  assert.deepEqual(politica.get('form-action'), ["'self'"]);
  assert.deepEqual(politica.get('frame-ancestors'), ["'self'"]);
});

// --- HTML construido -------------------------------------------------------
function paginas(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    return e.isDirectory() ? paginas(ruta) : ruta.endsWith('.html') ? [ruta] : [];
  });
}
const dist = join(RAIZ, 'dist');
const html = existsSync(dist) ? paginas(dist) : [];

test('dist/: hay páginas construidas', () => {
  assert.ok(html.length >= 60, `solo ${html.length} páginas: ¿se ejecutó el build?`);
});

test('dist/: ninguna página lleva <script> ni <style> en línea, on*= ni javascript:', () => {
  const fallos = [];
  for (const archivo of html) {
    const texto = readFileSync(archivo, 'utf8');
    for (const m of texto.matchAll(/<script\b([^>]*)>/gi)) {
      const atributos = m[1];
      if (/\bsrc\s*=/.test(atributos)) continue;
      // JSON-LD es un bloque de datos: el navegador no lo ejecuta y la CSP no lo cuenta.
      if (/type\s*=\s*["']application\/ld\+json["']/i.test(atributos)) continue;
      fallos.push(`${archivo}: <script> en línea`);
    }
    if (/<style\b/i.test(texto)) fallos.push(`${archivo}: <style> en línea`);
    // Atributos de eventos dentro de etiquetas (no en texto de un artículo).
    for (const m of texto.matchAll(/<[a-z][^>]*\s(on[a-z]+)\s*=/gi)) fallos.push(`${archivo}: atributo ${m[1]}=`);
    if (/(?:href|src|action|formaction)\s*=\s*["']\s*javascript:/i.test(texto)) fallos.push(`${archivo}: javascript:`);
  }
  assert.deepEqual(fallos, []);
});

test('dist/: todo <script src> y <link rel=stylesheet> es del propio sitio o de un origen permitido', () => {
  const permitidos = ['https://fonts.googleapis.com/'];
  const fallos = [];
  for (const archivo of html) {
    const texto = readFileSync(archivo, 'utf8');
    for (const m of texto.matchAll(/<script\b[^>]*\bsrc\s*=\s*"([^"]+)"/gi)) {
      if (!m[1].startsWith('/')) fallos.push(`${archivo}: script externo ${m[1]}`);
    }
    for (const m of texto.matchAll(/<link\b[^>]*\brel\s*=\s*"stylesheet"[^>]*\bhref\s*=\s*"([^"]+)"/gi)) {
      if (!m[1].startsWith('/') && !permitidos.some((p) => m[1].startsWith(p))) fallos.push(`${archivo}: hoja externa ${m[1]}`);
    }
    for (const m of texto.matchAll(/<link\b[^>]*\bhref\s*=\s*"(https:\/\/fonts\.googleapis\.com[^"]*)"[^>]*\brel\s*=\s*"stylesheet"/gi)) {
      if (!permitidos.some((p) => m[1].startsWith(p))) fallos.push(`${archivo}: hoja externa ${m[1]}`);
    }
  }
  assert.deepEqual(fallos, []);
});

test('dist/: los archivos que el HTML referencia como script del sitio existen', () => {
  const faltan = [];
  for (const archivo of html) {
    const texto = readFileSync(archivo, 'utf8');
    for (const m of texto.matchAll(/<script\b[^>]*\bsrc\s*=\s*"(\/[^"]+)"/gi)) {
      if (!existsSync(join(dist, m[1]))) faltan.push(`${archivo}: ${m[1]}`);
    }
  }
  assert.deepEqual(faltan, []);
});

// --- Worker ----------------------------------------------------------------
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { default: worker } = await import('../worker/index.js');
hooks.deregister();

function envConSala(respuesta) {
  return { SALAS: { idFromName: (c) => c, get: () => ({ fetch: () => respuesta() }) } };
}

test('Worker: toda respuesta JSON lleva las cabeceras de seguridad (200, 400, 403, 404, 405, 426, 429)', async () => {
  const origen = { origin: 'https://decidelo.app' };
  const casos = [
    new Request('https://decidelo.app/api/otra', { headers: origen }),
    new Request('https://decidelo.app/api/impostor/salas', { method: 'GET', headers: origen }),
    new Request('https://decidelo.app/api/impostor/salas', { method: 'POST' }),
    new Request('https://decidelo.app/api/impostor/salas', { method: 'POST', headers: origen, body: '{}' }),
    new Request('https://decidelo.app/api/impostor/salas/ABCDE/ws', { headers: origen }),
    new Request('https://decidelo.app/api/impostor/salas/ABCDE/ws', { headers: { upgrade: 'websocket' } }),
    new Request('https://decidelo.app/api/impostor/salas/ABCDE/ws', { headers: { ...origen, upgrade: 'websocket' } }),
    new Request('https://decidelo.app/api/impostor/salas', {
      method: 'POST', headers: origen, body: JSON.stringify({ nombre: 'Ana' }),
    }),
  ];
  const estados = new Set();
  for (const peticion of casos) {
    const env = envConSala(() => new Response(JSON.stringify({ codigo: 'ABCDE', token: 't' })));
    const r = await worker.fetch(peticion, env);
    estados.add(r.status);
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'", `${peticion.url} ${r.status}`);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    assert.match(r.headers.get('permissions-policy'), /geolocation=\(\)/);
  }
  for (const e of [201, 400, 403, 404, 405, 426]) assert.ok(estados.has(e), `no se probó un ${e}: ${[...estados]}`);
});

test('Worker: una respuesta 429 del limitador también las lleva', async () => {
  const env = {
    LIMITE_SALAS: { limit: async () => ({ success: false }) },
    ...envConSala(() => new Response('{}')),
  };
  const r = await worker.fetch(new Request('https://decidelo.app/api/impostor/salas', {
    method: 'POST', headers: { origin: 'https://decidelo.app' }, body: JSON.stringify({ nombre: 'Ana' }),
  }), env);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('content-security-policy'));
});
