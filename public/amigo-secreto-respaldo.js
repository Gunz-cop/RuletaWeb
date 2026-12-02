// Respaldo de Amigo Secreto para navegadores por debajo del mínimo (SDD §0.4).
// Va como archivo estático (no pasa por el bundler de Astro) por dos razones:
// la CSP de public/_headers prohíbe <script> en línea, y tiene que seguir
// siendo ES5 clásico, sin type="module", para que lo ejecute justo el
// navegador que no pudo arrancar el módulo.
(function () {
  function respaldo() {
    var app = document.getElementById('as-app');
    if (!app || app.getAttribute('data-ready')) return;
    var m = /[#?&]revelar=([^&]*)/.exec(location.hash + '&' + location.search);
    var v2 = /[#&]v=\d/.test(location.hash);
    if (!m && !v2) return;
    var nombre = null;
    if (m) try {
      var b64 = decodeURIComponent(decodeURIComponent(m[1]).replace(/ /g, '+'));
      var x = atob(b64), k = 'decidelo', s = '';
      for (var i = 0; i < x.length; i++) s += String.fromCharCode(x.charCodeAt(i) ^ k.charCodeAt(i % k.length));
      nombre = decodeURIComponent(escape(s));
    } catch (e) { nombre = null; }
    app.setAttribute('data-ready', 'respaldo');
    document.body.setAttribute('data-as-modo', 'abrir');
    var org = document.getElementById('organizer-screen');
    var rev = document.getElementById('reveal-screen');
    if (org) { org.hidden = true; org.style.display = 'none'; }
    if (rev) { rev.hidden = false; rev.style.display = 'block'; }
    var sobre = document.getElementById('gift-container');
    var nom = document.getElementById('revealed-name');
    if (nombre && sobre && nom) {
      nom.textContent = nombre;
      sobre.setAttribute('data-state', 'abierto');
      sobre.setAttribute('aria-label', 'Te toca regalarle a ' + nombre);
    } else {
      var t = document.getElementById('as-abrir-titulo');
      var intro = document.getElementById('as-abrir-intro');
      if (t) t.textContent = v2 ? 'Tu navegador es demasiado antiguo' : 'Este enlace no funciona';
      if (intro && v2) intro.textContent = 'Este enlace necesita un navegador más reciente. Ábrelo en Chrome o Safari actualizados.';
      if (sobre) sobre.style.display = 'none';
    }
  }
  if (window.addEventListener) window.addEventListener('load', function () { setTimeout(respaldo, 1500); });
})();
