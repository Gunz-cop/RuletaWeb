import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { adsenseReadySlugs } from './src/data/adsenseEditorial.ts';

const adsenseReadyBlogUrls = new Set(
  adsenseReadySlugs.map((slug) => `https://decidelo.app/blog/${slug}`),
);

export default defineConfig({
  site: 'https://decidelo.app',
  output: 'static',
  trailingSlash: 'never',
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/blog/') || page === 'https://decidelo.app/blog' || adsenseReadyBlogUrls.has(page),
    }),
  ],
  build: {
    // CSP sin 'unsafe-inline' (public/_headers): ningún <style> ni <script>
    // puede quedar dentro del HTML. Con 'auto' Astro metía en la página las
    // hojas de menos de 4 KB; con 'never' todas salen como archivo en
    // /_astro/ (caché inmutable, compartido entre páginas). Ver
    // docs/seguridad-aplicada.md §3 y tests/csp.test.mjs.
    inlineStylesheets: 'never',
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      cssMinify: true,
      // Por la misma razón: sin límite de inlining, los scripts pequeños de
      // Astro (barra de progreso, revelado al scroll, números) se emiten como
      // archivos en vez de <script> en línea. No hay imágenes ni fuentes
      // referenciadas desde el CSS como data:, así que no cambia nada más.
      assetsInlineLimit: 0,
    },
  },
});
