/**
 * Sesión del panel, para las funciones de /api.
 *
 * middleware.js protege las páginas de /admin, pero no las funciones: cada API
 * que devuelva datos de clientes tiene que comprobar aquí la sesión por sí misma.
 * Es la misma cookie firmada que crea /api/admin-login.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export function leerSesion(req) {
  const secreto = process.env.ADMIN_SECRET;
  if (!secreto) return null;
  const cookies = String((req.headers && req.headers.cookie) || "");
  // Puede haber más de una (una antigua con otra ruta): vale la primera que sea válida.
  for (const parte of cookies.split(";")) {
    const m = parte.trim().match(/^avalium_admin=(.+)$/);
    if (!m) continue;
    const sesion = validar(m[1], secreto);
    if (sesion) return sesion;
  }
  return null;
}

function validar(bruto, secreto) {
  try {
    const token = decodeURIComponent(bruto);
    const punto = token.lastIndexOf(".");
    if (punto < 1) return null;
    const payload = token.slice(0, punto);
    const firma = Buffer.from(token.slice(punto + 1), "base64url");
    const buena = createHmac("sha256", secreto).update(payload).digest();
    if (firma.length !== buena.length || !timingSafeEqual(firma, buena)) return null;
    const d = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!d.exp || Date.now() > d.exp) return null;
    return { usuario: String(d.u || ""), nombre: String(d.n || d.u || "Panel") };
  } catch {
    return null;
  }
}

/** Devuelve { sesion } o { error, estado } listo para responder. */
export function exigirSesion(req) {
  // Además de SameSite=Lax: una petición que venga de otra web no se atiende.
  const sitio = String((req.headers && req.headers["sec-fetch-site"]) || "");
  if (sitio && sitio !== "same-origin" && sitio !== "none") {
    return { error: "Origen no permitido.", estado: 403 };
  }
  const sesion = leerSesion(req);
  if (!sesion) return { error: "La sesión ha caducado. Vuelve a entrar.", estado: 401 };
  return { sesion };
}
