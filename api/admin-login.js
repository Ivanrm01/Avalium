// Entrada al panel.
//   POST { user, password }  → abre la sesión o, si la cuenta tiene la verificación
//                              en dos pasos, devuelve { dosPasos: true, reto }
//   POST { reto, codigo }    → segundo paso: código de la app o de recuperación
//
// Variables de entorno requeridas en Vercel:
//   ADMIN_USER, ADMIN_PASSWORD, ADMIN_SECRET (cadena larga y aleatoria)
// Opcional: ADMIN_USUARIOS, para dar acceso a más personas (ver _lib/usuarios.js)

import { usuariosDelPanel } from './_lib/usuarios.js';
import { almacenDisponible } from './_lib/almacen.js';
import { crearSesion, iguales, peticionPropia } from './_lib/sesion.js';
import {
  anotarAcceso, anotarUltimoAcceso, cerrarReto, crearReto, intentoBloqueado,
  leerCuenta, olvidarIntentos, usarReto, verificarSegundoPaso,
} from './_lib/seguridad.js';

export const config = { runtime: 'edge' };

function json(obj, status, cookies) {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  (cookies || []).forEach(function (c) { headers.append('Set-Cookie', c); });
  return new Response(JSON.stringify(obj), { status: status, headers: headers });
}

const espera = (minutos) => 'Demasiados intentos fallidos. Espera ' + minutos + ' min y vuelve a probar.';

// Pequeña espera aleatoria: frena los ataques automáticos y una persona no la nota
const frenar = () => new Promise((r) => setTimeout(r, process.env.MAIL_DRY_RUN ? 0 : 400 + Math.random() * 500));

async function abrir(request, cuenta, motivo, extra) {
  const cookies = await crearSesion(request, cuenta);
  if (almacenDisponible()) {
    await olvidarIntentos(request, cuenta.usuario);
    await anotarUltimoAcceso(cuenta.usuario);
    await anotarAcceso(request, { tipo: 'entrada', motivo: motivo, usuario: cuenta.usuario });
  }
  return json(Object.assign({ ok: true }, extra), 200, cookies);
}

async function primerPaso(request, body) {
  const user = String(body.user || '').trim().slice(0, 120);
  const pass = String(body.password || '').slice(0, 200);
  const conAlmacen = almacenDisponible();

  if (conAlmacen) {
    const minutos = await intentoBloqueado(request, user);
    if (minutos) return json({ error: espera(minutos) }, 429);
  }

  // Se comparan todas las cuentas para que el tiempo no diga qué usuarios existen
  let cuenta = null;
  for (const u of usuariosDelPanel()) {
    const [a, b] = await Promise.all([iguales(user, u.usuario), iguales(pass, u.clave)]);
    if (a && b) cuenta = u;
  }
  if (!cuenta) {
    await anotarAcceso(request, { tipo: 'fallo', motivo: 'Usuario o contraseña incorrectos', usuario: user });
    await frenar();
    return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
  }

  if (conAlmacen && (await leerCuenta(cuenta.usuario)).dosPasos) {
    return json({ dosPasos: true, reto: await crearReto(cuenta.usuario) }, 200);
  }
  return abrir(request, cuenta, 'Entrada correcta');
}

async function segundoPaso(request, body) {
  const caducado = { error: 'Ha pasado demasiado tiempo. Vuelve a escribir tu usuario y contraseña.', reiniciar: true };
  if (!almacenDisponible()) return json(caducado, 401);

  const reto = await usarReto(body.reto);
  const cuenta = reto && usuariosDelPanel().find((u) => u.usuario === reto.usuario);
  if (!cuenta) return json(caducado, 401);

  const minutos = await intentoBloqueado(request, cuenta.usuario);
  if (minutos) {
    await cerrarReto(reto.huella);
    return json({ error: espera(minutos), reiniciar: true }, 429);
  }

  const { secreto } = await leerCuenta(cuenta.usuario);
  // Si entretanto le han quitado los dos pasos, que empiece de nuevo
  if (!secreto) { await cerrarReto(reto.huella); return json(caducado, 401); }

  const r = await verificarSegundoPaso(cuenta.usuario, secreto, String(body.codigo || '').slice(0, 20));
  if (!r.ok) {
    await anotarAcceso(request, { tipo: 'fallo', motivo: 'Código de verificación incorrecto', usuario: cuenta.usuario });
    if (reto.ultimo) await cerrarReto(reto.huella);
    await frenar();
    return json({
      error: reto.ultimo ? 'Demasiados códigos incorrectos. Vuelve a empezar.' : 'El código no es correcto o ya se ha usado.',
      reiniciar: reto.ultimo,
    }, 401);
  }
  if (!(await cerrarReto(reto.huella))) return json(caducado, 401);
  return abrir(request, cuenta,
    r.via === 'recuperacion' ? 'Entrada con código de recuperación' : 'Entrada correcta (2 pasos)',
    r.via === 'recuperacion' ? { codigosRestantes: r.restantes } : {});
}

export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  if (!peticionPropia(request)) return json({ error: 'Origen no permitido.' }, 403);
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD || !process.env.ADMIN_SECRET) {
    return json({ error: 'El panel aún no está configurado. Define ADMIN_USER, ADMIN_PASSWORD y ADMIN_SECRET en Vercel.' }, 500);
  }

  let body = null;
  try { body = await request.json(); } catch (e) { /* se trata como vacío */ }
  body = body || {};
  try {
    return await (body.reto ? segundoPaso(request, body) : primerPaso(request, body));
  } catch (e) {
    console.error('Entrada al panel:', e.message);
    return json({ error: 'No se puede entrar ahora: la base de datos del panel no responde. Inténtalo en unos minutos.' }, 503);
  }
}
