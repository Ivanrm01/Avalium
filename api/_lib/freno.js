/**
 * Freno de los formularios públicos.
 *  · Por conexión: cuántos envíos se admiten desde un mismo sitio.
 *  · Por destinatario: cuántos correos automáticos puede recibir una dirección al
 *    día, y cuántos salen en total a la hora. Así nadie puede usar la web para
 *    llenar el buzón de otra persona ni para mandar correo masivo.
 *
 * El aviso al despacho no depende del segundo: el contacto llega siempre.
 * Las conexiones y los correos no se guardan tal cual, solo su huella.
 */

import { almacenDisponible, contar } from "./almacen.js";
import { ipDe, peticionPropia, sha256 } from "./sesion.js";

const DIA = 24 * 3600;
const POR_CORREO = 3; // correos automáticos por dirección y día
const POR_HORA = 60; // correos automáticos a clientes, entre todos los formularios

// Solo si no hay base de datos o no responde: dura lo que viva el servidor.
const memoria = new Map();
function contarEnMemoria(clave, segundos) {
  const ahora = Date.now();
  if (memoria.size > 5000) for (const [k, x] of memoria) if (x.hasta <= ahora) memoria.delete(k);
  let x = memoria.get(clave);
  if (!x || x.hasta <= ahora) memoria.set(clave, x = { n: 0, hasta: ahora + segundos * 1000 });
  return ++x.n;
}

async function sumar(clave, segundos) {
  if (almacenDisponible()) {
    try { return await contar(clave, segundos); } catch (e) {
      console.error("Freno sin base de datos:", e.message);
    }
  }
  return contarEnMemoria(clave, segundos);
}

/** En IPv6 una misma conexión dispone de un /64 entero: cuenta como una sola. */
function conexion(req) {
  const ip = ipDe(req);
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [a, b] = ip.toLowerCase().split("::");
  const x = a ? a.split(":") : [], y = b ? b.split(":") : [];
  const todo = b === undefined ? x : [...x, ...Array(Math.max(0, 8 - x.length - y.length)).fill("0"), ...y];
  return todo.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** ¿Hay que parar este envío? «segundos» es la ventana en la que se cuenta. */
export async function envioFrenado(req, formulario, maximo, segundos) {
  return (await sumar(`form:${formulario}:${(await sha256("ip|" + conexion(req))).slice(0, 32)}`, segundos)) > maximo;
}

/** Un formulario enviado desde otra web no se atiende. */
export const envioAjeno = (req) => !peticionPropia(req);

/** nombre+algo@… llega al mismo buzón, y en Gmail los puntos no cuentan. */
function buzon(email) {
  const [local, dominio] = String(email).trim().toLowerCase().split("@");
  const base = local.split("+")[0];
  return /^(gmail|googlemail)\.com$/.test(dominio) ? base.replace(/\./g, "") + "@gmail.com" : base + "@" + dominio;
}

/** ¿Se puede mandar ahora un correo automático a esta dirección? Cuenta el envío. */
export async function puedeRecibir(email) {
  if ((await sumar("correo:" + (await sha256("correo|" + buzon(email))).slice(0, 32), DIA)) > POR_CORREO) return false;
  if ((await sumar("correo:total", 3600)) <= POR_HORA) return true;
  console.error("Tope de correos automáticos por hora alcanzado");
  return false;
}

/**
 * Nombre para saludar en un correo automático. Si parece un enlace o un anuncio,
 * se saluda sin nombre: nadie debe poder mandar su mensaje con nuestro remitente.
 */
export function nombreParaSaludar(nombre) {
  const n = String(nombre || "").replace(/\s+/g, " ").trim();
  return n.length <= 60 && /^[\p{L}\p{M}'’ªº. -]+$/u.test(n) && !/\.\p{L}{2,}|www/iu.test(n) ? n : "";
}
