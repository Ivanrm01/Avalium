// Protege todo /admin: si no hay sesión válida, redirige a la pantalla de login.
// No afecta a la web pública ni a /api: cada función comprueba la sesión por sí misma.

import { next } from '@vercel/edge';
import { leerSesion } from './api/_lib/sesion.js';

export const config = {
  matcher: ['/admin', '/admin/:path*'],
};

export default async function middleware(request) {
  const pathname = new URL(request.url).pathname;

  // La pantalla de login debe ser accesible sin sesión.
  if (pathname === '/admin/login' || pathname === '/admin/login.html') {
    return next();
  }

  try {
    if (await leerSesion(request)) return next();
  } catch (e) {
    // Si la base de datos no responde no se deja pasar; el login explica el motivo.
    console.error('No se pudo comprobar la sesión:', e.message);
  }

  // Tras entrar se vuelve a la página pedida (p. ej. el enlace de un correo).
  const destino = new URL('/admin/login', request.url);
  if (pathname !== '/admin' && pathname !== '/admin/') destino.searchParams.set('volver', pathname);
  return Response.redirect(destino, 302);
}
