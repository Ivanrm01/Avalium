/**
 * Envío de correos del módulo, sobre el mismo SMTP que el resto de la web
 * (api/_lib/mail.js). Sin «para», el mensaje va al buzón interno.
 */

import { enviar, remitente as firma, destinoInterno } from "../mail.js";

export function correoConfigurado() {
  return process.env.MAIL_DRY_RUN === "1" || Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

/** Versión en texto plano: mejora la entrega y evita la carpeta de spam. */
function aTextoPlano(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h1|h2|h3|div|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function enviarCorreo({ asunto, html, responderA, remitente = "Avalium", para }) {
  const mensaje = {
    from: firma(remitente),
    to: para || destinoInterno(),
    subject: String(asunto).replace(/[\r\n]+/g, " "),
    html,
    text: aTextoPlano(html)
  };
  if (para) mensaje.replyTo = destinoInterno();
  else if (responderA) mensaje.replyTo = responderA;
  return enviar(mensaje);
}
