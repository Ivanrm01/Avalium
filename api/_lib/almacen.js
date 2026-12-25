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
        body: JSON.stringify(conPrefijo(partes)),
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
  // La caducidad se pone al crearlo: si fallara después, el bloqueo sería para siempre.
  await comando(["SET", k, "0", "EX", String(segundos), "NX"]);
  return Number(await comando(["INCR", k]));
}

export const olvidarContador = (clave) => comando(["DEL", "limite:" + clave]);
