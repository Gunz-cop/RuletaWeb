# Seguridad aplicada

Registro vivo de los controles de seguridad que **ya están aplicados** en `decidelo.app`, para no repetir la auditoría cada vez que alguien pregunte «¿qué tenemos?». Se consulta aquí primero; solo se va a Cloudflare o al código para confirmar un dato dudoso.

- **Referencia:** OWASP ASVS 5.0. Los capítulos se citan de forma orientativa; todavía no hay una matriz formal requisito por requisito.
- **Alcance:** este repo (sitio estático y Worker `azares`) y la zona `decidelo.app` de Cloudflare.
- **Regla de mantenimiento:** quien cambie un control (en el repo o en la zona) actualiza la tabla y la fecha en la misma tarea. Lo no comprobado va en «Sin verificar», nunca en las tablas de arriba.
- **Última revisión completa:** 2026-11-28. Origen: lectura del código y de la API de Cloudflare ese día.

## 1. Zona de Cloudflare (`decidelo.app`)

Se cambia en el panel o por la API, no en el repo. Valores leídos de la API el 2026-11-28.

| Control | Estado | ASVS (orientativo) |
| --- | --- | --- |
| Modo SSL/TLS | Full (strict). Estaba en Flexible; cambiado el 2026-11-28 | Comunicaciones |
| Always Use HTTPS | Activado | Comunicaciones |
| TLS mínimo | 1.2. Estaba en 1.0; cambiado el 2026-11-28. TLS 1.3 activo | Comunicaciones |
| Automatic HTTPS Rewrites | Activado | Comunicaciones |
| Encrypted Client Hello | Activado | Comunicaciones |
| HSTS | Lo envía el repo (`public/_headers`), no el ajuste de la zona. La rama de implementación añade `includeSubDomains` (ver §3) | Comunicaciones |
| DNSSEC | Activado el 2026-11-28 (de `disabled` a `pending`). El dominio está en Cloudflare Registrar, que publica el registro DS solo. **Confirmar que pasó a `active`** | Configuración |
| Reglas gestionadas del WAF (conjunto gratuito) | Activas | Configuración |
| Protección DDoS de capa 7 | Activa | Disponibilidad |
| Normalización de peticiones | Activa | Validación |
| Browser Integrity Check | Activado | Configuración |
| Nivel de seguridad | Medio | Configuración |
| Dominios del Worker | `decidelo.app` y `www.decidelo.app` apuntan al Worker `azares` (dominios personalizados; el tráfico no sale de Cloudflare) | Configuración |
| `www` | Redirige con 301 a `https://decidelo.app/` | Configuración |
| Correo: SPF, DKIM y DMARC | SPF y DKIM de Email Routing; DMARC `p=reject` | Configuración |

## 2. Worker y despliegue (en el repo)

| Control | Dónde | Estado |
| --- | --- | --- |
| `run_worker_first: ["/api/*"]`: solo `/api/*` pasa por el Worker; el resto sale de `dist/` | `wrangler.jsonc` | Aplicado |
| Registro de peticiones del Worker | `wrangler.jsonc` (`observability`) | Activado |
| Despliegue solo desde `main` por Cloudflare; el CI de GitHub solo avisa y no despliega | `AGENTS.md` §3 | Aplicado |
| El nombre del Worker (`azares`) no se cambia: está atado al dominio | `wrangler.jsonc` | Regla vigente |
| URL `workers.dev` y vistas previas | `wrangler.jsonc` no los desactiva (`workers_dev` y `preview_urls` sin definir) | **Pendiente** (ver §7) |

## 3. Cabeceras de seguridad (en el repo)

Definidas en `public/_headers` para todas las rutas que sirve Cloudflare desde `dist/` (páginas, `/_astro/*`, imágenes, 404 y redirecciones del propio servicio de archivos). `tests/csp.test.mjs` vigila la CSP y que el HTML construido no tenga código en línea; corre dentro de `npm test`. **Rama `seguridad/ruleta-csp`: pendiente de auditoría, sin desplegar.**

| Cabecera | Valor |
| --- | --- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Cámara, micrófono, geolocalización y pagos desactivados |
| `Content-Security-Policy` | Una sola línea (356 caracteres; el límite de Cloudflare es 2000), **sin hashes y sin `'unsafe-inline'` ni `'unsafe-eval'` en `script-src`**: `default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self' wss://decidelo.app https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`. **Pendiente de auditoría, sin desplegar** |

### CSP: cómo se sostiene y por qué así

- **Sin código en línea en el HTML.** Se eligió eliminarlo (como en CR7) en vez de poner hashes por página en `_headers`: el sitio tiene 68 páginas y el límite de Cloudflare es de 100 reglas, además de que cada edición de un script cambiaría el hash. `astro.config.mjs` fija `build.inlineStylesheets: 'never'` y `vite.build.assetsInlineLimit: 0`; el único `<script is:inline>` que había (el respaldo ES5 de Amigo Secreto) pasó a `public/amigo-secreto-respaldo.js`, y los dos scripts del `Layout` se unieron en uno. Quedan `<script type="application/ld+json">` (bloques de datos que el navegador no ejecuta, la CSP no los cuenta).
- **Coste de rendimiento (medido en el build, no en red real).** HTML de las 68 páginas: 2 880 140 → 2 665 043 bytes (−7,5 %). Por página, el HTML baja unos 3 KB (≈1 KB comprimido; el artículo de amigo-secreto y los números, más). A cambio, las hojas pequeñas que Astro metía en el HTML (p. ej. `HubGrid`, `SeoArticle`) y los scripts de `Layout` ahora son archivos en `/_astro/` con caché inmutable de un año: en la primera visita hay 2 peticiones de CSS y 1 de JS más (por ejemplo, la ruleta pasa de 2 CSS + 1 JS a 4 CSS + 2 JS; los scripts son módulos diferidos y no bloquean el pintado, las hojas sí) y después ninguna, por la caché `/_astro/*` ya existente. El CSS total pasa de 160 211 a 176 066 bytes en `dist/_astro` (se repiten los trozos compartidos ya no duplicados dentro de cada HTML). El orden de la cascada es idéntico en las 68 páginas (comparado antes y después, regla por regla, en orden de documento).
- **`style-src-attr 'unsafe-inline'` es deuda conocida.** Hay unos 1 600 atributos `style="…"` en el marcado (variables CSS por elemento y similares). Quitarlos exige tocar diseño y marcado de todas las herramientas; no se hizo. Efecto: un atacante que inyecte HTML podría poner estilos en un elemento, pero no ejecutar script. `style-src` (hojas y `<style>`) sí está cerrado a `'self'` y Google Fonts. El JS del sitio cambia estilos con `element.style.x = …`, que la CSP no restringe.
- **`wss://decidelo.app` explícito en `connect-src`.** `'self'` ya cubre el WebSocket en navegadores modernos; Safari anterior a 15.4 no lo hacía.
- **Cloudflare Web Analytics.** Los dos orígenes del beacon están permitidos por decisión del dueño. El beacon no se ve en el repo: lo inyecta Cloudflare.
- **Respuestas del Worker (`/api/*`).** `public/_headers` no llega a ellas. `worker/index.js` añade a cada respuesta JSON (200, 201, 400, 403, 404, 405, 426, 429, 500, 503) `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` y HSTS. **Sin CSP quedan:** la respuesta `101` de la subida a WebSocket (lleva el socket dentro y no es un documento; no se reconstruye para no perderlo) y cualquier respuesta que el propio Cloudflare genere antes de llegar al Worker o al servicio de archivos (páginas de error de la plataforma, la redirección 301 de `www` hecha por la zona).

El inventario de zona del 2026-11-28 identifica a `www` como único subdominio. Una comprobación pública por HTTPS el mismo día devolvió 200 para el dominio raíz y 301 para `www`, con destino `https://decidelo.app/`.

## 4. El Impostor: la única parte con servidor (`/api/impostor/salas`)

Controles confirmados en `worker/index.js` y `worker/sala.js`. Detalle de protocolo en [`sdd-impostor.md`](sdd-impostor.md).

| Control | Estado |
| --- | --- |
| Lista de orígenes para crear salas y abrir WebSockets en `worker/index.js` | Solo `https://decidelo.app` y `https://www.decidelo.app`. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| Sin cuentas: ningún dato personal; solo un nombre de jugador normalizado | Por diseño |
| Límite por IP al crear salas (10 por minuto) y al abrir WebSockets (60 por minuto), con respuesta 429 | Aplicado |
| El código de sala lo elige el servidor (aleatorio) y se normaliza antes de usarlo | Aplicado |
| Cada jugador entra con un token propio; las reconexiones se validan con ese token | Aplicado |
| Cada jugador recibe solo su vista (`vistaPara`); el estado completo (roles y tokens) no se difunde | Aplicado |
| Tamaño máximo de mensaje 2048 caracteres; mensajes mal formados se ignoran | Aplicado |
| Límite de ritmo de mensajes y máximo de 64 sockets por sala | Aplicado |
| La sala se borra sola a las 6 horas sin actividad (alarma del Durable Object) | Aplicado |
| El servidor no decide reglas del juego; solo guarda y reenvía | Por diseño |

Los navegadores envían `Origin` al abrir el WebSocket y al hacer el POST de creación. Ambas rutas devuelven 403 si falta la cabecera o el valor queda fuera de la lista. Los clientes de línea de comandos deben enviarla explícitamente. `npm run preview:cf` arranca Wrangler en local con `IMPOSTOR_DESARROLLO=1` y permite `http://localhost:<puerto>`. Abre la vista previa con `localhost` en el navegador.

## 5. Datos, privacidad y cadena de suministro

| Control | Estado |
| --- | --- |
| Resto del sitio: HTML estático sin formularios ni base de datos | Por diseño |
| Dependencias de producción: solo `astro` y `@astrojs/sitemap`. Los avisos de `npm audit` (`svgo`, `miniflare`) son de build y no llegan al navegador; no se usa `audit fix --force` (`AGENTS.md` §5) | Aceptado y documentado |
| CI en GitHub Actions (`ci.yml`): `npm test` y `npm run test:estado` | Aplicado |
| `package-lock.json` versionado | Aplicado |
| Verificación TLS en el script manual `scripts/google-indexing.js` | Eliminada la asignación que desactivaba la verificación de Node. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| Exclusión de `service-account.json` | Añadida a `.gitignore`. `git ls-files` no encontró archivos versionados con ese nombre. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| Límites de importación XLSX en Amigo Secreto | Máximo de 1024 entradas y 20 MiB de tamaño sin comprimir acumulado en el directorio central. Se cancela el flujo si supera el tamaño declarado de la entrada. El error usa el aviso existente que sugiere guardarlo como CSV. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| Dependabot (`.github/dependabot.yml`) | **No existe** |

## 6. Cambios de esta revisión (2026-11-28)

- SSL de Flexible a Full (strict). Comprobado antes: no hay registros que apunten a servidores externos; `decidelo.app` y `www` son dominios del Worker.
- TLS mínimo de 1.0 a 1.2.
- DNSSEC activado (`pending`, a la espera del DS).
- Comprobado después: `https://decidelo.app` responde 200, `www` redirige con 301 y `http://` redirige con 301.

## 6b. Auditoría y verificación en producción (2026-11-29)

La hizo un auditor distinto de quien implementó (implementó Codex). Se ejecutó la batería completa (`npm test`, código 0) y `test:sala` contra el Worker real (22 sockets, partida completa, hibernación y reconexión). Se reprodujo el `Origin` con el Worker en local sin la variable de desarrollo, y el tope del XLSX con ZIP fabricados: en `main` una «bomba» de 200 MB y otra que miente sobre su tamaño se aceptaban; en la rama se rechazan las dos, y un archivo legítimo de 15 MB sigue aceptándose. Integrado a `main` el 2026-11-29 y comprobado en producción:

| Qué | Resultado |
| --- | --- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `POST /api/impostor/salas` con `Origin` ajeno y sin `Origin` (5 intentos) | 403 `origen` |
| `POST` con `Origin: https://decidelo.app` y cuerpo vacío | Pasa el filtro y responde 400 «Escribe tu nombre» (no crea sala) |
| WebSocket con `Origin` ajeno y sin `Origin` | 403 |
| WebSocket con `Origin: https://decidelo.app` | 101 |
| Sin `Upgrade` | 426 (sin cambios) |
| `/`, `/ruleta`, `/impostor`, `/amigo-secreto`, `/moneda` | 200 |

**Incidentes de la verificación (del auditor):**
1. Durante la prueba se creó **una sala real** en producción (`POST` sin `Origin` que devolvió 201). Las salas se borran solas a las 6 horas sin actividad; no requiere acción.
2. Ese 201 ocurrió dentro del primer minuto tras el despliegue, con el filtro ya activo en otras peticiones. Cinco repeticiones posteriores dieron 403. Lo más probable es que la nueva versión del Worker no estuviera propagada del todo en ese instante; no se pudo demostrar.

**No verificado:** el Excel real de un usuario con el tope en un navegador de producción, y el botón «importar» de Amigo Secreto de extremo a extremo. HSTS con `includeSubDomains` queda comprometido para los navegadores que ya lo vieron durante un año; los subdominios conocidos (`www`, el CNAME de verificación de Bing y `cf-bounce` para correo) no sirven web sin HTTPS.

## 7. Pendientes

Ordenados por valor frente a esfuerzo. Al resolver uno, se mueve a la tabla que corresponda con su fecha.

1. Confirmar que DNSSEC pasó a `active` y anotar la fecha.
2. ~~Definir una CSP~~ Hecho en la rama `seguridad/ruleta-csp` (§3), **pendiente de auditoría y de desplegar**. Queda la deuda de `style-src-attr 'unsafe-inline'` (atributos `style=""`) y, cuando haya tiempo, valorar un modo `Content-Security-Policy-Report-Only` en producción antes de dar la política por buena.
3. Decidir si se desactivan `workers_dev` y `preview_urls` para no tener una copia en otra dirección. Cuidado: el nombre `azares` está atado al dominio.
4. Añadir Dependabot y un paso de revisión de dependencias al CI.
5. ~~Una prueba que vigile las cabeceras de `_headers`~~ Para la CSP existe `tests/csp.test.mjs` (en la misma rama). Las demás cabeceras solo se comprueban por nombre.
6. Reglas personalizadas en la zona (por ejemplo, límite de peticiones adicional sobre `/api/*`). Hoy no hay ninguna.

## XML y XXE (revisado 2026-11-28)

**Conclusión: no hay XXE en el servidor; hay un parser de XML en el navegador.** El Worker (`worker/index.js`) solo recibe JSON.

| Dónde | Qué hace | Riesgo |
| --- | --- | --- |
| `src/scripts/amigo-secreto-xlsx.js` | Lee un `.xlsx` que la persona elige (un ZIP con XML) y lo analiza con `DOMParser` en **su propio navegador**; toma tres columnas de la primera hoja | **Bajo.** Los navegadores no resuelven entidades externas, así que no hay XXE. Los textos se pintan con `textContent`, no con `innerHTML` (regla del proyecto), así que no hay XSS |

**Cloudflare:** no hay un ajuste gratuito que configure parsers de XML. XXE se evita en el parser. En este repo no hace falta una regla de zona, porque ningún endpoint acepta XML.

## Identidad: JWT, SAML y SSO (revisado 2026-11-28)

**Este sitio no tiene inicio de sesión**, así que no usa JWT, SAML ni SSO para personas. Hay un único uso de JWT, y es de salida:

| Dónde | Qué hace | Riesgo |
| --- | --- | --- |
| `scripts/google-indexing.js` (`npm run index`, manual; no corre en el build ni en el CI) | Firma a mano un JWT RS256 con la clave de una cuenta de servicio de Google para avisar a la API de indexación | El script usa la verificación TLS de Node (ver §5) |
| Credencial | Se lee de `service-account.json` o de las variables `GOOGLE_CLIENT_EMAIL` y `GOOGLE_PRIVATE_KEY` (también carga un `.env`) | `.env*` y `service-account.json` están en `.gitignore` (ver §5) |

## Regla: HSTS con `includeSubDomains` y subdominios nuevos

Este sitio envía `Strict-Transport-Security` con `includeSubDomains` en `public/_headers`. Los navegadores que lo han visto **obligan a usar HTTPS en el dominio y en todos sus subdominios** durante la duración de `max-age`, y sin opción de «continuar de todos modos» si el certificado falla. No se puede retirar a los visitantes que ya lo guardaron: solo caduca (o se renueva con `max-age=0` cuando vuelven a visitar el sitio por HTTPS).

**Antes de crear cualquier subdominio** (por ejemplo `dev.`, `panel.`, `staging.`): comprobar que sirve HTTPS con un certificado válido. En Cloudflare, el certificado gratuito cubre el dominio y **un solo nivel** de subdominio (`panel.dominio.com` sí; `a.panel.dominio.com` no, saldría con error de certificado y quedaría inaccesible). Un servidor propio solo con HTTP, un panel de una máquina local o un host de un tercero sin HTTPS dejarían de abrirse en los navegadores que ya visitaron el sitio. No añadir `preload` sin una decisión expresa del dueño.

## Sin verificar

No se comprobó en esta revisión; no se debe dar por aplicado ni por ausente:

- **CSP (rama `seguridad/ruleta-csp`).** Probada solo en Chromium (Playwright) contra `wrangler dev` con el `dist/` construido: 64 cargas de página (16 páginas × 1280 y 390 px × claro y oscuro), 171 clics y una sala del Impostor creada y unida desde dos navegadores por WebSocket, con 0 eventos `securitypolicyviolation` y 0 errores de CSP en consola; un `<script>` en línea, `onerror=`, `javascript:`, `eval`, `new Function`, un script ajeno y un `<style>` inyectado quedan bloqueados. **No se verificó:** Safari ni Firefox (el WebSocket bajo `connect-src` en Safari anterior a 15.4); si Cloudflare, al desplegar, **inyecta algo propio** (el beacon de Web Analytics, Rocket Loader, Email Address Obfuscation, scripts de Bot Management) que la política bloquee; si la **caché de borde** sirve páginas viejas con la CSP nueva o al revés durante el despliegue; el **beacon** real (la red externa estaba bloqueada en la prueba: `static.cloudflareinsights.com` y `cloudflareinsights.com` solo se comprobaron como texto de la política); Google Fonts reales (también bloqueados en la prueba); y el WebSocket contra `decidelo.app` real (se probó contra `localhost`, que lo cubre `'self'`, no `wss://decidelo.app`).

- Inventario DNS actual de la zona por consulta directa. Para HSTS se usó el inventario registrado y se comprobó el HTTPS público de los dos hosts conocidos.
- Llamada autenticada a la API de indexación de Google con la verificación TLS de Node.
- Prueba manual de una partida del Impostor con dos navegadores reales en producción.
- Aplicaciones y políticas de Cloudflare Access (el token no mostró ese permiso).
- Reglas del WAF a nivel de cuenta y ajustes de Bot Fight Mode.
- Revisión línea por línea de `worker/sala.js` y de la lógica de `src/scripts/impostor-logica.js`.
- Si existe una URL `azares.<cuenta>.workers.dev` activa.
- Protección de la rama `main` y accesos al repositorio en GitHub.
- Escaneo completo (ASVS por requisito, pruebas de intrusión o análisis de dependencias). Está por decidir si se hace.

## Historial

| Fecha | Cambio |
| --- | --- |
| 2026-11-28 | Primera versión. SSL a strict, TLS mínimo 1.2 y DNSSEC activado (pendiente de confirmar). |
| 2026-11-28 | Añadida la revisión de XML y XXE. |
| 2026-11-28 | Anotado el uso de JWT de salida y la verificación TLS desactivada en `google-indexing.js`. |
| 2026-11-29 | Auditados, integrados a `main` y verificados en producción (Origin, HSTS con subdominios, tope de XLSX probado fuera de producción). |
| 2026-12-02 | CSP sin `unsafe-inline` ni `unsafe-eval` en `script-src` (sin hashes: se eliminó el código en línea), cabeceras de seguridad en las respuestas JSON del Worker y prueba `tests/csp.test.mjs`. Rama `seguridad/ruleta-csp`: **pendiente de auditoría, sin desplegar**. |
| 2026-11-28 | Implementados los controles de Origin, TLS de indexación, exclusión de la credencial, límites de XLSX y HSTS con `includeSubDomains`. auditados y aprobados (2026-11-29). |
