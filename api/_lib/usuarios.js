/**
 * Personas que pueden entrar en el panel.
 *
 *   ADMIN_USER / ADMIN_PASSWORD   el usuario de siempre
 *   ADMIN_USUARIOS                opcional, para que cada persona tenga el suyo y
 *                                 el historial diga quién hizo cada cosa. Una por
 *                                 línea: usuario|contraseña|Nombre visible
 */

export function usuariosDelPanel() {
  const lista = [];
  if (process.env.ADMIN_USER && process.env.ADMIN_PASSWORD) {
    lista.push({ usuario: process.env.ADMIN_USER, clave: process.env.ADMIN_PASSWORD, nombre: process.env.ADMIN_NOMBRE || process.env.ADMIN_USER });
  }
  String(process.env.ADMIN_USUARIOS || "").split("\n").forEach((linea) => {
    const [usuario, clave, nombre] = linea.split("|").map((x) => x.trim());
    if (usuario && clave) lista.push({ usuario, clave, nombre: nombre || usuario });
  });
  return lista;
}
