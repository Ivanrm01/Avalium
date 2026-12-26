// Recibe la vuelta de GitHub y entrega el permiso al editor del blog.
//
// El permiso solo se entrega a una ventana de esta misma web: si otra abriera
// /api/auth, no recibiría nada.

// Dentro de <script> un «</script>» en el texto cerraría la etiqueta
const paraScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

const error = (res, codigo, texto) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(codigo).send(texto);
};

export default async function handler(req, res) {
  const { code, state } = req.query;
  const guardado = (String(req.headers.cookie || '').match(/(?:^|;\s*)__Host-avalium_oauth=([0-9a-f]{48})(?:;|$)/) || [])[1];
  res.setHeader('Set-Cookie', '__Host-avalium_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');

  if (!code) return error(res, 400, 'Falta el código de autorización.');
  if (!guardado || state !== guardado) {
    return error(res, 400, 'La entrada con GitHub ha caducado. Cierra esta ventana y vuelve a pulsar el botón.');
  }

  try {
    // Intercambiar el código por un access_token
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: process.env.OAUTH_CLIENT_ID,
        client_secret: process.env.OAUTH_CLIENT_SECRET,
        code: code,
      }),
    });

    const tokenData = await tokenResponse.json();

    if (tokenData.error || !tokenData.access_token) {
      return error(res, 400, 'GitHub no ha dado el permiso: ' + (tokenData.error_description || tokenData.error));
    }

    // Devolver una página HTML que comunica el token a Decap CMS
    const responseBody = `
      <!DOCTYPE html>
      <html>
        <head><title>Autenticación completada</title></head>
        <body>
          <p>Autenticación correcta. Cierra esta ventana si no se cierra automáticamente.</p>
          <script>
            (function() {
              // Las direcciones de Avalium, con y sin «www»
              var webs = [window.location.origin, "https://www.avalium.es", "https://avalium.es"];
              var mensaje = ${paraScript('authorization:github:success:' + JSON.stringify({ token: tokenData.access_token, provider: 'github' }))};
              if (!window.opener) return;
              function receiveMessage(e) {
                if (webs.indexOf(e.origin) < 0 || e.source !== window.opener) return;
                window.removeEventListener("message", receiveMessage, false);
                window.opener.postMessage(mensaje, e.origin);
              }
              window.addEventListener("message", receiveMessage, false);
              window.opener.postMessage("authorizing:github", "*"); // no lleva nada secreto
            })();
          </script>
        </body>
      </html>
    `;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(responseBody);
  } catch (e) {
    console.error('Entrada con GitHub:', e.message);
    return error(res, 500, 'No se ha podido completar la entrada con GitHub. Inténtalo de nuevo.');
  }
}
