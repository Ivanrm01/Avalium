/**
 * Pruebas de las API de segunda oportunidad con un Redis simulado y los correos
 * desviados (MAIL_DRY_RUN). Todos los datos son ficticios.
 */
import { before, after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrancarRedis } from "./_redis-simulado.mjs";

process.env.MAIL_DRY_RUN = "1";
process.env.ADMIN_USER = "direccion";
process.env.ADMIN_PASSWORD = "clave-de-prueba";
process.env.ADMIN_USUARIOS = "letrada|otra-clave|Letrada Ficticia";
process.env.ADMIN_SECRET = "secreto-de-prueba-largo";
process.env.CRON_SECRET = "cron-de-prueba";

const redis = await arrancarRedis();
const { default: web } = await import("../api/segunda-oportunidad.js");
const { default: panel } = await import("../api/expedientes-lso.js");
const { default: avisos } = await import("../api/lso-avisos.js");
const { default: login } = await import("../api/admin-login.js");
const { alDia } = await import("../api/_lib/lso/comun.js");

const correos = () => (globalThis.__correosEnviados = globalThis.__correosEnviados || []);
async function llamar(fn, body, headers = {}, method = "POST") {
  const r = { codigo: 200, cuerpo: null, setHeader() {}, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; } };
  await fn({ method, body, headers }, r);
  return r;
}
let ip = 0;
const enviar = (d) => llamar(web, Object.assign({ nombre: "Persona Ficticia", telefono: "600000001", email: "persona@example.com", consentimiento: true }, d), { "x-forwarded-for": "10.0.0." + ++ip });
async function entrar(user, password, desde = "10.1.0.1") {
  return login(new Request("https://x/api/admin-login", { method: "POST", headers: { "x-forwarded-for": desde }, body: JSON.stringify({ user, password }) }));
}
const cookieDe = (r) => r.headers.get("set-cookie").split(";")[0];

const test = {
  perfil: "administrador", deuda: "60_150", acreedores: "4_6", tipos: ["hacienda", "avales"], capacidad: "impago_parcial",
  ingresos: "1500_2500", bienes: ["ninguno"], embargos: "si", condena: "no", sancion: "grave", derivacion: "si", exoneracionPrevia: "no"
};

let cookie;
before(async () => { cookie = cookieDe(await entrar("letrada", "otra-clave")); });
beforeEach(() => { correos().length = 0; });
after(() => redis.parar());

describe("acceso al panel", () => {
  it("sin sesión, o con una cookie manipulada, no se ve nada", async () => {
    assert.equal((await llamar(panel, { accion: "listar" })).codigo, 401);
    // Ni un token inventado, ni la cookie firmada de antes: saltaría los dos pasos
    for (const falsa of ["__Host-avalium_admin=" + "a".repeat(64), "__Host-avalium_admin=x.y", "avalium_admin=x.y"]) {
      assert.equal((await llamar(panel, { accion: "listar" }, { cookie: falsa })).codigo, 401);
    }
  });
  it("una petición lanzada desde otra web se rechaza", async () => {
    assert.equal((await llamar(panel, { accion: "listar" }, { cookie, "sec-fetch-site": "cross-site" })).codigo, 403);
  });
  it("la cookie vale para /api y el historial dice quién ha sido", async () => {
    const r = await entrar("letrada", "otra-clave", "10.1.0.2");
    assert.match(r.headers.get("set-cookie"), /Path=\/;/);
    const lista = await llamar(panel, { accion: "listar" }, { cookie });
    assert.equal(lista.codigo, 200);
    assert.equal(lista.cuerpo.quien, "Letrada Ficticia");
  });
  it("frena los intentos repetidos", async () => {
    let ultimo;
    for (let i = 0; i < 9; i++) ultimo = await entrar("direccion", "mal", "10.9.9.9");
    assert.equal(ultimo.status, 429);
    assert.equal((await entrar("direccion", "clave-de-prueba", "10.9.9.8")).status, 200);
  });
});

describe("contactos de la web", () => {
  it("guarda el test, avisa al equipo y envía el informe al cliente", async () => {
    const r = await enviar({ telefono: "600000010", email: "uno@example.com", respuestas: test, calculo: { hacienda: "20.000", privadas: "50.000" } });
    assert.equal(r.codigo, 200);
    assert.equal(correos().length, 2);
    const informe = correos().find((c) => c.to === "uno@example.com");
    assert.match(informe.html, /Tu referencia es/);
    assert.match(informe.html, /Recurrir la derivación/);
    assert.doesNotMatch(correos().map((c) => c.html + c.subject + c.from).join(" "), /jurmia|JURMIA|undefined|NaN/);
    const e = (await llamar(panel, { accion: "abrir", id: r.cuerpo.referencia }, { cookie })).cuerpo.expediente;
    assert.equal(e.calculadora.cancelable, 60000);
  });

  it("saber el teléfono de otra persona no da acceso a sus datos", async () => {
    const primero = await enviar({ telefono: "600000020", nombre: "Víctima Ficticia", email: "victima@example.com", respuestas: test, calculo: { privadas: "77.777" } });
    correos().length = 0;
    const intruso = await enviar({ telefono: "600000020", nombre: "Otra", email: "intruso@example.com", urgente: { tipo: "embargo" } });
    assert.equal(intruso.codigo, 200);
    assert.equal(intruso.cuerpo.resultado, null);
    assert.notEqual(intruso.cuerpo.referencia, primero.cuerpo.referencia);
    const recibido = correos().find((c) => c.to === "intruso@example.com");
    assert.doesNotMatch(recibido.html, /77\.777|Víctima/);
    const e = (await llamar(panel, { accion: "abrir", id: primero.cuerpo.referencia }, { cookie })).cuerpo.expediente;
    assert.equal(e.cliente.email, "victima@example.com");
    assert.equal(e.cliente.nombre, "Víctima Ficticia");
    assert.ok(e.historial.some((h) => h.que.includes("intruso@example.com")));
  });

  it("otra persona con el mismo teléfono tampoco puede cambiar el test guardado; la misma, sí", async () => {
    const tel = "600000025";
    const id = (await enviar({ telefono: tel, email: "titular@example.com", respuestas: test, calculo: { privadas: "50.000" } })).cuerpo.referencia;
    const ficha = async () => (await llamar(panel, { accion: "abrir", id }, { cookie })).cuerpo.expediente;
    const otras = { ...test, deuda: "lt5", condena: "si" };
    await enviar({ telefono: tel, email: "otra@example.com", respuestas: otras, calculo: { privadas: "1.000" } });
    let e = await ficha();
    assert.deepEqual([e.respuestas.condena, e.calculadora.total], ["no", 50000]);
    assert.ok(e.historial.some((h) => h.que.includes("el correo no coincide")));
    await enviar({ telefono: tel, email: "titular@example.com", respuestas: { ...test, embargos: "no" }, calculo: { privadas: "60.000" } });
    e = await ficha();
    assert.deepEqual([e.respuestas.embargos, e.calculadora.total], ["no", 60000]);
  });

  it("exige consentimiento, teléfono válido y respuestas; ignora a los robots", async () => {
    assert.equal((await enviar({ respuestas: test, consentimiento: false })).codigo, 400);
    assert.equal((await enviar({ respuestas: test, telefono: "123" })).codigo, 400);
    assert.equal((await enviar({})).codigo, 400);
    assert.equal((await enviar({ respuestas: test, email: "" })).codigo, 400);
    assert.equal((await enviar({ respuestas: test, email: "no-es-un-correo" })).codigo, 400);
    assert.equal((await enviar({ urgente: { tipo: "embargo" }, email: "" })).codigo, 400);
    // Nombres que existen en cualquier objeto de JavaScript: no son un motivo de urgencia
    for (const tipo of ["constructor", "toString", "__proto__", "inventado", null]) {
      assert.equal((await enviar({ urgente: { tipo } })).codigo, 400, String(tipo));
    }
    const robot = await enviar({ respuestas: test, empresa: "spam", telefono: "600000030" });
    assert.equal(robot.codigo, 200);
    assert.equal(correos().length, 0);
  });
});

describe("expediente completo", () => {
  it("de contacto a escrito presentado, con su plazo y su Word", async () => {
    const id = (await enviar({ telefono: "600000040", email: "dos@example.com", provincia: "Castellón", respuestas: test })).cuerpo.referencia;
    const p = (d) => llamar(panel, Object.assign({ id }, d), { cookie });
    assert.equal((await p({ accion: "registrar", tipo: "llamada", resultado: "no_contesta" })).cuerpo.expediente.intentos, 1);
    let r = await p({ accion: "actualizar", cambios: { fase: "concurso", acreedores: [{ nombre: "AEAT", tipo: "aeat", principal: 15000, accesorios: 3000 }],
      judicial: { via: "sin_masa", sede: "Castellón de la Plana", hitos: { autoDeclaracion: "2026-09-20", sinMasa: true, edictoBOE: "2026-10-16" } } } });
    assert.equal(r.codigo, 200);
    const E = globalThis.EscritosLSO;
    const { contenido, titulo } = E.generarEscrito("exoneracion_sin_masa", r.cuerpo.expediente, new Date("2026-11-10T10:00:00Z"));
    assert.match(contenido, /1557\/2026/);
    assert.match(contenido, /1550\/2026, 1551\/2026 y 1552\/2026/); // el test decía «sanción grave»
    // Con huecos no deja marcarlo como revisado
    assert.equal((await p({ accion: "guardarEscrito", clave: "exoneracion_sin_masa", tipo: "exoneracion_sin_masa", titulo, contenido, estado: "revisado" })).codigo, 400);
    const w = await p({ accion: "word", titulo, contenido, referencia: id });
    assert.equal(Buffer.from(w.cuerpo.base64, "base64").subarray(0, 2).toString(), "PK");
    r = await p({ accion: "guardarEscrito", clave: "exoneracion_sin_masa", tipo: "exoneracion_sin_masa", titulo, contenido: "Texto completo", estado: "presentado", presentadoEn: "2026-11-10" });
    assert.equal(r.codigo, 200);
    const x = (await llamar(panel, { accion: "listar" }, { cookie })).cuerpo.expedientes.find((y) => y.id === id);
    assert.equal(x.plazos.length, 0);
    assert.equal((await p({ accion: "borrar" })).cuerpo.borrados, 1);
    assert.equal((await p({ accion: "abrir" })).codigo, 404);
  });
});

describe("solicitud de exoneración antes de tiempo", () => {
  it("avisa en el propio texto si el plazo de los acreedores sigue abierto", () => {
    const e = { id: "S1", fase: "concurso", cliente: { nombre: "Persona Ficticia" }, judicial: { via: "sin_masa", hitos: { autoDeclaracion: "2026-11-20", sinMasa: true, edictoBOE: "2026-12-02" } } };
    const texto = (dia) => globalThis.EscritosLSO.generarEscrito("exoneracion_sin_masa", e, new Date(dia + "T10:00:00Z")).contenido;
    assert.match(texto("2026-12-24"), /aún no ha vencido/);
    assert.doesNotMatch(texto("2027-01-08"), /aún no ha vencido/);
  });
});

describe("avisos diarios", () => {
  it("no se ejecutan sin la clave y sí con ella", async () => {
    assert.equal((await llamar(avisos, null, {}, "GET")).codigo, 401);
    const r = await llamar(avisos, null, { authorization: "Bearer cron-de-prueba" }, "GET");
    assert.equal(r.codigo, 200);
    assert.ok(r.cuerpo.total > 0);
  });
  it("una cuota vence, y un contacto antiguo caduca, aunque nadie toque la ficha", () => {
    const x = { fase: "contactado", creado: "2025-01-10T10:00:00Z", ultimoMovimiento: "2025-02-01T10:00:00Z", proximaCuota: "2026-03-01" };
    assert.deepEqual([alDia(x, "2025-12-01").cuotaVencida, alDia(x, "2025-12-01").conservacionVencida], [false, false]);
    assert.deepEqual([alDia(x, "2026-03-02").cuotaVencida, alDia(x, "2026-03-02").conservacionVencida], [true, true]);
    assert.equal(alDia({ ...x, fase: "concurso" }, "2030-01-01").conservacionVencida, false);
  });
});

describe("novedades de octubre de 2026 y otras soluciones", () => {
  const M = globalThis.MotorLSO;
  it("una sanción grave no bloquea; una muy grave, sí", () => {
    assert.ok(!M.evaluar({ ...test, sancion: "grave" }).puntos.some((p) => p.tipo === "bloqueo"));
    assert.ok(M.evaluar({ ...test, sancion: "si" }).puntos.some((p) => p.tipo === "bloqueo"));
  });
  it("con una derivación no promete que el caso encaja, pero sigue siendo prioritario", () => {
    const r = M.evaluar(test);
    assert.deepEqual([r.encaje, r.prioridad], ["medio", "caliente"]);
  });
  it("propone aplazar con garantía a quien debe a Hacienda, puede pagar y tiene inmueble", () => {
    const ids = (r) => M.alternativas(r).map((a) => a.id);
    assert.ok(ids({ ...test, bienes: ["vivienda_libre"] }).includes("aplazamiento"));
    assert.ok(!ids({ ...test, bienes: ["vivienda_libre"], capacidad: "no_puedo_pagar" }).includes("aplazamiento"));
    assert.deepEqual(ids({ ...test, perfil: "asalariado", derivacion: "no" }), []);
  });
});
