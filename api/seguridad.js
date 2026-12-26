/**
 * Seguridad del panel. Siempre con sesión abierta.
 *   GET ?latido=1                          mantiene viva la sesión
 *   GET                                    dos pasos, sesiones, equipo, accesos y consentimientos
 *   POST { accion: "2fa-iniciar", pass }   genera el código QR
 *   POST { accion: "2fa-confirmar", codigo }
 *   POST { accion: "2fa-desactivar", pass, codigo }
 *   POST { accion: "2fa-quitar", usuario, pass, codigo }  a otra persona que ha perdido el
 *                                          móvil; «pass» y «codigo» son los de quien lo hace
 *   POST { accion: "cerrar-todas" }        cierra mis sesiones en todos los dispositivos
 */

import { cerrarSesionesDe, contarSesiones, cookiesDeSalida, exigirSesion, iguales, ipDe } from "./_lib/sesion.js";
import { almacenDisponible } from "./_lib/almacen.js";
import { usuariosDelPanel } from "./_lib/usuarios.js";
import { resumenConsentimientos } from "./_lib/consentimientos.js";
import {
  activarDosPasos, anotarAcceso, borrarPendiente, codigosRestantes, comprobarTOTP, guardarPendiente,
  intentoBloqueado, leerCuenta, leerPendiente, nuevoSecreto, olvidarIntentos, quitarDosPasos,
  ultimosAccesos, uriOtpauth, verificarSegundoPaso
} from "./_lib/seguridad.js";
import qr from "./_lib/qrcode.cjs";

async function estado(req, yo) {
  const equipo = await Promise.all(usuariosDelPanel().map(async (u) => {
    const c = await leerCuenta(u.usuario);
    return { usuario: u.usuario, nombre: u.nombre, dosPasos: c.dosPasos, desde: c.desde, ultimoAcceso: c.ultimoAcceso, yo: u.usuario === yo };
  }));
  const nombres = Object.fromEntries(equipo.map((u) => [u.usuario, u.nombre]));
  const mia = equipo.find((u) => u.yo);
  return {
    dosPasos: { activo: mia.dosPasos, desde: mia.desde, codigosRestantes: mia.dosPasos ? await codigosRestantes(yo) : 0 },
    sesiones: await contarSesiones(yo),
    equipo,
    accesos: (await ultimosAccesos(40)).map((a) => Object.assign(a, { nombre: Object.hasOwn(nombres, a.usuario) ? nombres[a.usuario] : "" })),
    tuIP: ipDe(req),
    consentimientos: await resumenConsentimientos()
  };
}

export default async function handler(req, res) {
  try {
    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Método no permitido" });
    }
    const control = await exigirSesion(req);
    if (control.error) return res.status(control.estado).json({ error: control.error });
    const { usuario, nombre, cuenta, huella } = control.sesion;
    const conAlmacen = almacenDisponible();

    if (req.method === "GET" && req.query && req.query.latido) {
      const dosPasos = conAlmacen && (await leerCuenta(usuario)).dosPasos;
      return res.status(200).json({ nombre, dosPasos, disponible: conAlmacen });
    }
    if (!conAlmacen) {
      return res.status(503).json({ error: "Falta conectar la base de datos. En Vercel: Storage → Upstash for Redis → conectar a este proyecto, y volver a desplegar." });
    }
    if (req.method === "GET") return res.status(200).json(await estado(req, usuario));

    let d = null;
    try { d = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { /* se trata como vacío */ }
    d = d || {};

    // Estas acciones comprueban una clave o un código: mismo límite que la entrada.
    if (["2fa-iniciar", "2fa-confirmar", "2fa-desactivar", "2fa-quitar"].includes(d.accion)) {
      const minutos = await intentoBloqueado(req, usuario);
      if (minutos) return res.status(429).json({ error: `Demasiados intentos fallidos. Espera ${minutos} min.` });
    }

    if (d.accion === "2fa-iniciar") {
      if (!(await iguales(String(d.pass || ""), cuenta.clave))) {
        await anotarAcceso(req, { tipo: "fallo", motivo: "Contraseña incorrecta al activar los dos pasos", usuario });
        return res.status(400).json({ error: "La contraseña no es correcta." });
      }
      await olvidarIntentos(req, usuario);
      if ((await leerCuenta(usuario)).dosPasos) return res.status(400).json({ error: "La verificación en dos pasos ya está activada." });
      const secreto = nuevoSecreto();
      await guardarPendiente(huella, secreto);
      const uri = uriOtpauth(secreto, usuario);
      const svg = await qr.qrcode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
      return res.status(200).json({ secreto: secreto.replace(/(.{4})/g, "$1 ").trim(), uri, qr: svg });
    }

    if (d.accion === "2fa-confirmar") {
      const secreto = await leerPendiente(huella);
      if (!secreto) return res.status(400).json({ error: "El código QR ha caducado. Vuelve a empezar." });
      if ((await leerCuenta(usuario)).dosPasos) return res.status(400).json({ error: "La verificación en dos pasos ya está activada." });
      const contador = await comprobarTOTP(secreto, d.codigo);
      const codigos = contador >= 0 ? await activarDosPasos(usuario, secreto, contador) : null;
      if (!codigos) return res.status(400).json({ error: "El código no es correcto. Comprueba que la hora del móvil es automática." });
      await olvidarIntentos(req, usuario);
      await borrarPendiente(huella);
      // Las sesiones abiertas antes, solo con contraseña, se cierran. Esta sigue.
      await cerrarSesionesDe(usuario, huella);
      await anotarAcceso(req, { motivo: "Verificación en dos pasos activada", usuario });
      return res.status(200).json({ ok: true, codigos });
    }

    if (d.accion === "2fa-desactivar") {
      const { secreto } = await leerCuenta(usuario);
      if (!secreto) return res.status(400).json({ error: "La verificación en dos pasos no está activada." });
      const correcto = (await iguales(String(d.pass || ""), cuenta.clave)) &&
        (await verificarSegundoPaso(usuario, secreto, String(d.codigo || "").slice(0, 20))).ok;
      if (!correcto) {
        await anotarAcceso(req, { tipo: "fallo", motivo: "Datos incorrectos al desactivar los dos pasos", usuario });
        return res.status(400).json({ error: "La contraseña o el código no son correctos." });
      }
      await olvidarIntentos(req, usuario);
      await quitarDosPasos(usuario);
      await anotarAcceso(req, { motivo: "Verificación en dos pasos desactivada", usuario });
      return res.status(200).json({ ok: true });
    }

    if (d.accion === "2fa-quitar") {
      const otra = usuariosDelPanel().find((u) => u.usuario === d.usuario);
      if (!otra) return res.status(404).json({ error: "Cuenta no encontrada." });
      if (otra.usuario === usuario) return res.status(400).json({ error: "La tuya se desactiva con tu contraseña y un código." });
      // Una sesión abierta y descuidada no basta: quien lo hace confirma que es él.
      // El código, solo si tiene los dos pasos activados.
      const { secreto } = await leerCuenta(usuario);
      const correcto = (await iguales(String(d.pass || ""), cuenta.clave)) &&
        (!secreto || (await verificarSegundoPaso(usuario, secreto, String(d.codigo || "").slice(0, 20))).ok);
      if (!correcto) {
        await anotarAcceso(req, { tipo: "fallo", motivo: `Datos incorrectos al quitar los dos pasos a ${otra.nombre}`, usuario });
        return res.status(400).json({ error: secreto ? "Tu contraseña o tu código no son correctos." : "Tu contraseña no es correcta." });
      }
      await olvidarIntentos(req, usuario);
      await quitarDosPasos(otra.usuario);
      await anotarAcceso(req, { motivo: `Verificación en dos pasos quitada a ${otra.nombre}`, usuario });
      return res.status(200).json({ ok: true });
    }

    if (d.accion === "cerrar-todas") {
      await cerrarSesionesDe(usuario);
      await anotarAcceso(req, { motivo: "Sesiones cerradas en todos los dispositivos", usuario });
      res.setHeader("Set-Cookie", cookiesDeSalida());
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Acción no reconocida." });
  } catch (e) {
    console.error("Seguridad del panel:", e);
    return res.status(500).json({ error: "No se ha podido completar la operación. Inténtalo de nuevo." });
  }
}
