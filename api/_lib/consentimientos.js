/**
 * Registro de consentimientos de cookies (art. 7.1 RGPD: hay que poder
 * demostrar que se obtuvo el consentimiento).
 *
 * De cada decisión se guarda: identificador aleatorio del navegador, fecha,
 * versión de la política, texto literal mostrado, categorías aceptadas y
 * huellas irreversibles de la IP y del navegador. Nunca la IP en claro.
 *
 * Se conserva 4 años: los 12 meses de vigencia más la prescripción.
 */

import { comando } from "./almacen.js";
import { hmac, ipDe, navegadorDe, sha256, tokenAleatorio } from "./sesion.js";

const REGISTRO = "cookies:consentimientos";
const TEXTOS = "cookies:textos"; // cada texto se guarda una vez; el registro apunta a él
const AÑOS = 4;
const PAGINA = 1000;
const MAXIMO = 50000;
const MAX_TEXTOS = 200; // el texto llega del navegador: que nadie llene la base de datos

export const VIAS = ["aviso-aceptar", "aviso-rechazar", "panel-aceptar", "panel-rechazar", "panel-guardar", "contenido-social"];

const plano = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);

// Sin la clave secreta no se puede volver a la IP original, ni probando todas.
export async function huella(valor) {
  const secreto = process.env.CONSENT_SALT || process.env.ADMIN_SECRET;
  if (!valor || !secreto) return "";
  const h = await hmac(secreto, "consentimiento|" + valor);
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function anotarConsentimiento(req, d) {
  const ahora = Date.now();
  const texto = plano(d.texto, 4000);
  const idTexto = texto ? (await sha256(texto)).slice(0, 16) : "";
  if (texto && Number(await comando(["HLEN", TEXTOS])) < MAX_TEXTOS) await comando(["HSETNX", TEXTOS, idTexto, texto]);
  await comando(["ZADD", REGISTRO, String(ahora), JSON.stringify({
    n: tokenAleatorio(4),
    fecha: new Date(ahora).toISOString(),
    id: d.id,
    version: plano(d.version, 20),
    analitica: d.analitica === true,
    social: d.social === true,
    via: VIAS.includes(d.via) ? d.via : "",
    pagina: /^\//.test(String(d.pagina)) ? plano(d.pagina, 200) : "",
    ip: await huella(ipDe(req)),
    navegador: await huella(navegadorDe(req)),
    texto: idTexto
  })]);
  if (Math.random() < 0.01) await borrarCaducados();
}

async function borrarCaducados() {
  const limite = new Date();
  limite.setFullYear(limite.getFullYear() - AÑOS);
  await comando(["ZREMRANGEBYSCORE", REGISTRO, "-inf", String(limite.getTime())]);
}

export async function resumenConsentimientos() {
  const total = Number(await comando(["ZCARD", REGISTRO]));
  const [ultimo] = (await comando(["ZRANGE", REGISTRO, "0", "0", "REV"])) || [];
  return { total, ultimo: ultimo ? JSON.parse(ultimo).fecha : null };
}

/** Del más reciente al más antiguo; con «id», solo los de ese visitante. */
export async function listarConsentimientos({ id = "", limite = MAXIMO } = {}) {
  await borrarCaducados();
  const textos = {};
  const pares = (await comando(["HGETALL", TEXTOS])) || [];
  for (let i = 0; i + 1 < pares.length; i += 2) textos[pares[i]] = pares[i + 1];

  const out = [];
  for (let desde = 0; desde < MAXIMO && out.length < limite; desde += PAGINA) {
    const pagina = (await comando(["ZRANGE", REGISTRO, String(desde), String(desde + PAGINA - 1), "REV"])) || [];
    for (const bruto of pagina) {
      const r = JSON.parse(bruto);
      if (id && r.id !== id) continue;
      out.push(Object.assign(r, { texto: textos[r.texto] || "" }));
    }
    if (pagina.length < PAGINA) break;
  }
  return out.slice(0, limite);
}

export function aCsv(registros) {
  // El apóstrofo evita que Excel ejecute como fórmula un texto enviado desde fuera.
  const celda = (v) => {
    const t = String(v ?? "");
    return '"' + (/^[=+\-@\t]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"';
  };
  const cabecera = "fecha;identificador;version_politica;analitica;redes_sociales;via;pagina;huella_ip;huella_navegador;texto_mostrado";
  const filas = registros.map((r) => [
    r.fecha, r.id, r.version, r.analitica ? "si" : "no", r.social ? "si" : "no", r.via, r.pagina, r.ip, r.navegador, r.texto
  ].map(celda).join(";"));
  return "\uFEFF" + [cabecera, ...filas].join("\r\n");
}
