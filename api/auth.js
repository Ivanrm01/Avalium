// Inicia la entrada al editor del blog con GitHub
import { randomBytes } from 'node:crypto';

export default function handler(req, res) {
  // «state» une la ida con la vuelta: /api/callback solo acepta la que empezó en
  // este mismo navegador.
  const state = randomBytes(24).toString('hex');
  const parametros = new URLSearchParams({
    client_id: process.env.OAUTH_CLIENT_ID || '',
    redirect_uri: `https://${req.headers.host}/api/callback`,
    // Solo repositorios públicos: es lo que necesita el blog. Si Avalium pasara a
    // ser un repositorio privado, habría que pedir «repo».
    scope: 'public_repo',
    state,
  });
  res.setHeader('Set-Cookie', `__Host-avalium_oauth=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`);
  res.redirect(`https://github.com/login/oauth/authorize?${parametros}`);
}
