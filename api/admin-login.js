// Valida usuario/contraseña del panel y crea una sesión firmada (cookie HMAC).
// Variables de entorno requeridas en Vercel:
//   ADMIN_USER, ADMIN_PASSWORD, ADMIN_SECRET (cadena larga y aleatoria)
// Opcional: ADMIN_USUARIOS, para dar acceso a más personas (ver _lib/usuarios.js)
//
// La cookie vale para todo el sitio (Path=/) porque la API de expedientes también
// la necesita. Si hay base de datos, se frenan los intentos repetidos.

import { usuariosDelPanel } from './_lib/usuarios.js';
import { almacenDisponible, contar } from './_lib/almacen.js';

export const config = { runtime: 'edge' };

const SESSION_HOURS = 8;
const MAX_INTENTOS = 8;          // fallos por conexión…
const VENTANA_INTENTOS = 15 * 60; // …cada 15 minutos

// Comparación que tarda lo mismo acierte o falle
function iguales(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let dif = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) dif |= x[i] ^ (y[i % (y.length || 1)] || 0);
  return dif === 0;
}

function b64urlFromBytes(bytes) {
  let bin = '';
  new Uint8Array(bytes).forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlFromString(str) {
  return b64urlFromBytes(new TextEncoder().encode(str));
}
async function sign(payload, secret) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return b64urlFromBytes(sig);
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status,
    headers: { 'Content-Type': 'application/json' }
  });
}

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const USER = process.env.ADMIN_USER;
  const PASS = process.env.ADMIN_PASSWORD;
  const SECRET = process.env.ADMIN_SECRET;
  if (!USER || !PASS || !SECRET) {
    return json({ error: 'El panel aún no está configurado. Define ADMIN_USER, ADMIN_PASSWORD y ADMIN_SECRET en Vercel.' }, 500);
  }

  let body = {};
  try { body = await request.json(); } catch (e) {}
  const user = String(body.user || '').trim();
  const pass = String(body.password || '');

  const ip = String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconocida';
  let intentos = 0;
  try {
    if (almacenDisponible()) intentos = await contar('acceso:' + ip, VENTANA_INTENTOS);
  } catch (e) { console.error('Freno de accesos no disponible:', e.message); }
  if (intentos > MAX_INTENTOS) {
    return json({ error: 'Demasiados intentos. Espera 15 minutos y vuelve a probar.' }, 429);
  }

  const cuenta = usuariosDelPanel().find(function (u) { return iguales(user, u.usuario) && iguales(pass, u.clave); });
  if (!cuenta) {
    return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
  }

  const exp = Date.now() + SESSION_HOURS * 60 * 60 * 1000;
  const payload = b64urlFromString(JSON.stringify({ u: cuenta.usuario, n: cuenta.nombre, exp: exp }));
  const sig = await sign(payload, SECRET);
  const token = payload + '.' + sig;

  const cookie = 'avalium_admin=' + token +
    '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + (SESSION_HOURS * 60 * 60);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookie }
  });
}
