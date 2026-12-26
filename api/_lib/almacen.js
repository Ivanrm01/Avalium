/**
 * Conexión con la base de datos (Redis por HTTP: Upstash, desde Vercel).
 *
 * Los expedientes no se guardan en el repositorio: contienen datos personales y
 * el historial de Git no se puede borrar, así que sería imposible atender un
 * derecho de supresión (art. 17 RGPD). En Redis se borran de verdad.
 *
 * Variables de entorno (cualquiera de los dos pares; las crea la integración):
 *   KV_REST_API_URL / KV_REST_API_TOKEN
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 */

import { usuariosDelPanel } from "./usuarios.js";

function credenciales() {
  // Se recortan espacios y comillas: al pegar el valor en Vercel es fácil
  // arrastrar un salto de línea o unas comillas que rompen la dirección.
  const sinAdornos = (v) => String(v || "").trim().replace(/^["']|["']$/g, "").trim();
  const url = sinAdornos(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
  const token = sinAdornos(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN);
  return { url: url.replace(/\/+$/, ""), token };
}

export function almacenDisponible() {
  const { url, token } = credenciales();
  return Boolean(url && token);
}

/**
 * Comprueba que la dirección es la REST (https://…upstash.io) y no la de
 * conexión directa (redis:// o rediss://), que fetch no sabe abrir y que
 * produce un «fetch failed» sin más explicación.
 */
function comprobarUrl(url) {
  if (/^rediss?:\/\//i.test(url)) {
    throw new Error(
      "La variable KV_REST_API_URL contiene una dirección redis:// (conexión directa). " +
      "Hace falta la dirección REST, que empieza por https:// y termina en upstash.io. " +
      "Está en Upstash → su base de datos → REST API."
    );
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("La variable KV_REST_API_URL no es una dirección válida: debe empezar por https://.");
  }
}

/** Traduce el fallo de red de fetch («fetch failed») a una causa entendible. */
function explicarFalloDeRed(error, url) {
  const causa = (error && error.cause) || {};
  const codigo = causa.code || causa.name || (error && error.name) || "";
  let host = "";
  try { host = new URL(url).host; } catch { /* dirección rara: ya se avisa en comprobarUrl */ }
  const donde = host ? ` (${host})` : "";
  if (codigo === "ENOTFOUND" || codigo === "EAI_AGAIN") {
    return `No se encuentra el servidor del almacén${donde}. La dirección de KV_REST_API_URL no existe: ` +
      "o está mal copiada o la base de datos de Redis se ha borrado o archivado en Upstash.";
  }
  if (codigo === "TimeoutError" || codigo === "AbortError" || codigo === "UND_ERR_CONNECT_TIMEOUT") {
    return `El almacén de expedientes${donde} no responde (tiempo de espera agotado). Pruebe de nuevo en unos minutos.`;
  }
  if (codigo === "ECONNREFUSED") {
    return `El almacén de expedientes${donde} rechaza la conexión. Compruebe que la base de datos de Upstash está activa.`;
  }
  if (/CERT|SSL|TLS/i.test(String(codigo) + " " + (causa.message || ""))) {
    return `No se pudo establecer una conexión segura con el almacén${donde}: ${causa.message || codigo}.`;
  }
  return `No se pudo conectar con el almacén de expedientes${donde}: ${causa.message || codigo || (error && error.message) || "error de red"}.`;
}

/**
 * Todas las claves llevan delante «avalium:». Así la base de datos puede ser la
 * misma que usa otra web sin que se mezclen los expedientes, los turnos ni los
 * accesos. No cambiar: lo ya guardado dejaría de encontrarse.
 */
const PREFIJO = "avalium:";
const VARIAS_CLAVES = ["DEL", "MGET"];
const conPrefijo = ([orden, ...resto]) =>
  [orden, ...resto.map((x, i) => (i === 0 || VARIAS_CLAVES.includes(orden) ? PREFIJO + x : x))];

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Ejecuta un comando de Redis.
 *
 * Si la conexión falla (no el comando), se reintenta dos veces: en Vercel es
 * habitual que la primera petición tras un rato de inactividad reutilice un
 * socket que el servidor ya ha cerrado («other side closed»).
 */
export async function comando(partes) {
  await trasladoHecho();
  return ejecutar(conPrefijo(partes));
}

/* ---------- traslado de lo guardado antes de tener prefijo ---------- */

/*
 * El 26-12-2026 la web funcionó unas horas con la base de datos conectada y sin
 * prefijo. La primera vez se copia lo de Avalium a sus claves nuevas. No se borra
 * nada de lo antiguo, porque puede haber datos de otra web al lado: de los
 * expedientes solo se copian los que tienen la referencia de Avalium.
 *
 * Si la copia falla, falla también lo que se estuviera haciendo: seguir sin ella
 * dejaría entrar solo con contraseña a quien ya tuviera los dos pasos.
 */
const MARCA_TRASLADO = PREFIJO + "trasladado";
const REFERENCIA_AVALIUM = /^S2612(2[5-9]|3[01])-[0-9A-F]{5}$/;
let traslado = null;

function trasladoHecho() {
  if (!traslado) traslado = trasladar().catch((e) => { traslado = null; throw e; });
  return traslado;
}

const enPares = (r) => {
  const out = [];
  for (let i = 0; i + 1 < (r || []).length; i += 2) out.push([r[i], r[i + 1]]);
  return out;
};

async function trasladar() {
  if (await ejecutar(["GET", MARCA_TRASLADO])) return;

  // Una clave con el mismo nombre y otro tipo de dato es de otra web: se deja estar.
  const leer = async (...orden) => {
    try { return await ejecutar(orden); } catch (e) {
      if (/WRONGTYPE/.test(e.message)) return null;
      throw e;
    }
  };
  const copiarHash = async (k, sirve = () => true) => {
    const campos = enPares(await leer("HGETALL", k)).filter(([c]) => sirve(c));
    for (const [c, v] of campos) await ejecutar(["HSETNX", PREFIJO + k, c, v]);
    return campos.map(([c]) => c);
  };
  const copiarRegistro = async (k) => {
    for (const [dato, orden] of enPares(await leer("ZRANGE", k, "0", "-1", "WITHSCORES"))) {
      await ejecutar(["ZADD", PREFIJO + k, String(orden), dato]);
    }
  };

  await copiarRegistro("seg:accesos");
  await copiarRegistro("cookies:consentimientos");
  await copiarHash("cookies:textos");
  for (const { usuario } of usuariosDelPanel()) {
    const codigos = (await leer("SMEMBERS", "seg:recuperacion:" + usuario)) || [];
    if (codigos.length) await ejecutar(["SADD", PREFIJO + "seg:recuperacion:" + usuario, ...codigos]);
    await copiarHash("seg:cuenta:" + usuario);
  }
  for (const id of await copiarHash("lso:resumen", (c) => REFERENCIA_AVALIUM.test(c))) {
    const expediente = await leer("GET", "lso:exp:" + id);
    if (!expediente) continue;
    await ejecutar(["SET", PREFIJO + "lso:exp:" + id, expediente, "NX"]);
    await ejecutar(["ZADD", PREFIJO + "lso:indice", String(Date.parse(JSON.parse(expediente).creado) || Date.now()), id]);
    await copiarHash("lso:escritos:" + id);
  }
  await ejecutar(["SET", MARCA_TRASLADO, new Date().toISOString()]);
}

/* ---------- envío a la base de datos ---------- */

async function ejecutar(partes) {
  const { url, token } = credenciales();
  if (!url || !token) throw new Error("El almacén de expedientes no está configurado.");
  comprobarUrl(url);

  const ESPERAS = [0, 250, 800];
  let ultimoFallo = null;
  for (const ms of ESPERAS) {
    if (ms) await esperar(ms);
    let respuesta;
    try {
      respuesta = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(partes),
        signal: AbortSignal.timeout(6000)
      });
    } catch (error) {
      ultimoFallo = error;
      const codigo = (error && error.cause && error.cause.code) || (error && error.name);
      console.warn("Almacén: fallo de red", codigo || "", (error && error.cause && error.cause.message) || (error && error.message));
      // Una dirección que no existe no va a aparecer por insistir, y tras un
      // tiempo de espera agotado reintentar haría que la función de Vercel
      // superase su propio límite de duración.
      if (codigo === "ENOTFOUND" || codigo === "TimeoutError" || codigo === "AbortError") break;
      continue;
    }
    const cuerpo = await respuesta.json().catch(() => ({}));
    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new Error("El almacén rechaza el token (HTTP " + respuesta.status + "). Revise KV_REST_API_TOKEN en Vercel: debe ser el token de lectura y escritura, no el de solo lectura.");
    }
    if (!respuesta.ok || cuerpo.error) {
      throw new Error("Almacén: " + (cuerpo.error || "HTTP " + respuesta.status));
    }
    return cuerpo.result;
  }
  throw new Error(explicarFalloDeRed(ultimoFallo, url));
}

/** Prueba rápida de conexión, para los diagnósticos de los paneles. */
export async function probarAlmacen() {
  if (!almacenDisponible()) return { ok: false, error: "Faltan KV_REST_API_URL y KV_REST_API_TOKEN." };
  const { url } = credenciales();
  let host = "";
  try { host = new URL(url).host; } catch { /* nada */ }
  const inicio = Date.now();
  try {
    const r = await comando(["PING"]);
    return { ok: r === "PONG", host, ms: Date.now() - inicio };
  } catch (error) {
    return { ok: false, host, error: error.message };
  }
}

/**
 * Contador con caducidad, para limitar envíos y accesos. Devuelve cuántas veces
 * se ha llamado con esa clave dentro de la ventana.
 */
export async function contar(clave, segundos) {
  const k = "limite:" + clave;
  const n = Number(await comando(["INCR", k]));
  // En cada llamada, y solo si no la tiene (NX): si una vez no llega a ponerse, la
  // pone la siguiente, y el límite nunca se queda bloqueado para siempre.
  await comando(["EXPIRE", k, String(segundos), "NX"]);
  return n;
}

export const olvidarContador = (clave) => comando(["DEL", "limite:" + clave]);

/**
 * Ejecuta una tarea con el expediente reservado: dos guardados a la vez se hacen
 * uno detrás de otro y ninguno pisa al otro. La reserva caduca sola.
 */
export async function reservado(clave, tarea) {
  const k = "cerrojo:" + clave;
  const mia = Math.random().toString(36).slice(2) + Date.now();
  let libre = false;
  for (let i = 0; i < 25 && !libre; i++) {
    if (i) await esperar(200);
    libre = (await comando(["SET", k, mia, "NX", "EX", "60"])) === "OK";
  }
  if (!libre) {
    throw Object.assign(new Error("Se está guardando otro cambio en este expediente. Inténtalo de nuevo en unos segundos."), { ocupado: true });
  }
  try {
    return await tarea();
  } finally {
    try {
      if ((await comando(["GET", k])) === mia) await comando(["DEL", k]);
    } catch (e) {
      console.error("Reserva no liberada (caduca sola):", e.message);
    }
  }
}
