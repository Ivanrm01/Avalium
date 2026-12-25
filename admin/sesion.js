/* Mantiene viva la sesión del panel mientras se trabaja y la cierra tras 30
   minutos sin tocar nada, igual que el servidor. La cargan todas las páginas de
   /admin: la hora de la última actividad se comparte entre secciones y pestañas. */
(function () {
  'use strict';
  var MAX = 30 * 60 * 1000, LATIDO = 4 * 60 * 1000, CLAVE = 'avalium.actividad';
  var memoria = Date.now(), ultimoLatido = Date.now(), saliendo = false;

  function ultima() {
    try { return Math.max(memoria, Number(localStorage.getItem(CLAVE)) || 0); } catch (e) { return memoria; }
  }
  function apuntar(t) {
    memoria = t;
    try { localStorage.setItem(CLAVE, String(t)); } catch (e) { /* sin localStorage: solo esta página */ }
  }
  // Si hay algo sin guardar, el navegador pregunta antes de salir.
  function salir() {
    if (saliendo) return;
    saliendo = true;
    setTimeout(function () { saliendo = false; }, 60000);
    window.top.location.href = '/admin/login?sesion=caducada';
  }
  function actividad() {
    var ahora = Date.now();
    if (ahora - ultima() > MAX) { salir(); return; }
    if (ahora - memoria > 5000) apuntar(ahora);
    if (ahora - ultimoLatido > LATIDO) {
      ultimoLatido = ahora;
      fetch('/api/seguridad?latido=1', { credentials: 'same-origin', cache: 'no-store' })
        .then(function (r) { if (r.status === 401) salir(); }).catch(function () { /* sin conexión */ });
    }
  }

  apuntar(Date.now());
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, actividad, { passive: true, capture: true });
  });
  if (window.self === window.top) {
    setInterval(function () { if (Date.now() - ultima() > MAX) salir(); }, 60 * 1000);
  }
})();
