/**
 * Resumen diario de segunda oportunidad: lo que pide atención hoy.
 *
 * Lo usan el aviso automático de cada mañana (api/lso-avisos.js, con Vercel
 * Cron) y el botón «Resumen de hoy» del panel.
 */

import { listarResumenes, leerVarios, leerExpediente, borrarExpediente } from "./almacen.js";
import { reservado } from "../almacen.js";
import { anotarAcceso } from "../seguridad.js";
import { enviarCorreo, correoConfigurado } from "./correo.js";
import { M, hoy, despachoPorDefecto, anotar, persistir, alDia, resumir } from "./comun.js";
import { resumenDiario, listaDocumentos } from "./correos.js";

const CERRADAS = ["descartado", "exonerado"];
const DIAS_PLAZO = 5; // días hábiles de antelación con que aparece un plazo
const DIAS_DOCUMENTACION = 7;
const MAX_RECORDATORIOS = 4;
const MAX_BORRADOS = 50; // por pasada; el resto, en la siguiente
const DIAS_AVISO_BORRADO = 15;

const diasDesde = (iso, dia) => Math.floor((Date.parse(dia + "T12:00:00Z") - Date.parse(String(iso || dia).slice(0, 10) + "T12:00:00Z")) / 86400000);
const fc = (f) => String(f || "").slice(0, 10).split("-").reverse().join("/");

/** Todos los resúmenes, con lo que depende de hoy. */
const listado = async (dia) => (await listarResumenes()).map((x) => alDia(x, dia));

/**
 * Borra los contactos que no contrataron y llevan más de un año sin movimiento, el
 * plazo de la política de privacidad, y devuelve el listado que queda. Se hace cada
 * mañana con el aviso diario y también al abrir el panel. No se puede deshacer: por
 * eso se comprueba otra vez con el expediente completo, y reservado, antes de borrar.
 */
export async function listarYBorrarCaducados(dia = hoy()) {
  const caduca = (x) => x.conservacionVencida && Boolean(x.borradoPrevisto);
  const todos = await listado(dia);
  const candidatos = todos.filter(caduca).slice(0, MAX_BORRADOS);
  const borrados = [];
  for (const { id } of candidatos) {
    try {
      await reservado(id, async () => {
        const e = await leerExpediente(id);
        if (!e || !caduca(alDia(resumir(e), dia))) return;
        await borrarExpediente(id);
        borrados.push(id);
      });
    } catch (e) {
      console.error("Borrado automático pendiente de", id, e.message);
    }
  }
  // Queda constancia de la referencia, sin ningún dato personal.
  for (const id of borrados) {
    await anotarAcceso({ headers: {} }, { motivo: `Contacto ${id} borrado: un año sin movimiento` });
  }
  return { todos: borrados.length ? await listado(dia) : todos, borrados };
}

export async function prepararDiario({ enviar = false, recordar = false, siempre = false } = {}) {
  const dia = hoy();
  const op = { festivosExtra: despachoPorDefecto().festivos };
  const { todos, borrados } = await listarYBorrarCaducados(dia);
  const vivos = todos.filter((x) => !CERRADAS.includes(x.fase));

  const plazos = [];
  vivos.forEach((x) => (x.plazos || []).forEach((p) => {
    const restantes = M.habilesRestantes(dia, p.vence, op);
    if (restantes <= DIAS_PLAZO) plazos.push(Object.assign({ expediente: x.id, cliente: x.nombre, restantes }, p));
  }));
  plazos.sort((a, b) => a.restantes - b.restantes);

  const sinLlamar = vivos
    .filter((x) => x.fase === "nuevo" && !x.primerContacto)
    .sort((a, b) => Boolean(b.urgente) - Boolean(a.urgente))
    .map((x) => ({ id: x.id, nombre: x.nombre, telefono: x.telefono, prioridad: x.prioridad, urgente: x.urgente, desde: fc(x.creado) }));

  const seguimientos = vivos.filter((x) => x.proximoSeguimiento && x.proximoSeguimiento <= dia && x.fase !== "nuevo");

  const documentacion = vivos
    .filter((x) => x.fase === "documentacion" && x.docs && x.docs.ok < x.docs.total)
    .map((x) => Object.assign({ dias: diasDesde(x.faseCambiada, dia) }, x))
    .filter((x) => x.dias >= DIAS_DOCUMENTACION);

  const cuotas = vivos.filter((x) => x.cuotaVencida);
  // Los que se borrarán en unos días y los que llegaron a contratar, que se revisan a mano.
  const conservacion = todos.filter((x) => x.borradoPrevisto
    ? x.borradoPrevisto <= M.sumarDias(dia, DIAS_AVISO_BORRADO) : x.conservacionVencida);

  // Recordatorio al cliente de la documentación (solo si se activa LSO_RECORDATORIOS=si).
  const recordatorios = [];
  if (recordar && process.env.LSO_RECORDATORIOS === "si" && correoConfigurado()) {
    const candidatos = vivos.filter((x) => x.fase === "documentacion" && x.email && x.docs && x.docs.ok < x.docs.total);
    for (const e of await leerVarios(candidatos.map((x) => x.id))) {
      const r = e.recordatorios || { n: 0, ultimo: "" };
      if (r.n >= MAX_RECORDATORIOS || (r.ultimo && diasDesde(r.ultimo, dia) < 7)) continue;
      if (diasDesde(e.faseCambiada, dia) < 3) continue; // margen tras pedirle la documentación
      try {
        const m = listaDocumentos(e);
        if (!m.pendientes) continue;
        await enviarCorreo({ remitente: "Avalium", para: e.cliente.email, asunto: m.asunto, html: m.html });
        // Se vuelve a leer: alguien puede haberlo editado mientras salía el correo.
        await reservado(e.id, async () => {
          const actual = await leerExpediente(e.id);
          if (!actual) return;
          actual.recordatorios = { n: r.n + 1, ultimo: dia };
          anotar(actual, "Aviso automático", `Recordatorio de documentación n.º ${r.n + 1} enviado al cliente`, "email");
          await persistir(actual);
        });
        recordatorios.push(e.cliente.nombre);
      } catch (err) {
        console.error("Recordatorio de documentación no enviado a", e.id, err.message);
      }
    }
  }

  const datos = { hoy: dia, plazos, sinLlamar, seguimientos, documentacion, cuotas, conservacion, borrados, recordatorios };
  const correo = resumenDiario(datos);
  let enviado = false;
  if (enviar && correoConfigurado() && (correo.total > 0 || siempre)) {
    await enviarCorreo({ remitente: "Panel Avalium", asunto: correo.asunto, html: correo.html });
    enviado = true;
  }
  return Object.assign(datos, { total: correo.total, enviado, asunto: correo.asunto });
}
