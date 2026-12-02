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

Definidas en `public/_headers` para todas las rutas. Hoy no hay una prueba que las vigile.

| Cabecera | Valor |
| --- | --- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`. **2026-11-28 · auditado y aprobado (2026-11-29)** |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Cámara, micrófono, geolocalización y pagos desactivados |
| `Content-Security-Policy` | **No definida** (ver §7) |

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

**Regla: cada binding `ratelimits` de la cuenta necesita un `namespace_id` propio.** El número es único por cuenta de Cloudflare, no por Worker: si dos Workers lo repiten, es probable que compartan contadores y los visitantes de un sitio gasten el cupo del otro. `LIMITE_SALAS` usa `730101` y `LIMITE_CONEXIONES` usa `730102` (antes `1001` y `1002`, que también usa otro Worker de la cuenta). No reutilizar estos números en otros Workers. Cambiar un `namespace_id` reinicia sus contadores, lo cual es inocuo (los contadores duran 60 s). Que el contador deje de compartirse solo se confirma en producción, tras el despliegue.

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
2. Definir una CSP (hoy no hay). Cambio de código; hay que contar con los scripts en línea de Astro.
3. Decidir si se desactivan `workers_dev` y `preview_urls` para no tener una copia en otra dirección. Cuidado: el nombre `azares` está atado al dominio.
4. Añadir Dependabot y un paso de revisión de dependencias al CI.
5. Una prueba que vigile las cabeceras de `_headers`, como la de CR7.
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
| 2026-12-02 | `namespace_id` de los límites de peticiones cambiados de `1001`/`1002` a `730101`/`730102` para no compartir contadores con otro Worker de la cuenta. **Pendiente de auditoría, sin desplegar.** |
| 2026-11-28 | Implementados los controles de Origin, TLS de indexación, exclusión de la credencial, límites de XLSX y HSTS con `includeSubDomains`. auditados y aprobados (2026-11-29). |
