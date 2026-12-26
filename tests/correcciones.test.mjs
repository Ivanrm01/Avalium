/**
 * Pruebas de los fallos corregidos el 26-12-2026. Todos los datos son ficticios.
 */
import { before, after, describe, it } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { arrancarRedis } from "./_redis-simulado.mjs";

process.env.MAIL_DRY_RUN = "1";
process.env.ADMIN_USER = "direccion";
process.env.ADMIN_PASSWORD = "clave-de-prueba";
process.env.ADMIN_SECRET = "secreto-de-prueba-largo";
delete process.env.ADMIN_USUARIOS;

const redis = await arrancarRedis();
const directo = (...p) => fetch(process.env.KV_REST_API_URL, { method: "POST", headers: { Authorization: "Bearer " + process.env.KV_REST_API_TOKEN }, body: JSON.stringify(p) }).then((r) => r.json()).then((x) => x.result);

// Lo que había guardado antes de tener prefijo, con un expediente de otra web al lado.
const viejo = { id: "S261226-0A1B2", creado: "2026-12-26T11:00:00.000Z", fase: "nuevo", cliente: { nombre: "Antes Del Prefijo", telefono: "600111222", email: "a@example.com" } };
await directo("SET", "lso:exp:" + viejo.id, JSON.stringify(viejo));
await directo("HSET", "lso:resumen", viejo.id, JSON.stringify({ id: viejo.id, creado: viejo.creado, fase: "nuevo", nombre: "Antes Del Prefijo", telefono: "600111222" }));
await directo("HSET", "lso:resumen", "S261226-K7XZ", JSON.stringify({ id: "S261226-K7XZ", creado: viejo.creado, fase: "nuevo", nombre: "De otra web", telefono: "600999888" }));
await directo("HSET", "seg:cuenta:direccion", "secreto", "JBSWY3DPEHPK3PXP", "desde", "2026-12-26");
await directo("SADD", "seg:recuperacion:direccion", "x", "y");
await directo("ZADD", "cookies:consentimientos", "5", "{\"id\":\"c\"}");

const { default: web } = await import("../api/segunda-oportunidad.js");
const { default: panel } = await import("../api/expedientes-lso.js");
const { default: login } = await import("../api/admin-login.js");
const { default: calculadora } = await import("../api/calculadora.js");
const { default: auth } = await import("../api/auth.js");
const { default: callback } = await import("../api/callback.js");
const { quitarDosPasos } = await import("../api/_lib/seguridad.js");
const M = globalThis.MotorLSO, E = globalThis.EscritosLSO;

async function llamar(fn, body, headers = {}, extra = {}) {
  const r = { codigo: 200, cuerpo: null, cab: {}, setHeader(k, v) { this.cab[k] = v; }, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; }, send(b) { this.cuerpo = b; return this; }, redirect(u) { this.destino = u; } };
  await fn({ method: "POST", body, headers, ...extra }, r);
  return r;
}
const entrar = () => login(new Request("https://x/api/admin-login", { method: "POST", body: JSON.stringify({ user: "direccion", password: "clave-de-prueba" }) }));
let cookie;
const p = (d) => llamar(panel, d, { cookie });
after(() => redis.parar());

describe("traslado a las claves propias", () => {
  it("conserva los dos pasos: la contraseña sola no basta", async () => {
    assert.equal((await (await entrar()).json()).dosPasos, true);
    assert.equal(await directo("ZCARD", "avalium:cookies:consentimientos"), 1);
    assert.equal(await directo("SCARD", "avalium:seg:recuperacion:direccion"), 2);
  });
  it("trae los contactos de Avalium, no los de la otra web, y no borra nada", async () => {
    await quitarDosPasos("direccion");
    cookie = (await entrar()).headers.get("set-cookie").split(";")[0];
    const { expedientes } = (await p({ accion: "listar" })).cuerpo;
    assert.deepEqual(expedientes.map((x) => x.id), [viejo.id]);
    assert.equal((await p({ accion: "abrir", id: viejo.id })).cuerpo.expediente.cliente.nombre, "Antes Del Prefijo");
    assert.equal(await directo("HLEN", "lso:resumen"), 2);
  });
});

describe("ediciones a la vez", () => {
  let id;
  before(async () => { id = (await p({ accion: "crear", cliente: { nombre: "Ficha Compartida", telefono: "600222333" } })).cuerpo.expediente.id; });
  const cambiar = (cambios, base) => p({ accion: "actualizar", id, cambios, base });
  it("no se pisan: avisa si otra persona ha cambiado lo mismo y deja guardar lo distinto", async () => {
    assert.equal((await cambiar({ notas: "de A" }, {})).codigo, 200);
    const r = await cambiar({ notas: "de B" }, {});
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo.error, /las notas/);
    assert.equal((await cambiar({ cita: "2027-01-20T10:00" }, {})).codigo, 200);
    assert.equal((await p({ accion: "abrir", id })).cuerpo.expediente.notas, "de A");
  });
  it("diez registros simultáneos quedan los diez", async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => p({ accion: "registrar", id, tipo: "nota", texto: "nota-" + i })));
    const h = JSON.stringify((await p({ accion: "abrir", id })).cuerpo.expediente.historial);
    for (let i = 0; i < 10; i++) assert.ok(h.includes("nota-" + i), "falta " + i);
  });
  it("un escrito abierto por dos personas tampoco se pisa", async () => {
    await cambiar({ fase: "contratado" });
    const g = (contenido, base) => p({ accion: "guardarEscrito", id, clave: "memoria", tipo: "memoria", contenido, base });
    assert.equal((await g("uno", "")).codigo, 200);
    assert.equal((await g("dos", "")).codigo, 409);
    assert.equal((await p({ accion: "escrito", id, clave: "memoria" })).cuerpo.contenido, "uno");
  });
});

describe("borrado mientras otra persona guarda", () => {
  const crear = async (telefono) => (await p({ accion: "crear", cliente: { nombre: "Para Borrar", telefono } })).cuerpo.expediente.id;
  it("lo borrado no vuelve a aparecer", async () => {
    const id = await crear("600333444");
    const real = globalThis.fetch;
    let borrado = null;
    // El borrado llega cuando el guardado ya ha leído el expediente y aún no lo ha escrito
    globalThis.fetch = async (u, o) => {
      const r = await real(u, o);
      if (!borrado && JSON.parse(o.body).join(" ") === "GET avalium:lso:exp:" + id) {
        borrado = p({ accion: "borrar", id });
        await Promise.race([borrado, new Promise((ok) => setTimeout(ok, 300))]);
      }
      return r;
    };
    try {
      assert.equal((await p({ accion: "actualizar", id, cambios: { notas: "a la vez" } })).codigo, 200);
      assert.equal((await borrado).codigo, 200);
    } finally { globalThis.fetch = real; }
    assert.equal((await p({ accion: "abrir", id })).codigo, 404);
    assert.ok(!(await p({ accion: "listar" })).cuerpo.expedientes.some((x) => x.id === id));
  });
  it("si uno está ocupado lo dice, y borra los demás", async () => {
    const [a, b] = [await crear("600333555"), await crear("600333666")];
    await directo("SET", "avalium:cerrojo:" + a, "otra persona", "EX", "60");
    const r = await p({ accion: "borrar", ids: [a, b] });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo.error, new RegExp(a));
    assert.equal((await p({ accion: "abrir", id: a })).codigo, 200);
    assert.equal((await p({ accion: "abrir", id: b })).codigo, 404);
  });
});

describe("contactos duplicados o perdidos", () => {
  const envio = (telefono) => llamar(web, { nombre: "Persona", telefono, email: "x@example.com", consentimiento: true, urgente: { tipo: "embargo" } });
  const con = async (tel) => (await p({ accion: "listar" })).cuerpo.expedientes.filter((x) => x.telefono.replace(/\D/g, "").endsWith(tel)).length;
  it("alta manual y después formulario: un solo expediente", async () => {
    await p({ accion: "crear", cliente: { nombre: "Persona", telefono: "+34 600 333 444" } });
    assert.equal((await envio("600333444")).codigo, 200);
    assert.equal(await con("600333444"), 1);
  });
  it("dos envíos a la vez: un solo expediente", async () => {
    await Promise.all([envio("600444555"), envio("600444555")]);
    assert.equal(await con("600444555"), 1);
  });
  it("al dar de alta un teléfono que ya está, avisa; se puede crear aparte", async () => {
    const c = { accion: "crear", cliente: { nombre: "Pareja", telefono: "600333444" } };
    const r = await p(c);
    assert.equal(r.codigo, 409);
    assert.ok(r.cuerpo.existente);
    assert.equal((await p({ ...c, duplicar: true })).codigo, 200);
  });
  it("calculadora: si falla el correo al cliente, el aviso al despacho sale igual", async () => {
    const salidos = globalThis.__correosEnviados = [];
    salidos.push = function (m) { if (m.to === "cliente@example.com") throw new Error("buzón inexistente"); return Array.prototype.push.call(this, m); };
    const r = await llamar(calculadora, { email: "cliente@example.com", acepta: true, modo: "suspension", entrada: { deuda: 60000 } });
    globalThis.__correosEnviados = [];
    assert.equal(r.codigo, 500);
    assert.match(r.cuerpo.error, /Hemos recibido tu solicitud/);
    assert.equal(salidos.length, 1);
  });
  it("un cuerpo «null» no rompe los formularios", async () => {
    assert.equal((await llamar(web, "null")).codigo, 400);
    assert.equal((await llamar(calculadora, "null")).codigo, 400);
  });
});

describe("deuda exonerable", () => {
  const calc = (...l) => M.calcularExoneracion(l.map((x, i) => ({ id: String(i), concepto: "x", ...x })));
  it("Hacienda cuenta una vez aunque se escriba de dos formas", () => {
    assert.equal(calc({ nombre: "AEAT", tipo: "aeat", principal: 20000 }, { nombre: "Agencia Tributaria", nif: "Q2826000H", tipo: "aeat", principal: 20000 }).exonerable, 10000);
  });
  it("un ayuntamiento, por NIF o por nombre; dos distintos, por separado", () => {
    const a = { tipo: "administracion", principal: 20000 };
    assert.equal(calc({ ...a, nombre: "Ayto. de Ejemplo", nif: "P-1200000-A" }, { ...a, nombre: "Ayuntamiento Ejemplo", nif: "p1200000a" }).exonerable, 10000);
    assert.equal(calc({ ...a, nombre: "Diputación X", nif: "P1" }, { ...a, nombre: "DIPUTACION X" }).exonerable, 10000);
    assert.equal(calc({ ...a, nombre: "Ayto. A" }, { ...a, nombre: "Ayto. B" }).exonerable, 20000);
  });
  it("una hipoteca sin la parte garantizada no sale como exonerable y bloquea el escrito", () => {
    const h = { nombre: "Banco", tipo: "banco", principal: 100000, garantia: "hipoteca" };
    assert.equal(calc(h).exonerable, 0);
    assert.equal(calc({ ...h, importeGarantizado: 0 }).exonerable, 100000);
    const e = { id: "X", fase: "concurso", cliente: { nombre: "P" }, acreedores: [{ id: "1", concepto: "x", ...h }], judicial: { via: "sin_masa", hitos: {} } };
    assert.ok(E.pendientes(E.generarEscrito("exoneracion_sin_masa", e, new Date()).contenido).some((x) => /garantía/.test(x)));
  });
});

describe("requerimientos sucesivos", () => {
  const exp = (recibido, escritos) => ({ id: "X", fase: "concurso", cliente: { nombre: "P" }, escritos, judicial: { via: "sin_masa", hitos: { requerimientoRecepcion: recibido, requerimientoDias: 5 } } });
  const avisos = (...a) => E.avisosDePlazo(exp(...a), new Date("2027-02-02")).map((x) => x.clave);
  const uno = { requerimiento: { estado: "presentado", plazoOrigen: "2027-01-11", presentadoEn: "2027-01-14" } };
  it("el segundo y el tercero abren su propio plazo y conservan los anteriores", () => {
    assert.deepEqual(avisos("2027-01-11", {}), ["requerimiento"]);
    assert.deepEqual(avisos("2027-01-11", uno), []);
    assert.deepEqual(avisos("2027-02-01", uno), ["requerimiento|2027-02-01"]);
    const dos = { ...uno, "requerimiento|2027-02-01": { estado: "borrador" } };
    assert.deepEqual(avisos("2027-02-01", dos), ["requerimiento|2027-02-01"]);
    dos["requerimiento|2027-02-01"] = { estado: "presentado", plazoOrigen: "2027-02-01", presentadoEn: "2027-02-02" };
    assert.deepEqual(avisos("2027-02-01", dos), []);
    assert.deepEqual(avisos("2027-03-01", dos), ["requerimiento|2027-03-01"]);
    assert.equal(E.escritosDelExpediente(exp("2027-03-01", dos), new Date()).filter((n) => n.def.tipo === "requerimiento").length, 3);
  });
  it("si falta el órgano judicial, el escrito deja el hueco", () => {
    const e = { ...exp("2027-01-11", {}), acreedores: [{ id: "a", nombre: "B", tipo: "banco", principal: 1, procedimiento: { autos: "1/26", organo: "" } }] };
    assert.match(E.generarEscrito("suspension_ejecucion", e, new Date(), "a").contenido, /^## AL \[\[/);
  });
});

describe("entrada con GitHub", () => {
  const real = globalThis.fetch;
  after(() => { globalThis.fetch = real; });
  async function vuelta() {
    const ida = await llamar(auth, null, { host: "www.avalium.es" });
    const u = new URL(ida.destino);
    assert.equal(u.searchParams.get("scope"), "public_repo");
    return { state: u.searchParams.get("state"), cookie: ida.cab["Set-Cookie"].split(";")[0] };
  }
  it("sin el «state» de este navegador no se pide nada a GitHub", async () => {
    globalThis.fetch = () => assert.fail("no debía llamar");
    const v = await vuelta();
    assert.equal((await llamar(callback, null, {}, { query: { code: "c", state: v.state } })).codigo, 400);
    assert.equal((await llamar(callback, null, { cookie: v.cookie }, { query: { code: "c", state: "otro" } })).codigo, 400);
  });
  it("el permiso solo llega a la propia web", async () => {
    globalThis.fetch = async () => ({ json: async () => ({ access_token: "gho_ficticio" }) });
    const v = await vuelta();
    const r = await llamar(callback, null, { cookie: v.cookie }, { query: { code: "c", state: v.state } });
    const enviados = [], oyentes = [];
    const opener = { postMessage: (m, o) => enviados.push([m, o]) };
    const window = { opener, location: { origin: "https://www.avalium.es" }, addEventListener: (_, f) => oyentes.push(f), removeEventListener() {} };
    vm.runInNewContext(r.cuerpo.match(/<script>([\s\S]*)<\/script>/)[1], { window });
    oyentes[0]({ origin: "https://maliciosa.example", source: opener });
    assert.equal(enviados.length, 1);
    oyentes[0]({ origin: "https://www.avalium.es", source: opener });
    assert.deepEqual(enviados[1], ['authorization:github:success:{"token":"gho_ficticio","provider":"github"}', "https://www.avalium.es"]);
    assert.ok(!enviados[0][0].includes("gho_"));
  });
});
