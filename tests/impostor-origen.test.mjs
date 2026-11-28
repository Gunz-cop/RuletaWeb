import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
// Node no proporciona la clase base de Cloudflare. Las rutas usan un
// binding SALAS simulado y no necesitan instanciar el Durable Object.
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

const rutas = [
  { ruta: '/api/impostor/salas', method: 'POST', destino: 'https://sala/crear', estado: 201 },
  { ruta: '/api/impostor/salas/ABCDE/ws', method: 'GET', destino: 'https://sala/ws', estado: 200 },
];

for (const { ruta, method, destino, estado } of rutas) {
  test(`valida Origin en ${method} ${ruta}`, async () => {
    const casos = [
      { host: 'https://decidelo.app', origin: 'https://decidelo.app', esperado: estado },
      { host: 'https://www.decidelo.app', origin: 'https://www.decidelo.app', esperado: estado },
      { origin: 'https://ejemplo.test', esperado: 403 },
      { origin: 'https://decidelo.app.ejemplo.test', esperado: 403 },
      { esperado: 403 },
      { origin: 'null', esperado: 403 },
      { origin: 'http://localhost:8787', esperado: 403 },
      { origin: 'http://localhost:8787', desarrollo: '1', esperado: estado },
      { origin: 'http://localhost.ejemplo.test:8787', desarrollo: '1', esperado: 403 },
    ];

    for (const { host = 'https://decidelo.app', origin, desarrollo, esperado } of casos) {
      const headers = new Headers();
      if (origin !== undefined) headers.set('origin', origin);
      if (method === 'GET') headers.set('upgrade', 'websocket');
      const body = method === 'POST' ? JSON.stringify({ nombre: 'Anfitriona' }) : undefined;
      const request = new Request(host + ruta, { method, headers, body });
      const env = { IMPOSTOR_DESARROLLO: desarrollo };
      if (esperado !== 403) {
        env.SALAS = {
          idFromName: (codigo) => codigo,
          get: () => ({
            fetch: (solicitud) => {
              assert.equal(solicitud.url ?? solicitud, destino);
              return new Response();
            },
          }),
        };
      }
      const respuesta = await worker.fetch(request, env);
      assert.equal(respuesta.status, esperado, `Origin: ${origin}, desarrollo: ${desarrollo}`);
      if (esperado === 403) assert.deepEqual(await respuesta.json(), { error: 'origen' });
    }
  });
}
