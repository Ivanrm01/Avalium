/**
 * Recepción de contactos del test de Ley de Segunda Oportunidad.
 *
 * El test se vuelve a evaluar aquí: lo que manda el navegador son respuestas,
 * nunca el resultado. Después se guarda el expediente, se reparte entre los
 * responsables, se avisa al despacho y, si hay correo, se envía al cliente el
 * acuse con su resultado y los primeros documentos que le pediremos.
 *
 * Si el mismo teléfono repite el test mientras su expediente sigue en
 * captación, se actualiza ese expediente en lugar de abrir uno nuevo.
 *
 * Admite además:
 *  · calculo: los importes de la calculadora «¿Cuánto puede cancelar?», que se
 *    recalculan aquí y quedan en el expediente;
 *  · urgente: { tipo } para la vía urgente (embargo, demanda, subasta), que
 *    puede llegar sin test: solo nombre y teléfono.
 */

import {
  almacenDisponible, expedientePorTelefono, leerExpediente, soloDigitos, siguienteTurno
} from "./_lib/lso/almacen.js";
import { reservado } from "./_lib/almacen.js";
import { emailValido, telefonoValido, leerCuerpo } from "./_lib/mail.js";
import { envioAjeno, envioFrenado, puedeRecibir } from "./_lib/freno.js";
import { ipDe } from "./_lib/sesion.js";
import { enviarCorreo, correoConfigurado } from "./_lib/lso/correo.js";
import { M, limpio, nuevoExpediente, origenDe, persistir, responsables, tarifas, anotar } from "./_lib/lso/comun.js";
import { acuseCliente, avisoDespacho } from "./_lib/lso/correos.js";

const LIMITE_POR_HORA = 10;
const PROVINCIAS = new Set(M.PROVINCIAS);
export const URGENCIAS = {
  embargo: "Embargo de nómina, pensión o cuenta",
  demanda: "Demanda, monitorio o carta del juzgado",
  subasta: "Subasta o desahucio de la vivienda",
  otra: "Otra urgencia"
};

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Método no permitido" });
    }

    if (envioAjeno(req)) return res.status(403).json({ error: "Origen no permitido." });

    const d = leerCuerpo(req);

    // Campo trampa: si viene relleno es un robot; se responde bien para no dar pistas.
    if (d.empresa) return res.status(200).json({ ok: true, referencia: "S000000-0000" });

    if (!d.consentimiento) {
      return res.status(400).json({ error: "Falta el consentimiento para tratar los datos." });
    }
    const nombre = limpio(d.nombre, 120);
    const telefono = limpio(d.telefono, 40);
    const email = limpio(d.email, 160);
    if (!nombre || !telefono) {
      return res.status(400).json({ error: "Necesitamos tu nombre y un teléfono para llamarte." });
    }
    if (!telefonoValido(telefono)) {
      return res.status(400).json({ error: "Revisa el teléfono: nueve cifras, o con prefijo internacional." });
    }
    if (!email) {
      return res.status(400).json({ error: "Necesitamos tu correo electrónico." });
    }
    if (!emailValido(email)) {
      return res.status(400).json({ error: "El correo electrónico no es válido." });
    }
    const tipoUrgente = d.urgente ? String(d.urgente.tipo) : "";
    const urgente = Object.hasOwn(URGENCIAS, tipoUrgente)
      ? { tipo: tipoUrgente, texto: URGENCIAS[tipoUrgente], fecha: new Date().toISOString() }
      : null;
    const conTest = M.validarRespuestas(d.respuestas);
    if (!conTest && !urgente) {
      return res.status(400).json({ error: "Faltan respuestas del test. Vuelve atrás y complétalo." });
    }
    const respuestas = conTest ? M.normalizarRespuestas(d.respuestas) : null;
    const estimacion = d.calculo && typeof d.calculo === "object" ? M.estimarCancelacion(d.calculo) : null;
    const calculadora = estimacion && estimacion.total > 0 ? estimacion : null;

    const ip = ipDe(req);
    if (await envioFrenado(req, "lso", LIMITE_POR_HORA, 3600)) {
      return res.status(429).json({ error: "Demasiados envíos desde esta conexión. Inténtalo más tarde o llámanos." });
    }

    const cliente = {
      nombre,
      telefono,
      email,
      provincia: PROVINCIAS.has(d.provincia) ? d.provincia : "",
      canal: ["llamada", "whatsapp", "email"].includes(d.canal) ? d.canal : "llamada",
      franja: ["manana", "tarde", "indiferente"].includes(d.franja) ? d.franja : "indiferente",
      observaciones: limpio(d.observaciones, 2000)
    };
    const consentimiento = {
      aceptado: true, fecha: new Date().toISOString(), ip, textoVersion: "privacidad-2026-12"
    };

    /*
     * Lo que se ha enviado ahora, sin mezclar con lo que ya hubiera guardado. De
     * aquí salen el correo al cliente y la respuesta a la web: quien envía el
     * formulario solo recibe lo que acaba de escribir. Un teléfono no prueba que
     * sea la misma persona, y sin esta separación bastaría con saber el de otra
     * para recibir su informe de deudas.
     */
    const envio = nuevoExpediente({
      cliente, respuestas, origen: origenDe(d.origen), consentimiento,
      comercial: d.comercial === true, calculadora, urgente
    });

    let expediente = null;
    let repetido = false;
    let guardado = false;

    const guardar = async (previoId) => {
      if (almacenDisponible()) {
        try {
          // ¿Ya lo teníamos? Si sigue en captación, se actualiza en lugar de duplicar.
          const previo = previoId ? await leerExpediente(previoId) : null;
          if (previo && M.FASES_CAPTACION.includes(previo.fase)) {
            // El nombre y el correo guardados no se pisan: si han cambiado, se anota
            // y lo confirma quien llame.
            if (email && previo.cliente.email && email.toLowerCase() !== previo.cliente.email.toLowerCase()) {
              anotar(previo, "Web", `Ahora indica otro correo: ${email}. Confirmar por teléfono antes de cambiarlo`, "sistema");
            }
            if (nombre.toLowerCase() !== String(previo.cliente.nombre).toLowerCase()) {
              anotar(previo, "Web", `Ahora indica otro nombre: ${nombre}`, "sistema");
            }
            // Si el correo no coincide puede ser otra persona: su test y sus importes no
            // sustituyen a los guardados. Quedan anotados en el historial.
            const mismoCorreo = !previo.cliente.email ||
              (email && email.toLowerCase() === previo.cliente.email.toLowerCase());
            const actualizar = mismoCorreo || !previo.respuestas;
            previo.cliente = Object.assign({}, previo.cliente, {
              email: previo.cliente.email || cliente.email,
              provincia: cliente.provincia || previo.cliente.provincia,
              canal: cliente.canal,
              franja: cliente.franja,
              observaciones: [previo.cliente.observaciones, cliente.observaciones].filter(Boolean).join("\n—\n").slice(0, 3000)
            });
            if (respuestas && actualizar) {
              previo.respuestas = respuestas;
              previo.resultado = M.evaluar(respuestas, tarifas());
            }
            if (calculadora && actualizar) previo.calculadora = calculadora;
            if (urgente) previo.urgente = urgente;
            if (actualizar) previo.consentimiento = consentimiento;
            anotar(previo, "Web", urgente && !respuestas
              ? `Ha vuelto a escribir por la vía urgente: ${urgente.texto}`
              : `Ha vuelto a hacer el test: ${envio.resultado ? envio.resultado.titulo.toLowerCase() + " · " + envio.resultado.viaTitulo : "sin resultado"}` +
                (calculadora ? ` · declara ${M.euros(calculadora.total)}` : "") +
                (actualizar ? "" : ". No se han cambiado los datos guardados porque el correo no coincide"), "sistema");
            expediente = previo;
            repetido = true;
          } else if (previo && M.FASES_CLIENTE.includes(previo.fase)) {
            // Ya es cliente: no se abre otro expediente ni se tocan sus datos.
            anotar(previo, "Web", (urgente ? `Ha escrito por la vía urgente (${urgente.texto})` : "Ha vuelto a hacer el test desde la web") +
              (cliente.observaciones ? `. Nos dice: ${cliente.observaciones}` : ""), "sistema");
            expediente = previo;
            repetido = true;
          }
        } catch (e) {
          console.error("No se pudo comprobar si el contacto ya existía:", e.message);
        }
      }

      if (repetido) anotar(expediente, "Web", `Referencia del nuevo envío: ${envio.id}`, "sistema");

      if (!expediente) {
        try {
          if (almacenDisponible()) envio.asignado = await siguienteTurno(responsables());
        } catch (e) {
          console.error("Reparto por turnos no disponible:", e.message);
        }
        expediente = envio;
      }

      try {
        if (almacenDisponible()) {
          await persistir(expediente);
          guardado = true;
        }
      } catch (e) {
        console.error("No se pudo guardar el expediente:", e.message);
      }
    };
    try {
      // Reservado por teléfono: dos envíos seguidos no abren dos expedientes.
      if (!almacenDisponible()) await guardar(null);
      else await reservado("tel:" + soloDigitos(telefono), async () => {
        const previoId = await expedientePorTelefono(telefono);
        return previoId ? reservado(previoId, () => guardar(previoId)) : guardar(null);
      });
    } catch (e) {
      // Aunque no se pueda guardar, el contacto llega al despacho por correo.
      console.error("No se pudo guardar el envío:", e.message);
      if (!expediente) expediente = envio;
    }

    let avisado = false;
    if (correoConfigurado()) {
      try {
        const aviso = avisoDespacho(expediente, { guardado, repetido });
        await enviarCorreo({ remitente: "Segunda Oportunidad Avalium", asunto: aviso.asunto, html: aviso.html, responderA: email });
        avisado = true;
      } catch (e) {
        console.error("No se pudo avisar al despacho:", e.message);
      }
      if (email) {
        try {
          if (await puedeRecibir(email)) {
            const acuse = acuseCliente(envio);
            await enviarCorreo({ remitente: "Avalium", para: email, asunto: acuse.asunto, html: acuse.html });
          }
        } catch (e) {
          console.error("No se pudo enviar el acuse al cliente:", e.message);
        }
      }
    }

    if (!guardado) {
      console.error("Contacto de segunda oportunidad sin guardar:", envio.id);
      if (!avisado) {
        return res.status(503).json({ error: "ahora mismo no podemos recibir formularios" });
      }
    }

    const r = envio.resultado;
    return res.status(200).json({
      ok: true,
      referencia: envio.id,
      urgente: Boolean(envio.urgente),
      resultado: r ? { encaje: r.encaje, titulo: r.titulo, via: r.via, viaTitulo: r.viaTitulo } : null
    });
  } catch (error) {
    console.error("Segunda oportunidad:", error);
    return res.status(500).json({ error: "error inesperado en el servidor" });
  }
}
