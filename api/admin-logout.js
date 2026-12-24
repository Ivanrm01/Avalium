// Cierra la sesión del panel: borra la cookie y redirige al login.
export const config = { runtime: 'edge' };

export default function handler() {
  const headers = new Headers({ 'Location': '/admin/login' });
  // La segunda es la cookie que usaban las versiones anteriores del panel.
  ['/', '/admin'].forEach(function (ruta) {
    headers.append('Set-Cookie', 'avalium_admin=; HttpOnly; Secure; SameSite=Lax; Path=' + ruta + '; Max-Age=0');
  });
  return new Response(null, { status: 302, headers: headers });
}
