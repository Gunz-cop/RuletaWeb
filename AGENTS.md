# AGENTS.md

Guía para cualquier agente de código que trabaje en este repositorio.
Es agnóstica de herramienta: sirve para Claude Code, Cursor, Codex, Copilot
o cualquier otro. Si tu herramienta busca un archivo con otro nombre, ese
archivo debe limitarse a apuntar aquí en lugar de duplicar contenido.

Este archivo es la guía de trabajo: stack, comandos, arquitectura, reglas
del proyecto. La referencia visual — tokens, escala de espaciado y
tipografía, la estética del sitio y cómo decidir entre CSS propio y
utilidad de Tailwind — vive en **[DESIGN.md](./DESIGN.md)**.

---

## Qué es este proyecto

**Decídelo.app** (https://decidelo.app) es un hub de herramientas de decisión
aleatoria: ruleta, dados, moneda, equipos, amigo secreto, temporizador y
otras. Todo se ejecuta en el navegador del visitante. No hay base de datos,
ni cuentas de usuario, ni estado en servidor, con **una única excepción**: el
juego del impostor (`/impostor`), que necesita que los celulares de varios
jugadores se enteren unos de otros y por eso tiene un Worker con salas
efímeras (regla 3 bis). Cualquier otra herramienta sigue siendo cliente puro.

El repositorio se llama `RuletaWeb` por razones históricas: nació siendo
solo la ruleta. El nombre del producto es Decídelo.app.

### Contexto de uso real

La herramienta con tracción medible es **amigo secreto**, con uso
concentrado en Colombia y picos de cientos de visitas diarias incluso fuera
de temporada. La temporada fuerte es noviembre y diciembre. Buena parte del
tráfico es móvil, en redes que no siempre son rápidas: **el peso de página
es un requisito de producto, no una optimización opcional.**

---

## Stack

| Pieza | Versión | Notas |
|---|---|---|
| Astro | 7.x | `output: 'static'`, sin adaptador SSR |
| Tailwind CSS | 4.x | Plugin de Vite, en convivencia con CSS propio |
| @astrojs/sitemap | 3.x | Sitemap filtrado, ver más abajo |
| sharp | 0.35.x | Optimización de imágenes en build |
| wrangler | 4.x | Desarrollo, despliegue manual y el Worker del impostor en local |
| Cloudflare Workers + Durable Objects | — | Solo `worker/`, solo el impostor. Ver regla 3 bis |

No hay framework de UI (ni React, ni Vue, ni Svelte). La interactividad es
**JavaScript vanilla** en `src/scripts/`. Esto es deliberado: mantiene el
sitio en HTML estático que carga rápido en móvil. **No introduzcas un
framework de UI sin que se haya pedido explícitamente.**

### Comandos

```bash
npm run dev          # servidor de desarrollo
npm run build        # build de producción a dist/
npm run preview      # previsualiza el build con Astro
npm run preview:cf   # previsualiza en el runtime real de Cloudflare (aquí sí funciona el impostor; con `npm run dev` y `preview` no hay Worker)
npm run deploy       # build + despliegue manual con wrangler
npm test             # build + paridad de tokens + snapshots de CSS
npm run test:update  # reescribe la línea base de snapshots
npm run test:visual  # compara capturas contra main (lento, dos builds)
npm run test:estado  # estilos computados tras pulsar (modo foco, pestañas)
npm run test:sala    # impostor de punta a punta: wrangler dev + 22 sockets (necesita dist/)
```

No hay linter. Los tests que hay vigilan el CSS, que es lo único que puede
romperse en silencio en un sitio sin backend, y corren en CI en cada push.

### Qué comprueban los tests

`tests/csp.test.mjs` (en `npm test`) vigila la Content-Security-Policy de
`public/_headers` y que el HTML construido **no lleve `<script>` ni `<style>`
en línea, ni `on*=`, ni `javascript:`**. La política no usa hashes: por eso
`astro.config.mjs` fija `inlineStylesheets: 'never'` y `assetsInlineLimit: 0`.
Un script nuevo va siempre a archivo (`src/scripts/` o, si debe ser ES5 sin
bundler, `public/` con `<script is:inline src>`), y un evento se engancha con
`addEventListener`, nunca con `onclick=`. Ver `docs/seguridad-aplicada.md` §3.

`scripts/token-parity.mjs` compara los tokens de `:root` en `global.css`
con los del `@theme` de `tailwind.css`. Los nombres no coinciden entre los
dos archivos, así que la correspondencia va escrita en el propio script. Si
cambias un color en un sitio y no en el otro, falla.

`scripts/class-collisions.mjs` avisa cuando una clase del proyecto se llama
igual que una utilidad de Tailwind. Como las utilidades se importan sin capa
para poder ganarle a `global.css`, en un empate de especificidad gana
Tailwind y la clase propia deja de hacer lo que dice, sin error de build. Las
colisiones ya revisadas están en la constante `ACEPTADAS` del script, cada
una con su motivo. Hubo una sexta, `.container`, que no era
inofensiva: la utilidad de Tailwind pisaba el `max-width: 1200px` del
proyecto con su propia escala. Se resolvió renombrando la clase propia a
`.wrap`, que es lo que hay que hacer con una colisión de verdad: quitarle
el nombre disputado a uno de los dos, no taparla con especificidad.

`scripts/css-snapshot.mjs` recoge, página por página, todas las reglas que
el navegador va a aplicar, y las compara con `tests/css-snapshots/`. Recoge
tanto las hojas enlazadas con `<link>` como el `<style>` que Astro inlinea
(hoy, con `inlineStylesheets: 'never'`, no debería haber ninguno; la prueba de
CSP lo exige): con `'auto'`, una hoja que baja de 4 KB deja de existir
como archivo y viaja dentro del HTML. **Mirar solo `dist/_astro/*.css`
engaña**: una página puede quedarse sin su `.css` y estar perfecta.

Los selectores scopeados por Astro se guardan con `[S]` en lugar del hash
`data-astro-cid-XXXX`, que cambia cada vez que se edita el archivo.

`scripts/estado-dom.mjs` es el único que mira estados que hay que provocar:
pulsa el modo foco, oculta una opción de la ruleta, **gira la ruleta de
verdad** para ver el resultado y el ganador marcado, y compara los estilos
computados con `tests/estado-dom.json`. Un estado puede llevar `init`, un
código que se ejecuta en la página antes de cargar nada: la ruleta lo usa para
sembrar `localStorage` con el formato de antes del rediseño y para forzar el
azar de un giro (`crypto.getRandomValues` con una cola). No espera un tiempo fijo: repite la medición hasta
que los valores dejan de moverse y no queda ninguna transición CSS viva
en lo que mide, porque una transición a medias da `opacity: 0.998` y el
test parpadea (y una que aún no arrancó da dos lecturas iguales del valor
de partida: le pasaba al dado descartado de los dados). Cubre el fallo que ningún otro test
ve: cuando una regla deja de encontrar su elemento —por ejemplo al mover una
sección a un componente, que le cambia el hash de scope de Astro— el CSS se
sigue emitiendo igual, así que los snapshots no notan nada, pero el elemento
deja de recibir la regla. Corre en CI.

**No uses capturas de píxeles para estados de la home.** Se intentó: la
marquesina y el logo tienen animaciones infinitas y la ruleta gira con animaciones
cuyo ángulo depende del momento, así que dos capturas del mismo commit
diferían en miles de píxeles. Los estilos computados sí son estables. Y cada
estado necesita su propio contexto de navegador: el modo foco se recuerda, y
compartir contexto lo filtraba al estado siguiente.

Para la ruleta, `ganador-coincide-con-la-rueda` lee la matriz real del
rotor, calcula con `gajoBajoPuntero` qué gajo queda bajo el puntero y compara
su etiqueta con el texto del resultado (4 giros animados, uno por final, y 30 con movimiento reducido, con N = 1, 2 y 40); `rueda-entera-visible-*`
comprueba que la rueda se ve entera en los tres móviles de referencia y en
1280×720. Cubre amigo secreto —introduce participantes, hace el sorteo y comprueba
las filas de enlaces, en escritorio y a 390px— y también los dados: lanza
tres y mide el resultado y el historial, y en el estado
`suma-coincide-con-las-caras` lee la matriz 3D real de cada dado para
comprobar que la suma escrita es la de las caras que quedaron arriba (lo
que ninguna captura ni estilo computado puede ver); lo mismo hace
`rol-caras-coinciden-con-el-texto` con los dados de rol (D4 a D20) y con
una tirada escrita que mezcla tipos y lleva modificador, y lo mismo hace
`opciones-cara-coincide-con-el-texto` con el dado de opciones (el texto
escrito es el de la cara de arriba, también tras un «otra vez»); un dado
compartido por enlace tiene su propio estado y su invariante de acción
visible. También cubre la moneda (lanza y mide el resultado
y las filas del historial), el oráculo sí o no (consulta, enlace
compartido y una sacudida simulada con eventos `devicemotion` sintéticos
en un contexto táctil: la opción `contexto` de un estado pasa opciones
extra a `newContext`) y el **estándar móvil**: el invariante
`accionPrincipalVisible` comprueba que el botón principal de cada
herramienta migrada se ve sin scroll en los tres móviles de referencia (Android 360×560, iPhone SE 375×548, iPhone 393×659) (ver DESIGN.md,
"Responsive: mobile first"). Si un estado no llega a producirse —porque el CSS
que lo hace visible dejó de llegar, por ejemplo— eso se anota como fallo de
ese estado y los demás siguen corriendo, en vez de reventar el proceso.

`scripts/impostor-check.mjs` prueba las reglas del impostor sin red
(`src/scripts/impostor-logica.js`): una sala de 22, partidas enteras hasta que
gana alguien, empates, el anfitrión que modera y, sobre todo, que nadie vea lo
que no le toca (el impostor nunca recibe la palabra, nadie recibe un token
ajeno). Corre dentro de `npm test`. `scripts/impostor-sala-check.mjs` hace lo
mismo contra un Worker de verdad: arranca `wrangler dev`, mete 22 WebSockets,
juega una partida, reconecta a uno con su token y comprueba en los bytes que
cruzan el cable que la palabra no llega al impostor. Corre en CI como paso
aparte. Los estados del navegador de `/impostor` usan un `WebSocket` falso
(`socketFalso` en `scripts/lib/estados.mjs`) que entrega una sala armada.

`scripts/visual-diff.mjs` compara píxeles, que es lo que los otros dos no
hacen: construye la rama de referencia en un worktree aparte, fotografía las
13 páginas a 390, 768, 1280 y 1536px con Playwright, y señala dónde cambia
la imagen. **No guarda capturas de referencia en el repositorio**: serían
megabytes que caducan a cada retoque, así que la referencia se construye en
el momento. Cuesta dos builds, por eso no está en `npm test` ni en CI; se
lanza a mano con `npm run test:visual` antes de migrar una página.

Dos cosas que hace a propósito y conviene saber. Bloquea toda la red
externa, así que las capturas no llevan la tipografía real de Google Fonts
ni los anuncios: la comparación es justa porque las dos versiones se
capturan igual, pero no sirve para juzgar la tipografía. Y marca a mano los
elementos `.reveal` con `.revealed`, porque el observador de scroll no se
dispara en una captura de página completa.

Si un cambio de CSS es intencionado, revisa el diff que imprime el test
regla por regla y luego `npm run test:update`. Actualizar la línea base sin
leerla convierte el test en decoración.

---

## Arquitectura

```
src/
  pages/          Una ruta por herramienta (index.astro es el hub; la ruleta vive en ruleta.astro)
  scripts/        La lógica de cada herramienta, JS vanilla, un archivo por página
  components/     Header, Footer, HubGrid, SeoArticle, AdSlot y los objetos de cada herramienta (Coin, Wheel…)
  layouts/        Layout.astro (base) y BlogPost.astro
  content/blog/   52 posts en Markdown, organizados por categoría
  assets/blog/    Imágenes de cabecera, procesadas por Astro
  lib/            Utilidades compartidas
worker/           Solo el impostor: index.js (rutas /api/impostor) y sala.js (Durable Object)
  styles/         global.css (sistema propio) y tailwind.css (capa Tailwind)
  data/           adsenseEditorial.ts, listas de slugs editoriales
```

---

## Reglas del proyecto

### 1. Imágenes: siempre en `src/assets/`, nunca en `public/`

Astro **no procesa nada que esté en `public/`**: lo copia crudo. Una imagen
puesta ahí se sirve como el PNG de 1 MB que es. En `src/assets/` se sirve
como AVIF/WebP con `srcset` responsive, y la diferencia real medida en este
proyecto fue de **762 KB a 22 KB** por imagen en móvil.

Usa el componente `<Picture>` de `astro:assets` con `formats={['avif','webp']}`
y `fallbackFormat="webp"`. Si dejas que el fallback sea el formato original,
Astro emite también el PNG sin comprimir.

`src/lib/heroImages.ts` traduce las rutas del frontmatter de los posts
(`/blog/x.png`) a metadatos de imagen. Es lo que evita tener que reescribir
los 52 archivos de contenido. Si añades una imagen de blog, basta con
dejarla en `src/assets/blog/` y referenciarla con la misma convención.

**Cuidado:** el JSON-LD y las etiquetas Open Graph necesitan una URL
absoluta ya generada, no un `srcset`. Usa `getSocialImageUrl()` de
`heroImages.ts`. Referenciar `.src` del asset original obliga a Astro a
emitir el PNG pesado aunque ningún navegador vaya a descargarlo.

### 2. Tailwind convive con el CSS existente, no lo reemplaza

`src/styles/tailwind.css` está montado de una forma poco habitual y a
propósito. Léelo antes de tocarlo; lleva las razones escritas dentro. En
resumen:

- **No se importa el preflight.** Reseteaŕia el diseño que `global.css` ya
  define a mano.
- **Las utilidades se importan sin capa.** El CSS existente no está en
  capas, y en la cascada lo que no está en capa gana a lo que sí. Si las
  utilidades estuvieran en `@layer utilities`, `class="p-4"` perdería
  siempre contra `global.css`.
- **Los tokens están duplicados a propósito** entre `:root` de `global.css`
  y `@theme` de `tailwind.css`, con los mismos valores. Si cambias un color
  o un radio, **cámbialo en los dos sitios** o el sistema de diseño se parte
  en dos. Hay un test que lo comprueba (`npm run test:tokens`). La tabla de
  equivalencias completa y cómo decidir entre CSS propio y utilidad están
  en [DESIGN.md](./DESIGN.md).
- **`tests/` y `src/scripts/` están excluidos del rastreo** con `@source
  not`, cada uno por su motivo (ver los comentarios en `tailwind.css`).
  Tailwind 4 detecta las fuentes rastreando el proyecto salvo lo ignorado
  por git, y genera una utilidad por cualquier cosa que parezca un nombre
  de clase: los snapshots de `tests/` contienen CSS compilado con nombres
  de clase dentro, y `src/scripts/` es lógica JS sin marcado propio donde
  una palabra suelta en un comentario o un nombre de evento del DOM
  (`'blur'`, `'ring'`...) coincide con una utilidad real. Sin esas dos
  exclusiones, Tailwind genera utilidades que nadie usa y encima el
  snapshot de `tests/` acaba alimentando al build que vigila. Consecuencia
  a tener en cuenta si tocás un script: una clase de Tailwind aplicada solo
  por JS desde `src/scripts/` (`classList.add('flex')`, por ejemplo) no
  genera esa utilidad -- tiene que aparecer también en el marcado de algún
  `.astro` para que Tailwind la emita.

La migración al sistema editorial y a Tailwind es gradual, una herramienta
a la vez, verificando cada una. No hagas una migración masiva. La moneda
(`moneda.astro` + `Coin.astro` + `moneda.js`) ya está migrada y es la
**implementación de referencia**: cuando migres o crees una herramienta,
cópiale la estructura, no la inventes. El procedimiento paso a paso es la
skill del proyecto `decidelo-herramienta`
(`.claude/skills/decidelo-herramienta/SKILL.md`); qué va en utilidad y qué
en CSS propio lo deciden las reglas de DESIGN.md, sección "Cómo decidir
entre CSS propio y utilidad de Tailwind".

### 3. Despliegue: Cloudflare Workers desde `main`

**Todo push a `main` va a producción automáticamente.** No hay staging. El
repositorio está enlazado a Cloudflare, que construye y publica solo.

En `wrangler.jsonc`, el campo `name` es `azares` — un nombre heredado que
**no coincide con el del producto y aun así no debe cambiarse**. Es el
Worker real al que está atado el dominio. Renombrarlo crearía un Worker
nuevo y vacío y dejaría decidelo.app apuntando al viejo.

GitHub Actions (`.github/workflows/ci.yml`) corre en cada push `npm test` y
`npm run test:estado`, pero **no despliega**: solo avisa. El despliegue lo
hace Cloudflare por su cuenta.

### 3 bis. El impostor tiene un Worker (la única parte con servidor)

`/impostor` es el único sitio donde hay código de servidor, y el motivo es
funcional, no de gusto: cada jugador está en su propio celular y tiene que ver
su rol y el turno de los demás. Una sala es un Durable Object
(`worker/sala.js`) con WebSockets; `worker/index.js` solo crea salas y reenvía
el socket. El resto del sitio **no pasa por el Worker**: `run_worker_first` en
`wrangler.jsonc` lo limita a `/api/*`, y lo demás sale de `dist/` gratis. El
detalle de protocolo y límites está en `docs/sdd-impostor.md`.

Reglas que no se rompen sin hablarlo:

- **El servidor no decide nada del juego.** Todas las reglas están en
  `src/scripts/impostor-logica.js`, que no toca red ni DOM y se prueba con
  Node. El Durable Object solo guarda la sala y reenvía la vista de cada uno.
- **Cada jugador recibe solo su vista** (`vistaPara`). Nunca se difunde el
  estado completo: ahí viajan los roles y los tokens.
- **La lista de palabras no viaja al navegador.** La página importa
  `impostor-comun.js`, nunca `impostor-logica.js` ni `impostor-palabras.js`
  (la primera trae a la segunda). Si algún día `dist/_astro/` contiene una
  palabra de la lista, alguien rompió esto.
- **El chat no viaja dentro de `estado`.** Va aparte (`{ t: 'chat' }`, solo el
  mensaje nuevo, y el historial al entrar). Reenviar el chat entero con cada
  cambio multiplicaría el tráfico por 22. Y **una pista no se rechaza por
  contener la palabra secreta**: sería un oráculo para el impostor.
- **Hibernación de WebSockets**, no `ws.accept()`: sin ella Cloudflare cobra
  tiempo de ejecución durante toda la partida. Por eso el estado va en
  `storage` y el jugador de cada socket en su attachment, no en variables.
- **Nada permanente**: la sala se borra sola a las 6 horas sin actividad
  (alarma). No se guarda IP ni historial. La política de privacidad lo
  describe (sección 3); si cambia lo que se guarda, cambia ese texto en el
  mismo commit.
- **Cambios en `migrations`** (`wrangler.jsonc`) son irreversibles en
  producción: un tag nuevo por cada cambio de clase, nunca editar el existente.
- El primer despliegue a `main` crea el Durable Object en Cloudflare. Antes de
  mergear, `npm run test:sala` y `npm run preview:cf` con dos navegadores.

### 4. El sitemap está filtrado a mano

`astro.config.mjs` contiene una lista explícita de URLs de blog que sí
entran al sitemap, heredada de un intento de aprobación en AdSense. Hay 52
posts pero no todos se indexan. Si añades un post y quieres que Google lo
vea, tienes que añadirlo también a esa lista y a `src/data/adsenseEditorial.ts`.

### 5. Vulnerabilidades de npm

`npm audit` reporta avisos en `svgo` y `miniflare`. Ambos son dependencias
transitivas de `astro` y `wrangler` en sus últimas versiones, solo se usan
en build y desarrollo, y **nada de eso llega al navegador**: las únicas
dependencias de producción son `astro` y `@astrojs/sitemap`, y el resultado
del build es HTML estático. No fuerces `npm audit fix --force`: rompería
Astro sin ganar seguridad real.

### 5 bis. Seguridad: consulta primero el registro

[`docs/seguridad-aplicada.md`](docs/seguridad-aplicada.md) es el registro de los
controles ya aplicados (zona de Cloudflare, cabeceras, Worker del Impostor,
cadena de suministro) y de lo pendiente. Responde desde ahí antes de releer
Cloudflare o el código, y actualízalo en la misma tarea cuando cambies un
control. Lo no comprobado va en «Sin verificar».

### 6. Lógica de las herramientas (JS)

Implementación de referencia: `src/scripts/moneda.js`. Cada herramienta
nueva o migrada cumple esto:

- **Un archivo por página en `src/scripts/`**, JS vanilla, sin dependencias
  de npm en el navegador. Se carga con `<script src="../scripts/x.js">` al
  final de la página y se inicializa en `DOMContentLoaded` **y** en
  `astro:page-load`, con una marca (`dataset.ready`) para no enganchar los
  eventos dos veces.
- **El JS decide y escribe; no dibuja.** El marcado vive en la página o en
  un componente `.astro`, la apariencia en CSS. El JS solo elige el
  resultado, anima y escribe texto. Nada de `innerHTML` con SVG o HTML
  largo dentro del script.
- **Azar con `crypto.getRandomValues`** (con `Math.random` solo como
  respaldo). La página lo promete en el texto SEO.
- **Animación con la Web Animations API** (`element.animate()`), y el
  resultado se muestra al resolver `animation.finished`, nunca con un
  `setTimeout` que adivina la duración. Nada de librerías de animación
  (GSAP, Three.js, Lottie): el peso de página es requisito de producto.
- **`prefers-reduced-motion`**: sin vuelo ni giro, un fundido corto.
- **`localStorage` siempre dentro de `try/catch`** (modo privado de Safari
  lanza excepción) y con claves `decidelo_<herramienta>_<dato>`. Si cambias
  el formato de lo guardado, lee también el formato viejo.
- **Región sin permisos**: si la herramienta varía por país, se deduce por
  zona horaria e idioma (ver DESIGN.md, "Variantes regionales sin pedir
  ubicación"). Nunca `navigator.geolocation`.
- **Sin sonidos ni efectos de premio.** La página es para decidir, no un
  casino. Como mucho `navigator.vibrate` corto al terminar.
  **Excepción: la ruleta** (pedida por el propietario): un «tic» al cruzar
  cada gajo, sintetizado con Web Audio, **desactivado por defecto** y
  recordado (`decidelo_ruleta_sonido`); sin arpegio ni celebración.
  **Excepción: el temporizador** (pedida por el propietario). Un
  temporizador tiene que avisar mientras la gente está en otra cosa
  (pasando el móvil, con los ojos cerrados), así que lleva un cuenco
  sintetizado con Web Audio, **activado por defecto y silenciable** con un
  botón que se recuerda. Nunca suena solo: el aviso sale siempre también
  en pantalla (DESIGN.md, "Aviso a pantalla completa"), porque el móvil
  puede estar en silencio. Tampoco celebra: ni explosiones ni fanfarrias.
- **Clases de Tailwind añadidas por JS no funcionan** (ver regla 2): si el
  JS tiene que cambiar el aspecto, pon una clase de estado propia
  (`is-shown`) con su regla en el `<style>` de la página.

### 7. Skills de diseño: las del proyecto mandan

`.claude/skills/` tiene skills de terceros instaladas (`skills-lock.json`):
`gpt-taste`, `high-end-visual-design`, `industrial-brutalist-ui`,
`minimalist-ui` y otras. Cada una trae **su propia estética** (fuentes,
paletas, GSAP, layouts) y ninguna conoce este sitio. Sirven como consulta
técnica (por ejemplo `animate` o `review-animations` para decidir curvas y
duraciones), pero **nunca por encima de DESIGN.md**: si una skill propone
otra fuente, otro acento, degradados, tarjetas o una librería, se ignora esa
parte. El orden de precedencia es: lo que pida el propietario → DESIGN.md y
este archivo → la skill del proyecto `decidelo-herramienta` → skills de
terceros.

---

## Cómo se trabajan estos proyectos

El propietario aplica la misma secuencia a todos sus sitios. Cuando trabajes
en uno, ubica en qué fase está antes de proponer nada:

1. **Actualizar el stack** a versiones actuales, y dejar el build verde.
2. **Convertir el proyecto en agente integrado.**
3. **Hacer el sitio legible para LLMs**, de forma que un modelo pueda
   recorrer y entender el contenido sin fricción.
4. **Analizar Search Console y Bing Webmaster Tools** para subir el CTR.

Google Search Console y Cloudflare Web Analytics ya están configurados y con
datos. No propongas instalarlos.

### Otros proyectos del mismo propietario

Fuente AI · Cuida a tu perro viejo · Hora 3:24. Siguen esta misma secuencia.

---

## Convenciones

- **Todo el contenido de cara al usuario va en español**, incluyendo textos
  de interfaz y los mensajes de commit.
- Los comentarios en código explican **por qué**, no qué. Este repositorio
  tiene varias decisiones contraintuitivas y todas llevan su razón escrita
  al lado.
- Confirma antes de mergear a `main`: es producción directa.
