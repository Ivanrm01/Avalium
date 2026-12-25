/**
 * Registro de consentimientos de cookies.
 *   POST  lo llama el aviso de cookies de la web en cada decisión
 *   GET   solo con sesión en el panel:
 *           /api/consentimiento               JSON, los últimos 1.000
 *           /api/consentimiento?formato=csv   CSV para Excel, todos
 *           /api/consentimiento?id=xxxx       historial de un visitante
 */

import { exigirSesion, ipDe, peticionPropia } from "./_lib/sesion.js";
import { almacenDisponible, contar } from "./_lib/almacen.js";
import { aCsv, anotarConsentimiento, huella, listarConsentimientos } from "./_lib/consentimientos.js";

const MAX_ENVIOS = 30; // por conexión, cada 10 minutos

async function anotar(req, res) {
  if (!peticionPropia(req)) return res.status(403).json({ error: "Origen no permitido." });
  let d = null;
  try { d = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { /* no válido */ }
  if (!d || typeof d !== "object" || !/^[0-9a-f-]{16,40}$/.test(String(d.id))) {
    return res.status(400).json({ error: "Datos no válidos." });
  }
  if (!almacenDisponible()) return res.status(503).json({ error: "Registro no disponible." });
  if ((await contar("cookies:" + (await huella(ipDe(req))), 600)) > MAX_ENVIOS) {
    return res.status(429).json({ error: "Demasiados envíos." });
  }
  await anotarConsentimiento(req, d);
  return res.status(200).json({ ok: true });
}

async function consultar(req, res) {
  const control = await exigirSesion(req);
  if (control.error) return res.status(control.estado).json({ error: control.error });
  if (!almacenDisponible()) return res.status(503).json({ error: "Falta conectar la base de datos." });

  const q = req.query || {};
  const id = String(q.id || "").toLowerCase().slice(0, 40);
  if (q.formato === "csv") {
    const hoy = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="consentimientos-cookies-${hoy}.csv"`);
    return res.status(200).send(aCsv(await listarConsentimientos({ id })));
  }
  const registros = await listarConsentimientos({ id, limite: 1000 });
  return res.status(200).json({ total: registros.length, registros });
}

export default async function handler(req, res) {
  try {
    if (req.method === "POST") return await anotar(req, res);
    if (req.method === "GET") return await consultar(req, res);
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método no permitido" });
  } catch (e) {
    console.error("Registro de consentimientos:", e.message);
    return res.status(500).json({ error: "No se ha podido usar el registro de consentimientos." });
  }
}
