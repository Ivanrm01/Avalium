/**
 * Seguridad del acceso al panel:
 *  · Verificación en dos pasos (TOTP, RFC 6238): Google Authenticator, Microsoft
 *    Authenticator, Authy, 1Password… con códigos de recuperación de un solo uso.
 *  · Límite de intentos, por conexión y por cuenta.
 *  · Registro de accesos, correctos y fallidos. Se conserva 12 meses.
 *
 * Todo se guarda en la base de datos, con claves que empiezan por «seg:».
 */

import { comando, contar, olvidarContador, almacenDisponible } from "./almacen.js";
import { hmac, iguales, ipDe, navegadorDe, sha256, tokenAleatorio } from "./sesion.js";

/* ---------- límite de intentos ---------- */

const POR_CONEXION = { max: 8, ventana: 15 * 60 };
const POR_CUENTA = { max: 20, ventana: 60 * 60 };
const limites = (req, usuario) => [
  ["acceso:" + ipDe(req), POR_CONEXION],
  ["cuenta:" + String(usuario).trim().toLowerCase().slice(0, 120), POR_CUENTA]
];

/**
 * Apunta un intento ANTES de comprobar nada, para que varios a la vez no se
 * cuelen. Devuelve los minutos que hay que esperar, o 0 si puede seguir.
 */
export async function intentoBloqueado(req, usuario) {
  let minutos = 0, recien = false;
  for (const [clave, lim] of limites(req, usuario)) {
    const n = await contar(clave, lim.ventana);
    if (n <= lim.max) continue;
    if (n === lim.max + 1) recien = true;
    const ttl = Number(await comando(["TTL", "limite:" + clave]));
    minutos = Math.max(minutos, Math.ceil(Math.max(ttl, 1) / 60));
  }
  // Solo se anota al empezar el bloqueo: insistir no debe llenar el registro.
  if (recien) await anotarAcceso(req, { tipo: "bloqueo", motivo: "Bloqueado por demasiados intentos", usuario });
  return minutos;
}

export async function olvidarIntentos(req, usuario) {
  for (const [clave] of limites(req, usuario)) await olvidarContador(clave);
}

/* ---------- registro de accesos ---------- */

const ACCESOS = "seg:accesos";
const DIAS_ACCESOS = 365;
const MAX_ACCESOS = 5000;

/** tipo: entrada · fallo · bloqueo · evento. Nunca impide entrar. */
export async function anotarAcceso(req, { tipo = "evento", motivo, usuario }) {
  if (!almacenDisponible()) return;
  const ahora = Date.now();
  try {
    await comando(["ZADD", ACCESOS, String(ahora), JSON.stringify({
      id: tokenAleatorio(6), fecha: new Date(ahora).toISOString(), tipo,
      motivo: String(motivo || "").slice(0, 160), usuario: String(usuario || "").slice(0, 120),
      ip: ipDe(req), navegador: navegadorDe(req)
    })]);
    if (Math.random() < 0.05) {
      await comando(["ZREMRANGEBYSCORE", ACCESOS, "-inf", String(ahora - DIAS_ACCESOS * 864e5)]);
      await comando(["ZREMRANGEBYRANK", ACCESOS, "0", String(-MAX_ACCESOS - 1)]);
    }
  } catch (e) {
    console.error("Acceso no anotado:", e.message);
  }
}

export async function ultimosAccesos(n = 40) {
  await comando(["ZREMRANGEBYSCORE", ACCESOS, "-inf", String(Date.now() - DIAS_ACCESOS * 864e5)]);
  return ((await comando(["ZRANGE", ACCESOS, "0", String(n - 1), "REV"])) || []).map((x) => JSON.parse(x));
}

/* ---------- códigos TOTP ---------- */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function aBase32(bytes) {
  let bits = 0, valor = 0, out = "";
  for (const b of bytes) {
    valor = ((valor << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return bits > 0 ? out + B32[(valor << (5 - bits)) & 31] : out;
}

function deBase32(txt) {
  let bits = 0, valor = 0;
  const out = [];
  for (const c of txt) {
    valor = ((valor << 5) | B32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

export async function codigoTOTP(secreto, contador) {
  const mensaje = new Uint8Array(8);
  new DataView(mensaje.buffer).setBigUint64(0, BigInt(contador));
  const h = await hmac(deBase32(secreto), mensaje, "SHA-1");
  const d = h[h.length - 1] & 0xf;
  const num = ((h[d] & 0x7f) << 24) | (h[d + 1] << 16) | (h[d + 2] << 8) | h[d + 3];
  return String(num % 1e6).padStart(6, "0");
}

/** Acepta el código actual y el de 30 s antes o después. Devuelve su contador, o -1. */
export async function comprobarTOTP(secreto, codigo, ahora = Date.now()) {
  const c = String(codigo || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return -1;
  const actual = Math.floor(ahora / 30000);
  for (const contador of [actual, actual - 1, actual + 1]) {
    if (await iguales(await codigoTOTP(secreto, contador), c)) return contador;
  }
  return -1;
}

export const nuevoSecreto = () => aBase32(crypto.getRandomValues(new Uint8Array(20)));

export function uriOtpauth(secreto, usuario) {
  const emisor = "Avalium";
  return `otpauth://totp/${encodeURIComponent(emisor + ":" + usuario)}?secret=${secreto}&issuer=${emisor}&algorithm=SHA1&digits=6&period=30`;
}

/* ---------- cuentas con dos pasos ---------- */

const claveCuenta = (usuario) => "seg:cuenta:" + usuario;
const claveRecuperacion = (usuario) => "seg:recuperacion:" + usuario;

export async function leerCuenta(usuario) {
  const [secreto, desde, ultimoAcceso] = await comando(["HMGET", claveCuenta(usuario), "secreto", "desde", "ultimoAcceso"]);
  return { secreto: secreto || "", desde: desde || "", ultimoAcceso: ultimoAcceso || "", dosPasos: Boolean(secreto) };
}

export const anotarUltimoAcceso = (usuario) => comando(["HSET", claveCuenta(usuario), "ultimoAcceso", new Date().toISOString()]);
export const codigosRestantes = async (usuario) => Number(await comando(["SCARD", claveRecuperacion(usuario)]));

/** Un código ya usado no vuelve a servir: solo el primero que lo reserva entra. */
const gastarCodigo = async (usuario, contador) =>
  (await comando(["SET", `seg:codigo:${usuario}:${contador}`, "1", "NX", "EX", "120"])) === "OK";

const ALFABETO = "abcdefghjkmnpqrstuvwxyz23456789"; // sin 0/o ni 1/l/i
const limpiarRecuperacion = (c) => String(c || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const huellaRecuperacion = (usuario, codigo) => sha256("recuperacion|" + usuario + "|" + limpiarRecuperacion(codigo));

function codigoRecuperacion() {
  let c = "";
  while (c.length < 10) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 248) c += ALFABETO[b % 31]; // 248 = 31 × 8: todas las letras, igual de probables
  }
  return c.slice(0, 5) + "-" + c.slice(5);
}

/** Activa los dos pasos y devuelve los 8 códigos de recuperación (solo se ven ahora). */
export async function activarDosPasos(usuario, secreto, contador) {
  if (!(await gastarCodigo(usuario, contador))) return null;
  const codigos = Array.from({ length: 8 }, codigoRecuperacion);
  const huellas = await Promise.all(codigos.map((c) => huellaRecuperacion(usuario, c)));
  await comando(["DEL", claveRecuperacion(usuario)]);
  await comando(["SADD", claveRecuperacion(usuario), ...huellas]);
  await comando(["HSET", claveCuenta(usuario), "secreto", secreto, "desde", new Date().toISOString()]);
  return codigos;
}

export async function quitarDosPasos(usuario) {
  await comando(["HDEL", claveCuenta(usuario), "secreto", "desde"]);
  await comando(["DEL", claveRecuperacion(usuario)]);
}

/** Comprueba un código de la app o de recuperación. Cada uno sirve una sola vez. */
export async function verificarSegundoPaso(usuario, secreto, codigo) {
  const contador = await comprobarTOTP(secreto, codigo);
  if (contador >= 0) return { ok: await gastarCodigo(usuario, contador), via: "app" };
  if (limpiarRecuperacion(codigo).length === 10) {
    const gastado = Number(await comando(["SREM", claveRecuperacion(usuario), await huellaRecuperacion(usuario, codigo)]));
    if (gastado === 1) return { ok: true, via: "recuperacion", restantes: await codigosRestantes(usuario) };
  }
  return { ok: false };
}

/* ---------- activación pendiente (QR enseñado, código sin confirmar) ---------- */

export const guardarPendiente = (huella, secreto) => comando(["SET", "seg:pendiente:" + huella, secreto, "EX", "600"]);
export const leerPendiente = (huella) => comando(["GET", "seg:pendiente:" + huella]);
export const borrarPendiente = (huella) => comando(["DEL", "seg:pendiente:" + huella]);

/* ---------- paso intermedio: contraseña correcta, falta el código ---------- */

const RETO_SEG = 5 * 60;
const MAX_CODIGOS = 5;

export async function crearReto(usuario) {
  const reto = tokenAleatorio(24);
  await comando(["SET", "seg:reto:" + (await sha256(reto)), usuario, "EX", String(RETO_SEG)]);
  return reto;
}

/** Devuelve { huella, usuario, ultimo } o null si ha caducado o se agotaron los intentos. */
export async function usarReto(reto) {
  if (!/^[a-f0-9]{48}$/.test(String(reto || ""))) return null;
  const huella = await sha256(reto);
  const usuario = await comando(["GET", "seg:reto:" + huella]);
  if (!usuario) return null;
  const n = await contar("reto:" + huella, RETO_SEG);
  if (n > MAX_CODIGOS) { await cerrarReto(huella); return null; }
  return { huella, usuario, ultimo: n === MAX_CODIGOS };
}

/** Devuelve true solo a quien lo cierra: un reto no puede abrir dos sesiones. */
export const cerrarReto = async (huella) => Number(await comando(["DEL", "seg:reto:" + huella])) === 1;
