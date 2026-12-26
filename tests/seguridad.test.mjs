/**
 * Pruebas del acceso al panel (dos pasos, sesiones, registro de accesos) y del
 * registro de consentimientos, con un Redis simulado y datos ficticios.
 */
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrancarRedis } from "./_redis-simulado.mjs";

process.env.MAIL_DRY_RUN = "1";
process.env.ADMIN_USER = "direccion";
process.env.ADMIN_PASSWORD = "clave-de-prueba";
process.env.ADMIN_USUARIOS = "letrada|otra-clave|Letrada Ficticia";
process.env.ADMIN_SECRET = "secreto-de-prueba-largo";

const servidor = await arrancarRedis();
const { redis } = servidor;
const { default: login } = await import("../api/admin-login.js");
const { default: logout } = await import("../api/admin-logout.js");
const { default: seguridad } = await import("../api/seguridad.js");
const { default: consentimiento } = await import("../api/consentimiento.js");
const { default: middleware } = await import("../middleware.js");
const { codigoTOTP, comprobarTOTP } = await import("../api/_lib/seguridad.js");
const { default: qr } = await import("../api/_lib/qrcode.cjs");

const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0";
async function llamar(fn, { method = "POST", body, query = {}, cookie = "", headers = {} } = {}) {
  const r = { codigo: 200, cuerpo: null, cab: {}, setHeader(k, v) { this.cab[k] = v; }, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; }, send(b) { this.cuerpo = b; return this; } };
  await fn({ method, body, query, headers: { cookie, "user-agent": UA, "x-real-ip": "10.0.0.1", ...headers } }, r);
  return r;
}
const pedir = (body, ip = "10.0.0.1", extra = {}) =>
  login(new Request("https://x/api/admin-login", { method: "POST", headers: { "x-real-ip": ip, "user-agent": UA, ...extra }, body: JSON.stringify(body) }));
const cookieDe = (r) => r.headers.getSetCookie()[0].split(";")[0];
const entrar = async (user = "direccion", password = "clave-de-prueba", ip) => cookieDe(await pedir({ user, password }, ip));
const accion = (cookie, body, headers) => llamar(seguridad, { cookie, body, headers });
const estado = async (cookie) => (await llamar(seguridad, { method: "GET", cookie }));
const ahora = (d = 0) => Math.floor(Date.now() / 30000) + d;

/** Activa los dos pasos y devuelve el secreto, los códigos y la sesión. */
async function activar(user = "direccion", password = "clave-de-prueba") {
  const cookie = await entrar(user, password);
  const ini = await accion(cookie, { accion: "2fa-iniciar", pass: password });
  const secreto = ini.cuerpo.secreto.replace(/ /g, "");
  const fin = await accion(cookie, { accion: "2fa-confirmar", codigo: await codigoTOTP(secreto, ahora(-1)) });
  return { cookie, secreto, ini, fin, codigos: fin.cuerpo.codigos };
}

beforeEach(() => redis.datos.clear());
after(() => servidor.parar());

it("todas las claves llevan el prefijo de Avalium: la base de datos puede ser compartida", async () => {
  redis.ejecutar(["SET", "seg:cuenta:direccion", "de otra web"]);
  const { cookie } = await activar();
  await accion(cookie, { accion: "cerrar-todas" });
  await llamar(consentimiento, { body: { id: "11111111-2222-4333-8444-555555555555", texto: "x" } });
  assert.deepEqual(redis.claves().filter((k) => !k.startsWith("avalium:")), ["seg:cuenta:direccion"]);
});

describe("códigos de la app", () => {
  it("coinciden con los del estándar (RFC 6238)", async () => {
    const secreto = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    for (const [t, c] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]]) {
      assert.equal(await codigoTOTP(secreto, Math.floor(t / 30)), c);
    }
    assert.equal(await comprobarTOTP(secreto, "287 082", 59000), 1);
    assert.equal(await comprobarTOTP(secreto, "287082", 59000 + 90000), -1);
  });
});

describe("sesión", () => {
  it("la cookie es segura y en la base de datos no está el token", async () => {
    const r = await pedir({ user: "direccion", password: "clave-de-prueba" });
    const c = r.headers.getSetCookie()[0];
    assert.match(c, /^__Host-avalium_admin=[a-f0-9]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/$/);
    const token = cookieDe(r).split("=")[1];
    assert.ok(!JSON.stringify([...redis.datos].map(([k, e]) => [k, String(e.valor)])).includes(token));
  });
  it("caduca a los 30 minutos sin uso, y el uso la renueva", async () => {
    const cookie = await entrar();
    const clave = redis.claves().find((k) => k.startsWith("avalium:seg:sesion:"));
    redis.envejecer(clave, 1700);
    assert.equal((await llamar(seguridad, { method: "GET", query: { latido: "1" }, cookie })).codigo, 200);
    redis.envejecer(clave, 1700);
    assert.equal((await estado(cookie)).codigo, 200);
    redis.envejecer(clave, 1801);
    assert.equal((await estado(cookie)).codigo, 401);
  });
  it("no pasa de 12 horas aunque se use", async () => {
    const cookie = await entrar();
    const e = redis.datos.get(redis.claves().find((k) => k.startsWith("avalium:seg:sesion:")));
    e.valor = JSON.stringify({ ...JSON.parse(e.valor), creada: Date.now() - 12 * 3600e3 - 1 });
    assert.equal((await estado(cookie)).codigo, 401);
  });
  it("no sirve en otro navegador ni tras cambiar la contraseña", async () => {
    const cookie = await entrar();
    assert.equal((await llamar(seguridad, { method: "GET", cookie, headers: { "user-agent": "otro" } })).codigo, 401);
    const otra = await entrar();
    process.env.ADMIN_PASSWORD = "nueva";
    try { assert.equal((await estado(otra)).codigo, 401); } finally { process.env.ADMIN_PASSWORD = "clave-de-prueba"; }
  });
  it("salir y «cerrar en todos los dispositivos» la anulan en el servidor", async () => {
    const [a, b, c] = [await entrar(), await entrar(), await entrar("letrada", "otra-clave")];
    await logout(new Request("https://x/api/admin-logout", { headers: { cookie: a, "user-agent": UA } }));
    assert.equal((await estado(a)).codigo, 401);
    assert.equal((await estado(b)).cuerpo.sesiones, 1);
    assert.equal((await accion(b, { accion: "cerrar-todas" })).codigo, 200);
    assert.equal((await estado(b)).codigo, 401);
    assert.equal((await estado(c)).codigo, 200, "la sesión de otra persona sigue abierta");
  });
  it("el panel solo se abre con sesión válida; si la base de datos falla, no se abre", async () => {
    const ir = (cookie) => middleware(new Request("https://x/admin/seguridad", { headers: { cookie, "user-agent": UA } }));
    const cookie = await entrar();
    assert.equal((await ir(cookie)).status, 200);
    const fuera = await ir("");
    assert.equal(fuera.status, 302);
    assert.match(fuera.headers.get("location"), /\/admin\/login\?volver=/);
    const token = process.env.KV_REST_API_TOKEN;
    process.env.KV_REST_API_TOKEN = "malo";
    try {
      assert.equal((await ir(cookie)).status, 302);
      assert.equal((await pedir({ user: "direccion", password: "clave-de-prueba" })).status, 503);
      assert.equal((await estado(cookie)).codigo, 503);
    } finally { process.env.KV_REST_API_TOKEN = token; }
  });
  it("sin base de datos se entra con cookie firmada, que deja de valer al conectarla", async () => {
    const url = process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_URL;
    let cookie;
    try {
      cookie = await entrar();
      assert.equal((await llamar(seguridad, { method: "GET", query: { latido: "1" }, cookie })).codigo, 200);
      const [carga, firma] = decodeURIComponent(cookie.split("=")[1]).split(".");
      const mala = "__Host-avalium_admin=" + encodeURIComponent(carga + "." + firma.replace(/^./, (x) => (x === "0" ? "1" : "0")));
      assert.equal((await llamar(seguridad, { method: "GET", query: { latido: "1" }, cookie: mala })).codigo, 401);
    } finally { process.env.KV_REST_API_URL = url; }
    assert.equal((await estado(cookie)).codigo, 401);
  });
});

describe("dos pasos", () => {
  it("se activan con la contraseña y un código, y el QR lleva la clave", async () => {
    const vieja = await entrar();
    const { cookie, secreto, ini, codigos } = await activar();
    assert.match(ini.cuerpo.qr, /^<svg/);
    assert.match(ini.cuerpo.uri, new RegExp("^otpauth://totp/Avalium%3Adireccion\\?secret=" + secreto + "&issuer=Avalium"));
    assert.equal(ini.cuerpo.qr, await qr.qrcode.toString(ini.cuerpo.uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" }));
    assert.equal(new Set(codigos).size, 8);
    codigos.forEach((c) => assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/));
    assert.equal((await estado(vieja)).codigo, 401, "las sesiones anteriores se cierran");
    assert.equal((await estado(cookie)).cuerpo.dosPasos.activo, true);
    assert.equal((await accion(cookie, { accion: "2fa-iniciar", pass: "clave-de-prueba" })).codigo, 400, "no se puede sustituir sin desactivar antes");
  });
  it("sin contraseña correcta no se genera el QR", async () => {
    const cookie = await entrar();
    assert.equal((await accion(cookie, { accion: "2fa-iniciar", pass: "mal" })).codigo, 400);
    assert.equal((await accion(cookie, { accion: "2fa-confirmar", codigo: "123456" })).codigo, 400);
  });
  it("la contraseña sola ya no abre sesión; el código sí, y una sola vez", async () => {
    const { secreto } = await activar();
    const uno = await pedir({ user: "direccion", password: "clave-de-prueba" });
    const { reto, dosPasos } = await uno.json();
    assert.equal(dosPasos, true);
    assert.equal(uno.headers.getSetCookie().length, 0);
    const codigo = await codigoTOTP(secreto, ahora());
    const dos = await pedir({ reto, codigo });
    assert.equal(dos.status, 200);
    assert.equal((await estado(cookieDe(dos))).codigo, 200);
    assert.equal((await pedir({ reto, codigo })).status, 401, "el reto se gasta");
    const otro = await (await pedir({ user: "direccion", password: "clave-de-prueba" })).json();
    assert.equal((await pedir({ reto: otro.reto, codigo })).status, 401, "el código no se repite");
  });
  it("dos entradas simultáneas con el mismo código: solo pasa una", async () => {
    const { secreto } = await activar();
    const retos = [];
    for (let i = 0; i < 2; i++) retos.push((await (await pedir({ user: "direccion", password: "clave-de-prueba" })).json()).reto);
    const codigo = await codigoTOTP(secreto, ahora());
    const r = await Promise.all(retos.map((reto) => pedir({ reto, codigo })));
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 401]);
  });
  it("cinco códigos incorrectos obligan a empezar de nuevo", async () => {
    const { secreto } = await activar();
    const { reto } = await (await pedir({ user: "direccion", password: "clave-de-prueba" })).json();
    let d;
    for (let i = 0; i < 5; i++) d = await (await pedir({ reto, codigo: "abc" }, "10.2.0." + i)).json();
    assert.equal(d.reiniciar, true);
    assert.equal((await pedir({ reto, codigo: await codigoTOTP(secreto, ahora()) }, "10.2.0.9")).status, 401);
  });
  it("un código de recuperación entra una sola vez", async () => {
    const { codigos } = await activar();
    const probar = async () => {
      const { reto } = await (await pedir({ user: "direccion", password: "clave-de-prueba" })).json();
      return pedir({ reto, codigo: codigos[0].toUpperCase().replace("-", " ") });
    };
    const si = await probar();
    assert.equal(si.status, 200);
    assert.equal((await si.json()).codigosRestantes, 7);
    assert.equal((await probar()).status, 401);
  });
  it("se desactivan con contraseña y código; otra persona puede quitarlos", async () => {
    const { cookie, secreto } = await activar();
    assert.equal((await accion(cookie, { accion: "2fa-desactivar", pass: "mal", codigo: await codigoTOTP(secreto, ahora()) })).codigo, 400);
    assert.equal((await accion(cookie, { accion: "2fa-quitar", usuario: "direccion" })).codigo, 400);
    assert.equal((await accion(cookie, { accion: "2fa-desactivar", pass: "clave-de-prueba", codigo: await codigoTOTP(secreto, ahora()) })).codigo, 200);
    await activar("letrada", "otra-clave");
    assert.equal((await accion(cookie, { accion: "2fa-quitar", usuario: "letrada", pass: "clave-de-prueba" })).codigo, 200);
    assert.equal((await (await pedir({ user: "letrada", password: "otra-clave" })).json()).ok, true);
  });
  it("quitárselos a otra persona exige la contraseña y el código de quien lo hace", async () => {
    await activar("letrada", "otra-clave");
    const letradaTiene = async (cookie) => (await estado(cookie)).cuerpo.equipo.find((u) => u.usuario === "letrada").dosPasos;
    const quitar = (cookie, d) => accion(cookie, { accion: "2fa-quitar", usuario: "letrada", ...d });
    // Sin los dos pasos propios, la contraseña
    const sin = await entrar();
    for (const d of [{}, { pass: "mal" }, { pass: "otra-clave" }]) assert.equal((await quitar(sin, d)).codigo, 400);
    // Con ellos, también el código
    const { cookie, secreto } = await activar();
    const codigo = await codigoTOTP(secreto, ahora());
    assert.equal((await quitar(cookie, { pass: "clave-de-prueba" })).codigo, 400);
    assert.equal((await quitar(cookie, { pass: "mal", codigo })).codigo, 400);
    assert.equal(await letradaTiene(cookie), true);
    assert.equal((await quitar(cookie, { pass: "clave-de-prueba", codigo })).codigo, 200);
    assert.equal(await letradaTiene(cookie), false);
  });
  it("probar contraseñas al quitárselos a otra persona se bloquea y queda anotado", async () => {
    const cookie = await entrar();
    let r;
    for (let i = 0; i < 9; i++) r = await accion(cookie, { accion: "2fa-quitar", usuario: "letrada", pass: "mal" + i });
    assert.equal(r.codigo, 429);
    assert.ok((await estado(cookie)).cuerpo.accesos.some((a) => a.tipo === "fallo" && /quitar los dos pasos a Letrada/.test(a.motivo)));
  });
  it("las peticiones de otras webs se rechazan", async () => {
    const cookie = await entrar();
    assert.equal((await accion(cookie, { accion: "cerrar-todas" }, { "sec-fetch-site": "cross-site" })).codigo, 403);
    assert.equal((await pedir({ user: "direccion", password: "clave-de-prueba" }, "10.0.0.1", { "sec-fetch-site": "cross-site" })).status, 403);
  });
});

describe("registro de accesos", () => {
  it("anota entradas, fallos, bloqueos y cambios, sin guardar contraseñas", async () => {
    await pedir({ user: "intruso<b>", password: "secreta-escrita" }, "10.3.0.1");
    for (let i = 0; i < 12; i++) await pedir({ user: "direccion", password: "mal" }, "10.3.0.2");
    const cookie = await entrar();
    await accion(cookie, { accion: "2fa-quitar", usuario: "letrada", pass: "clave-de-prueba" });
    const { accesos } = (await estado(cookie)).cuerpo;
    const cuenta = (t) => accesos.filter((a) => a.tipo === t).length;
    assert.deepEqual([cuenta("entrada"), cuenta("fallo"), cuenta("bloqueo"), cuenta("evento")], [1, 9, 1, 1]);
    assert.equal(accesos.at(-1).usuario, "intruso<b>");
    assert.ok(!JSON.stringify([...redis.datos].map(([k, e]) => [k, e.valor instanceof Map ? [...e.valor] : e.valor])).includes("secreta-escrita"));
  });
  it("el límite por cuenta frena los ataques desde muchas conexiones", async () => {
    for (let i = 0; i < 20; i++) await pedir({ user: "direccion", password: "mal" }, "10.4.0." + i);
    assert.equal((await pedir({ user: "direccion", password: "clave-de-prueba" }, "10.4.1.1")).status, 429);
  });
});

describe("registro de consentimientos", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const enviar = (d, headers) => llamar(consentimiento, { body: { id, version: "v1", analitica: true, social: false, via: "aviso-aceptar", texto: "Texto  del\naviso", pagina: "/blog", ...d }, headers });

  it("guarda la decisión sin la IP, y solo se lee con sesión", async () => {
    assert.equal((await enviar({}, { "x-real-ip": "203.0.113.7" })).codigo, 200);
    assert.ok(!JSON.stringify([...redis.datos].map(([k, e]) => [k, e.valor instanceof Map ? [...e.valor] : e.valor])).includes("203.0.113.7"));
    assert.equal((await llamar(consentimiento, { method: "GET" })).codigo, 401);
    const cookie = await entrar();
    const { registros } = (await llamar(consentimiento, { method: "GET", cookie })).cuerpo;
    assert.equal(registros.length, 1);
    const r = registros[0];
    assert.deepEqual([r.id, r.version, r.analitica, r.social, r.via, r.pagina, r.texto], [id, "v1", true, false, "aviso-aceptar", "/blog", "Texto del aviso"]);
    assert.match(r.ip, /^[a-f0-9]{32}$/);
    assert.equal((await estado(cookie)).cuerpo.consentimientos.total, 1);
  });
  it("el CSV se abre en Excel y no ejecuta fórmulas", async () => {
    await enviar({ texto: '=HYPERLINK("x")' });
    const cookie = await entrar();
    const r = await llamar(consentimiento, { method: "GET", query: { formato: "csv" }, cookie });
    assert.match(r.cab["Content-Disposition"], /consentimientos-cookies-.*\.csv/);
    assert.ok(r.cuerpo.startsWith("\uFEFFfecha;identificador;"));
    assert.ok(r.cuerpo.includes('"\'=HYPERLINK(""x"")"'));
  });
  it("rechaza datos no válidos, otras webs y envíos masivos", async () => {
    assert.equal((await enviar({ id: "x" })).codigo, 400);
    assert.equal((await llamar(consentimiento, { body: null })).codigo, 400);
    assert.equal((await enviar({}, { "sec-fetch-site": "cross-site" })).codigo, 403);
    let r;
    for (let i = 0; i < 31; i++) r = await enviar({});
    assert.equal(r.codigo, 429);
  });
  it("borra lo que tiene más de 4 años", async () => {
    await enviar({});
    const z = redis.datos.get("avalium:cookies:consentimientos").valor;
    for (const k of z.keys()) z.set(k, Date.now() - 4.1 * 365.25 * 864e5);
    await enviar({ version: "v2" });
    const cookie = await entrar();
    assert.equal((await llamar(consentimiento, { method: "GET", cookie })).cuerpo.total, 1);
  });
});
