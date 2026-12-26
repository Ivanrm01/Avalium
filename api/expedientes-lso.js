/**
 * API del panel de Ley de Segunda Oportunidad.
 *
 * Acciones: diagnostico, listar, crear, abrir, actualizar, registrar, escrito,
 * guardarEscrito, word, correo, resumenDiario, borrar.
 * Exige la sesión del panel (api/_lib/sesion.js) en todas las acciones.
 *
 * Los imports son estáticos a propósito: Vercel decide qué archivos empaqueta
 * analizando el código.
 */

import { exigirSesion } from "./_lib/sesion.js";
import {
  almacenDisponible, listarResumenes, leerExpediente, borrarExpediente,
  guardarTextoEscrito, leerTextoEscrito, expedientePorTelefono
} from "./_lib/lso/almacen.js";
import { probarAlmacen, reservado } from "./_lib/almacen.js";
import { enviarCorreo, correoConfigurado } from "./_lib/lso/correo.js";
import {
  M, E, limpio, fecha, anotar, conDespacho, despachoPorDefecto, equipo, tarifas, hoy, FUENTES,
  nuevoExpediente, persistir, sanearAcreedores, sanearBienes, sanearCliente, sanearDocumentos,
  sanearJudicial, sanearPagos
} from "./_lib/lso/comun.js";
import { avisoAvance, listaDocumentos } from "./_lib/lso/correos.js";
import { escritoAWord, nombreArchivo } from "./_lib/lso/word.js";
import { prepararDiario, listarYBorrarCaducados } from "./_lib/lso/diario.js";

const FASES = M.FASES.map((f) => f.id);
const nombreFase = (id) => (M.FASES.find((f) => f.id === id) || {}).nombre || id;

/** Días hábiles hasta el siguiente intento cuando el contacto no contesta. */
const ESPERAS = [1, 2, 4];

function sumarHabiles(desde, n, festivos) {
  let f = desde;
  for (let i = 0; i < n; i++) f = M.siguienteHabil(f, { festivosExtra: festivos });
  return f;
}

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Método no permitido" });
    }

    let d = {};
    try {
      d = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    } catch {
      return res.status(400).json({ error: "El cuerpo de la petición no es JSON válido." });
    }
    const accion = limpio(d.accion, 30);

    const control = await exigirSesion(req);
    if (control.error) return res.status(control.estado).json({ error: control.error });
    const quien = control.sesion.nombre;

    if (accion === "diagnostico") {
      return res.status(200).json({
        nodo: process.version,
        modulos: {
          "sesion": typeof exigirSesion === "function" ? "cargado" : "ERROR",
          "_almacen-lso.js": typeof listarResumenes === "function" ? "cargado" : "ERROR",
          "lso-motor.js": M ? "cargado" : "ERROR",
          "lso-escritos.js": E ? "cargado" : "ERROR",
          "_word-lso.js (docx)": typeof escritoAWord === "function" ? "cargado" : "ERROR"
        },
        conexion_almacen: await probarAlmacen(),
        entorno: {
          almacen: almacenDisponible(),
          correo: correoConfigurado(),
          letrado: Boolean(process.env.DESPACHO_LETRADO),
          procurador: Boolean(process.env.DESPACHO_PROCURADOR),
          festivos_locales: Boolean(process.env.DESPACHO_FESTIVOS),
          reparto_por_turnos: Boolean(process.env.LSO_RESPONSABLES),
          tarifas_propias: Boolean(process.env.LSO_TARIFAS),
          recordatorios_al_cliente: process.env.LSO_RECORDATORIOS === "si",
          aviso_diario: Boolean(process.env.CRON_SECRET)
        }
      });
    }

    // El Word no necesita almacén: se genera con el texto que manda el panel.
    if (accion === "word") {
      const contenido = String(d.contenido || "").slice(0, 400000);
      if (!contenido.trim()) return res.status(400).json({ error: "El escrito está vacío." });
      const titulo = limpio(d.titulo, 200) || "Escrito";
      const buffer = await escritoAWord(titulo, contenido);
      return res.status(200).json({
        nombre: nombreArchivo(limpio(d.referencia, 40), titulo),
        base64: Buffer.from(buffer).toString("base64")
      });
    }

    if (!almacenDisponible()) {
      return res.status(500).json({
        error: "Falta conectar la base de datos. En Vercel: Storage → Upstash for Redis → conectar a este proyecto, y volver a desplegar."
      });
    }

    if (accion === "listar") {
      return res.status(200).json({
        expedientes: (await listarYBorrarCaducados()).todos,
        quien,
        hoy: hoy(),
        festivos: despachoPorDefecto().festivos,
        equipo: equipo(),
        fuentes: FUENTES
      });
    }

    if (accion === "resumenDiario") {
      const diario = await prepararDiario({ enviar: d.enviar === true, recordar: false, siempre: true });
      return res.status(200).json(diario);
    }

    if (accion === "crear") {
      const c = sanearCliente(d.cliente);
      if (!c.nombre) return res.status(400).json({ error: "Indica al menos el nombre." });
      const existente = d.duplicar === true ? null : await expedientePorTelefono(c.telefono);
      if (existente) {
        const x = await leerExpediente(existente);
        const de = (x && x.cliente && x.cliente.nombre) || "otro contacto";
        return res.status(409).json({ error: `Ese teléfono ya está en el expediente ${existente}, de ${de}.`, existente });
      }
      const e = nuevoExpediente({
        cliente: Object.assign({ telefono: "", email: "", provincia: "", canal: "llamada", franja: "indiferente", observaciones: "" }, c),
        respuestas: null,
        origen: { fuente: FUENTES[d.fuente] ? d.fuente : "telefono", campana: "", utm: {} },
        quien,
        asignado: limpio(d.asignado, 120) || quien
      });
      if (d.notas) anotar(e, quien, limpio(d.notas, 2000), "nota");
      await persistir(e);
      return res.status(200).json({ expediente: conDespacho(e) });
    }

    if (accion === "borrar") {
      const ids = (Array.isArray(d.ids) ? d.ids : [d.id]).map((x) => limpio(x, 40)).filter(Boolean).slice(0, 100);
      if (!ids.length) return res.status(400).json({ error: "No se ha indicado ningún expediente." });
      let borrados = 0;
      const ocupados = [];
      for (const id of ids) {
        try {
          // Reservado: un guardado a medias volvería a crear lo que se acaba de borrar.
          await reservado(id, async () => {
            if (!(await leerExpediente(id))) return;
            await borrarExpediente(id);
            borrados++;
            console.log("Expediente LSO borrado", id, "por", control.sesion.usuario);
          });
        } catch (e) {
          if (!e.ocupado) throw e;
          ocupados.push(id);
        }
      }
      if (ocupados.length) {
        return res.status(409).json({
          error: `No se ha podido eliminar ${ocupados.join(", ")} porque se está guardando otro cambio. Inténtalo de nuevo en unos segundos.` +
            (borrados ? ` Los demás (${borrados}) sí se han eliminado.` : ""),
          borrados, ocupados
        });
      }
      if (!borrados) return res.status(404).json({ error: "No se ha encontrado ningún expediente de los indicados." });
      return res.status(200).json({ ok: true, borrados });
    }

    // A partir de aquí todas las acciones son sobre un expediente. Las que lo
    // cambian lo reservan, para que dos guardados a la vez no se pisen.
    const idExp = limpio(d.id, 40);
    const tarea = () => sobreExpediente({ res, d, accion, quien, idExp });
    if (["actualizar", "registrar", "guardarEscrito", "correo"].includes(accion)) return await reservado(idExp, tarea);
    return await tarea();
  } catch (error) {
    console.error("Panel de segunda oportunidad:", error);
    return res.status(500).json({ error: (error && error.message) || "Error inesperado en el servidor." });
  }
}

/**
 * Partes del expediente que otra persona ha cambiado desde que se abrió la ficha.
 * «base» son las versiones que tenía delante quien guarda.
 */
function pisados(e, cambios, base) {
  if (!base || typeof base !== "object") return [];
  return Object.keys(cambios).filter((k) => PARTES[k] && (Number((e.versiones || {})[k]) || 0) !== (Number(base[k]) || 0));
}

const PARTES = {
  notas: "las notas", proximoSeguimiento: "el seguimiento", cita: "la consulta", cliente: "los datos de contacto",
  comercial: "la autorización comercial", respuestas: "el test", documentos: "la documentación", honorarios: "los honorarios",
  judicial: "el expediente judicial", despacho: "el letrado que firma", acreedores: "los acreedores", bienes: "los bienes"
};

async function sobreExpediente({ res, d, accion, quien, idExp }) {
  const e = await leerExpediente(idExp);
  if (!e) return res.status(404).json({ error: "Expediente no encontrado." });

  if (accion === "abrir") {
    return res.status(200).json({ expediente: conDespacho(e), equipo: equipo(), hoy: hoy(), fuentes: FUENTES });
  }

  if (accion === "actualizar") {
    const c = d.cambios || {};
    const faseAntes = e.fase;
    const conflicto = pisados(e, c, d.base);
    if (conflicto.length) {
      return res.status(409).json({
        error: `Otra persona ha cambiado ${conflicto.map((k) => PARTES[k]).join(", ")} mientras tenías la ficha abierta, y no se ha guardado nada. ` +
          "Lo que has escrito sigue en pantalla: cópialo, pulsa «Descartar» para ver la versión actual y vuelve a ponerlo."
      });
    }
    const antes = Object.fromEntries(Object.keys(PARTES).map((k) => [k, JSON.stringify(e[k])]));

    if (c.fase && FASES.includes(c.fase) && c.fase !== e.fase) {
      e.fase = c.fase;
      e.faseCambiada = new Date().toISOString();
      anotar(e, quien, `Fase: ${nombreFase(faseAntes)} → ${nombreFase(e.fase)}`, "fase");
      if (M.FASES_CLIENTE.includes(e.fase) && !e.judicial) e.judicial = sanearJudicial(E.judicialInicial(e));
    }
    if (c.motivoDescarte !== undefined) e.motivoDescarte = limpio(c.motivoDescarte, 300);
    if (c.asignado !== undefined && c.asignado !== e.asignado) {
      e.asignado = limpio(c.asignado, 120);
      anotar(e, quien, e.asignado ? `Asignado a ${e.asignado}` : "Sin asignar", "sistema");
    }
    if (typeof c.notas === "string") e.notas = limpio(c.notas, 8000);
    if (c.proximoSeguimiento !== undefined) e.proximoSeguimiento = fecha(c.proximoSeguimiento);
    if (c.cita !== undefined) {
      const cita = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(c.cita)) ? String(c.cita) : "";
      if (cita && cita !== e.cita) anotar(e, quien, `Consulta fijada para el ${cita.slice(0, 10).split("-").reverse().join("/")} a las ${cita.slice(11)}`, "cita");
      e.cita = cita;
    }
    if (c.comercial !== undefined) e.comercial = Boolean(c.comercial);
    if (c.cliente) e.cliente = sanearCliente(c.cliente, e.cliente);
    if (c.respuestas && M.validarRespuestas(c.respuestas)) {
      e.respuestas = M.normalizarRespuestas(c.respuestas);
      e.resultado = M.evaluar(e.respuestas, tarifas());
      anotar(e, quien, "Respuestas del test corregidas y reevaluadas", "sistema");
    }
    if (c.documentos) {
      const habia = Object.values(e.documentos || {}).filter((x) => x.estado === "recibido" || x.estado === "validado").length;
      e.documentos = sanearDocumentos(c.documentos);
      const despues = Object.values(e.documentos).filter((x) => x.estado === "recibido" || x.estado === "validado").length;
      if (despues !== habia) anotar(e, quien, `Documentación: ${despues} documento${despues === 1 ? "" : "s"} recibido${despues === 1 ? "" : "s"}`, "documento");
    }
    if (c.honorarios) {
      e.honorarios = {
        importe: Math.max(0, Math.round((Number(c.honorarios.importe) || 0) * 100) / 100),
        pagos: sanearPagos(c.honorarios.pagos)
      };
    }
    if (c.judicial) e.judicial = sanearJudicial(c.judicial);
    if (c.acreedores) e.acreedores = sanearAcreedores(c.acreedores);
    if (c.bienes) e.bienes = sanearBienes(c.bienes);
    if (c.despacho) {
      const dd = c.despacho;
      e.despacho = {
        letrado: limpio(dd.letrado, 160),
        colegiado: limpio(dd.colegiado, 20),
        colegio: limpio(dd.colegio, 80),
        procurador: limpio(dd.procurador, 160)
      };
    }

    e.versiones = e.versiones || {};
    Object.keys(PARTES).filter((k) => c[k] !== undefined && JSON.stringify(e[k]) !== antes[k])
      .forEach((k) => { e.versiones[k] = (Number(e.versiones[k]) || 0) + 1; });
    await persistir(e);

    let aviso = "";
    if (c.avisarCliente && e.fase !== faseAntes && e.cliente && e.cliente.email && correoConfigurado()) {
      const m = avisoAvance(e);
      if (m) {
        try {
          await enviarCorreo({ remitente: "Avalium", para: e.cliente.email, asunto: m.asunto, html: m.html });
          anotar(e, quien, `Aviso de avance enviado al cliente: ${m.asunto}`, "email");
          await persistir(e);
          aviso = "Se ha avisado al cliente por correo.";
        } catch (err) {
          aviso = "No se pudo enviar el aviso al cliente: " + err.message;
        }
      }
    }
    return res.status(200).json({ expediente: conDespacho(e), aviso });
  }

  if (accion === "registrar") {
    const tipo = ["llamada", "whatsapp", "email", "nota"].includes(d.tipo) ? d.tipo : "nota";
    const resultado = ["contesta", "no_contesta"].includes(d.resultado) ? d.resultado : "";
    const texto = limpio(d.texto, 2000);
    const etiquetas = { llamada: "Llamada", whatsapp: "WhatsApp", email: "Correo", nota: "Nota" };
    const partes = [etiquetas[tipo]];
    if (resultado === "contesta") partes.push("contesta");
    if (resultado === "no_contesta") partes.push("no contesta");
    anotar(e, quien, partes.join(" · ") + (texto ? ": " + texto : ""), tipo);

    if (tipo !== "nota" && resultado !== "no_contesta" && !e.primerContacto) e.primerContacto = new Date().toISOString();
    if (tipo !== "nota" && e.fase === "nuevo") {
      e.fase = "contactado";
      e.faseCambiada = new Date().toISOString();
      anotar(e, quien, "Fase: Nuevo → Contactado", "fase");
    }
    const festivos = despachoPorDefecto().festivos;
    if (resultado === "no_contesta") {
      e.intentos = (e.intentos || 0) + 1;
      e.proximoSeguimiento = sumarHabiles(hoy(), ESPERAS[Math.min(e.intentos - 1, ESPERAS.length - 1)], festivos);
    } else if (resultado === "contesta") {
      e.intentos = 0;
      if (e.proximoSeguimiento && e.proximoSeguimiento <= hoy()) e.proximoSeguimiento = "";
    }
    await persistir(e);
    return res.status(200).json({ expediente: conDespacho(e) });
  }

  if (accion === "escrito") {
    const clave = limpio(d.clave, 120);
    return res.status(200).json({
      contenido: await leerTextoEscrito(e.id, clave),
      meta: (e.escritos || {})[clave] || null
    });
  }

  if (accion === "guardarEscrito") {
    const clave = limpio(d.clave, 120);
    const tipo = limpio(d.tipo, 40);
    if (!E.definicion(tipo) || !clave.startsWith(tipo)) return res.status(400).json({ error: "Tipo de escrito desconocido." });
    const contenido = String(d.contenido || "").slice(0, 400000);
    if (!contenido.trim()) return res.status(400).json({ error: "El escrito está vacío." });
    const estado = ["borrador", "revisado", "presentado"].includes(d.estado) ? d.estado : "borrador";
    const faltan = E.pendientes(contenido);
    if (estado !== "borrador" && faltan.length) {
      return res.status(400).json({ error: `${faltan.length === 1 ? "Queda 1 dato" : `Quedan ${faltan.length} datos`} por completar: ${faltan.slice(0, 4).join(", ")}${faltan.length > 4 ? "…" : ""}` });
    }
    e.escritos = e.escritos || {};
    const ahora = new Date().toISOString();
    const previo = e.escritos[clave] || { creado: ahora, autor: quien };
    if (d.base !== undefined && String(d.base) !== String(previo.actualizado || "")) {
      return res.status(409).json({ error: "Otra persona ha guardado este escrito mientras lo tenías abierto, y no se ha guardado nada. Copia tu texto, vuelve al expediente y abre de nuevo el escrito." });
    }
    const meta = Object.assign({}, previo, {
      tipo,
      refId: limpio(d.refId, 40) || undefined,
      titulo: limpio(d.titulo, 200) || E.definicion(tipo).nombre,
      estado,
      actualizado: ahora
    });
    if (estado === "revisado" && previo.estado !== "revisado") Object.assign(meta, { revisadoPor: quien, revisadoEn: ahora });
    if (estado === "presentado") {
      meta.presentadoEn = fecha(d.presentadoEn) || meta.presentadoEn || hoy();
      meta.justificante = limpio(d.justificante, 120);
      // A qué notificación responde: si llega otra posterior, abre un plazo nuevo.
      const n = E.escritosDelExpediente(conDespacho(e), new Date()).find((x) => x.clave === clave);
      if (n && n.plazo) meta.plazoOrigen = n.plazo.origen;
    }
    e.escritos[clave] = meta;
    await guardarTextoEscrito(e.id, clave, contenido);
    if (previo.estado !== estado || !e.escritos[clave].creado) {
      anotar(e, quien, `Escrito «${meta.titulo}»: ${estado}${estado === "presentado" && meta.justificante ? " (justificante " + meta.justificante + ")" : ""}`, "escrito");
    }
    await persistir(e);
    return res.status(200).json({ expediente: conDespacho(e), meta });
  }

  if (accion === "correo") {
    if (!correoConfigurado()) return res.status(400).json({ error: "El correo no está configurado (SMTP_USER y SMTP_PASS en Vercel)." });
    const para = e.cliente && e.cliente.email;
    if (!para) return res.status(400).json({ error: "El cliente no tiene correo electrónico." });
    let m = null;
    if (d.plantilla === "documentacion") m = listaDocumentos(e, limpio(d.nota, 2000));
    else if (d.plantilla === "avance") m = avisoAvance(e);
    if (!m) return res.status(400).json({ error: "No hay nada que enviar con esa plantilla en esta fase." });
    if (m.pendientes === 0) return res.status(400).json({ error: "No hay documentos pendientes." });
    await enviarCorreo({ remitente: "Avalium", para, asunto: m.asunto, html: m.html });
    anotar(e, quien, `Correo al cliente: ${m.asunto}`, "email");
    await persistir(e);
    return res.status(200).json({ expediente: conDespacho(e), ok: true });
  }

  return res.status(400).json({ error: "Acción no reconocida: " + accion });
}
