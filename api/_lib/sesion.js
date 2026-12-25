/**
 * Sesión del panel. La usan middleware.js (páginas de /admin) y las funciones de
 * /api que devuelven datos: el middleware no las protege, así que cada una
 * comprueba aquí la sesión por sí misma.
 *
 *  · Cookie HttpOnly, Secure y con prefijo __Host-: ningún script puede leerla.
 *  · En la base de datos solo se guarda la huella SHA-256 del token: quien la
 *    leyera no podría entrar con ella.
 *  · Caduca tras 30 minutos sin actividad y, como máximo, a las 12 horas.
 *  · Se puede cerrar desde el servidor, en uno o en todos los dispositivos.
 *
 * Solo si el proyecto no tiene base de datos se usa una cookie firmada de 8
 * horas, para que el panel del blog siga funcionando. Con base de datos esas
 * cookies no se aceptan: si no, servirían para saltarse los dos pasos.
 *
 * Usa Web Crypto (y no node:crypto) porque también se ejecuta en Edge.
 */

import { almacenDisponible, comando } from "./almacen.js";
import { usuariosDelPanel } from "./usuarios.js";

export const COOKIE = "__Host-avalium_admin";
const COOKIE_ANTIGUA = "avalium_admin";

export const INACTIVIDAD_SEG = 30 * 60;
export const DURACION_MAX_SEG = 12 * 60 * 60;
const DURACION_FIRMADA_SEG = 8 * 60 * 60;

const claveSesion = (huella) => "seg:sesion:" + huella;
const claveSesiones = (usuario) => "seg:sesiones:" + usuario;

/* ---------- ayudas ---------- */

const codificar = (t) => new TextEncoder().encode(String(t));
const aHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export const sha256 = async (t) => aHex(await crypto.subtle.digest("SHA-256", codificar(t)));

export function tokenAleatorio(bytes = 32) {
  return aHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function hmac(secreto, datos, algoritmo = "SHA-256") {
  const clave = await crypto.subtle.importKey(
    "raw", typeof secreto === "string" ? codificar(secreto) : secreto,
    { name: "HMAC", hash: algoritmo }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", clave, typeof datos === "string" ? codificar(datos) : datos));
}

/** Comparación que tarda lo mismo acierte o falle, sea cual sea la longitud. */
export async function iguales(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return dif === 0;
}

/** Lee una cabecera, tanto en funciones de Node como en Edge. */
export function cabecera(req, nombre) {
  const h = (req && req.headers) || {};
  return String((typeof h.get === "function" ? h.get(nombre) : h[nombre]) || "");
}

export const ipDe = (req) =>
  (cabecera(req, "x-real-ip").trim() || cabecera(req, "x-forwarded-for").split(",")[0].trim() || "desconocida").slice(0, 60);

export const navegadorDe = (req) => cabecera(req, "user-agent").slice(0, 250);

/** Una petición lanzada desde otra web no se atiende. */
export function peticionPropia(req) {
  const sitio = cabecera(req, "sec-fetch-site");
  return !sitio || sitio === "same-origin" || sitio === "none";
}

// Si se cambia la contraseña en Vercel, las sesiones abiertas dejan de valer.
const huellaClave = async (cuenta) => aHex(await hmac(process.env.ADMIN_SECRET || "-", cuenta.usuario + "|" + cuenta.clave)).slice(0, 32);

function leerCookies(req, nombre) {
  return cabecera(req, "cookie").split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(nombre + "="))
    .map((x) => x.slice(nombre.length + 1));
}

/* ---------- cookies de respuesta ---------- */

// SameSite=Lax y no Strict: los correos del despacho enlazan a expedientes del
// panel, y con Strict pedirían entrar otra vez. Las API rechazan además las
// peticiones de otras webs.
const cookie = (nombre, valor, extra = "") => `${nombre}=${valor}; HttpOnly; Secure; SameSite=Lax; Path=/${extra}`;

export const cookiesDeSalida = () => [
  cookie(COOKIE, "", "; Max-Age=0"),
  cookie(COOKIE_ANTIGUA, "", "; Max-Age=0"),
  `${COOKIE_ANTIGUA}=; HttpOnly; Secure; SameSite=Lax; Path=/admin; Max-Age=0`
];

const cookiesDeEntrada = (token, extra) => [cookie(COOKIE, token, extra), ...cookiesDeSalida().slice(1)];

/* ---------- abrir y cerrar ---------- */

/** Abre la sesión y devuelve las cabeceras Set-Cookie. */
export async function crearSesion(req, cuenta) {
  if (!almacenDisponible()) {
    const carga = btoa(encodeURIComponent(JSON.stringify({ u: cuenta.usuario, c: await huellaClave(cuenta), exp: Date.now() + DURACION_FIRMADA_SEG * 1000 })));
    return cookiesDeEntrada(encodeURIComponent(carga + "." + aHex(await hmac(process.env.ADMIN_SECRET, carga))), "; Max-Age=" + DURACION_FIRMADA_SEG);
  }
  const token = tokenAleatorio();
  const huella = await sha256(token);
  const datos = {
    u: cuenta.usuario, c: await huellaClave(cuenta), creada: Date.now(),
    nav: await sha256(navegadorDe(req)), ip: ipDe(req)
  };
  await comando(["SADD", claveSesiones(cuenta.usuario), huella]);
  await comando(["EXPIRE", claveSesiones(cuenta.usuario), String(DURACION_MAX_SEG + INACTIVIDAD_SEG)]);
  await comando(["SET", claveSesion(huella), JSON.stringify(datos), "EX", String(INACTIVIDAD_SEG)]);
  // Sin fecha: la cookie se borra al cerrar el navegador y el servidor la corta antes si toca.
  return cookiesDeEntrada(token, "");
}

export async function cerrarSesion(req) {
  if (!almacenDisponible()) return;
  for (const token of leerCookies(req, COOKIE)) {
    if (/^[a-f0-9]{64}$/.test(token)) await comando(["DEL", claveSesion(await sha256(token))]);
  }
}

/** Cierra las sesiones de una persona; «excepto» conserva la que se está usando. */
export async function cerrarSesionesDe(usuario, excepto = "") {
  const huellas = ((await comando(["SMEMBERS", claveSesiones(usuario)])) || []).filter((h) => h !== excepto);
  if (!huellas.length) return;
  await comando(["DEL", ...huellas.map(claveSesion)]);
  await comando(["SREM", claveSesiones(usuario), ...huellas]);
}

export async function contarSesiones(usuario) {
  const huellas = (await comando(["SMEMBERS", claveSesiones(usuario)])) || [];
  if (!huellas.length) return 0;
  return ((await comando(["MGET", ...huellas.map(claveSesion)])) || []).filter(Boolean).length;
}

/* ---------- comprobar ---------- */

const publica = (cuenta, huella) => ({ usuario: cuenta.usuario, nombre: cuenta.nombre, cuenta, huella });

async function cuentaVigente(usuario, clave) {
  const cuenta = usuariosDelPanel().find((x) => x.usuario === usuario);
  return cuenta && (await iguales(await huellaClave(cuenta), clave)) ? cuenta : null;
}

async function validarFirmada(bruto) {
  const secreto = process.env.ADMIN_SECRET;
  if (!secreto) return null;
  try {
    const [carga, firma] = decodeURIComponent(bruto).split(".");
    if (!firma || !(await iguales(firma, aHex(await hmac(secreto, carga))))) return null;
    const d = JSON.parse(decodeURIComponent(atob(carga)));
    if (!d.exp || Date.now() > d.exp) return null;
    const cuenta = await cuentaVigente(d.u, d.c);
    return cuenta ? publica(cuenta, "") : null;
  } catch {
    return null;
  }
}

/** Devuelve la sesión si es válida (y renueva los 30 minutos), o null. */
export async function leerSesion(req) {
  for (const token of leerCookies(req, COOKIE)) {
    if (!almacenDisponible()) {
      const s = await validarFirmada(token);
      if (s) return s;
      continue;
    }
    if (!/^[a-f0-9]{64}$/.test(token)) continue;
    const huella = await sha256(token);
    const bruto = await comando(["GETEX", claveSesion(huella), "EX", String(INACTIVIDAD_SEG)]);
    if (!bruto) continue;
    const d = JSON.parse(bruto);
    const cuenta = await cuentaVigente(d.u, d.c);
    if (cuenta && Date.now() - d.creada < DURACION_MAX_SEG * 1000 && d.nav === (await sha256(navegadorDe(req)))) {
      return publica(cuenta, huella);
    }
    await comando(["DEL", claveSesion(huella)]);
  }
  return null;
}

/** Devuelve { sesion } o { error, estado } listo para responder. */
export async function exigirSesion(req) {
  if (!peticionPropia(req)) return { error: "Origen no permitido.", estado: 403 };
  try {
    const sesion = await leerSesion(req);
    if (!sesion) return { error: "La sesión ha caducado. Vuelve a entrar.", estado: 401 };
    return { sesion };
  } catch (e) {
    console.error("No se pudo comprobar la sesión:", e.message);
    return { error: "No se ha podido comprobar la sesión: la base de datos no responde. Inténtalo en unos minutos.", estado: 503 };
  }
}
