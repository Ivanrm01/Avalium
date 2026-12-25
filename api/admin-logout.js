// Cierra la sesión del panel, en el servidor y en el navegador, y vuelve al login.
import { cerrarSesion, cookiesDeSalida } from './_lib/sesion.js';

export const config = { runtime: 'edge' };

export default async function handler(request) {
  try { await cerrarSesion(request); } catch (e) { console.error('Sesión no cerrada en el servidor:', e.message); }
  const headers = new Headers({ 'Location': '/admin/login', 'Cache-Control': 'no-store' });
  cookiesDeSalida().forEach(function (c) { headers.append('Set-Cookie', c); });
  return new Response(null, { status: 302, headers: headers });
}
