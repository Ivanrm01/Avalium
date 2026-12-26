/**
 * Pruebas del freno de los formularios públicos. Todos los datos son ficticios.
 */
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrancarRedis } from "./_redis-simulado.mjs";

process.env.MAIL_DRY_RUN = "1";
process.env.LEADS_TO = "despacho@example.com";
const servidor = await arrancarRedis();
const { redis } = servidor;
const url = process.env.KV_REST_API_URL;
const { default: contacto } = await import("../api/contact.js");
const { default: calculadora } = await import("../api/calculadora.js");
const { default: lso } = await import("../api/segunda-oportunidad.js");
const { emailValido, telefonoValido } = await import("../api/_lib/mail.js");
const { contar } = await import("../api/_lib/almacen.js");
const { nombreParaSaludar } = await import("../api/_lib/freno.js");

let n = 0;
const otraIp = () => `10.7.${Math.floor(++n / 250)}.${n % 250}`;
async function llamar(fn, body, ip = otraIp(), mas = {}) {
  const r = { codigo: 200, setHeader() {}, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; }, send(b) { this.cuerpo = b; return this; } };
  await fn({ method: "POST", body, headers: { accept: "application/json", "x-forwarded-for": ip, ...mas } }, r);
  return r;
}
const c = (d, ...r) => llamar(contacto, { nombre: "Persona Ficticia", telefono: "600000001", email: "a@example.com", acepta: true, ...d }, ...r);
const k = (d, ...r) => llamar(calculadora, { email: "a@example.com", acepta: true, modo: "suspension", entrada: { deuda: 60000 }, ...d }, ...r);
const l = (d, ...r) => llamar(lso, { nombre: "Persona Ficticia", telefono: "600000001", email: "a@example.com", consentimiento: true, urgente: { tipo: "embargo" }, ...d }, ...r);
const aCliente = () => globalThis.__correosEnviados.filter((m) => m.to !== "despacho@example.com");
const alDespacho = () => globalThis.__correosEnviados.filter((m) => m.to === "despacho@example.com");

beforeEach(() => { globalThis.__correosEnviados = []; process.env.KV_REST_API_URL = url; redis.datos.clear(); });
after(() => servidor.parar());

describe("freno de los formularios", () => {
  it("por conexión: cada formulario corta al pasar su límite", async () => {
    for (const [f, max] of [[c, 5], [k, 6], [l, 10]]) {
      const ip = otraIp();
      for (let i = 0; i < max; i++) assert.equal((await f({ email: `i${i}@example.com` }, ip)).codigo, 200);
      const antes = globalThis.__correosEnviados.length;
      assert.equal((await f({}, ip)).codigo, 429);
      assert.equal(globalThis.__correosEnviados.length, antes);
    }
  });
  it("cambiar la dirección IPv6 dentro de la misma conexión no lo esquiva", async () => {
    for (let i = 0; i < 5; i++) await c({}, `2001:db8:0:7::${i + 1}`);
    assert.equal((await c({}, "2001:0db8:0000:0007:aaaa:bbbb:cccc:dddd")).codigo, 429);
    assert.equal((await c({}, "2001:db8:0:8::1")).codigo, 200);
  });
  it("un mismo buzón recibe tres correos al día entre todos los formularios; el despacho, todos", async () => {
    await c({ email: "victima@gmail.com" });
    await k({ email: "vic.tima+1@gmail.com" });
    await l({ email: "VICTIMA@googlemail.com" });
    assert.equal(aCliente().length, 3);
    assert.equal((await c({ email: "victima+x@gmail.com" })).codigo, 200);
    const r = await k({ email: "victima@gmail.com" });
    assert.equal(r.codigo, 429);
    assert.match(r.cuerpo.error, /Hemos recibido tu solicitud/);
    assert.equal((await l({ email: "victima@gmail.com" })).codigo, 200);
    assert.equal(aCliente().length, 3);
    assert.equal(alDespacho().length, 6);
  });
  it("en total salen como mucho 60 correos automáticos a la hora", async () => {
    for (let i = 0; i < 65; i++) assert.equal((await c({ email: `p${i}@example.com` })).codigo, 200);
    assert.equal(aCliente().length, 60);
    assert.equal(alDespacho().length, 65);
  });
  it("si la base de datos falla, sigue recibiendo y sigue frenando", async () => {
    process.env.KV_REST_API_URL = "http://127.0.0.1:1";
    const ip = otraIp();
    for (let i = 0; i < 5; i++) assert.equal((await c({ email: "sinbase@example.com" }, ip)).codigo, 200);
    assert.equal((await c({}, ip)).codigo, 429);
    assert.equal(aCliente().length, 3);
  });
  it("un límite no se queda bloqueado para siempre si caduca mientras se cuenta", async () => {
    const real = globalThis.fetch;
    const caducidad = () => redis.ejecutar(["TTL", "avalium:limite:prueba"]);
    await contar("prueba", 60);
    let cortar = true;
    globalThis.fetch = async (...x) => {
      const r = await real(...x);
      if (cortar) { cortar = false; redis.datos.delete("avalium:limite:prueba"); }
      return r;
    };
    try { await contar("prueba", 60); } finally { globalThis.fetch = real; }
    assert.equal(await contar("prueba", 60) <= 2, true);
    assert.ok(caducidad() > 0);
    // Uno que ya se hubiera quedado sin caducidad se arregla solo
    redis.ejecutar(["SET", "avalium:limite:prueba", "500"]);
    assert.equal(await contar("prueba", 60), 501);
    assert.ok(caducidad() > 0);
    // Y contar no alarga la espera
    redis.envejecer("avalium:limite:prueba", 50);
    await contar("prueba", 60);
    assert.ok(caducidad() <= 10);
  });
  it("un envío desde otra web se rechaza", async () => {
    for (const f of [c, k, l]) assert.equal((await f({}, otraIp(), { "sec-fetch-site": "cross-site" })).codigo, 403);
    assert.equal(globalThis.__correosEnviados.length, 0);
  });
  it("no se guardan ni el correo ni la conexión", async () => {
    await c({ email: "privada@example.com" }, "10.77.77.77");
    assert.ok(!/privada|10\.77/.test(redis.claves().join(" ")));
  });
});

describe("datos que llegan al correo", () => {
  it("un anuncio o un enlace en el nombre no llega al destinatario", async () => {
    await c({ nombre: "Gana 500 € en http://malo.example" });
    await k({ nombre: "entra en malo.example" });
    await l({ nombre: "www.malo.example" });
    assert.equal(aCliente().length, 3);
    aCliente().forEach((m) => assert.ok(!/malo\.example/.test(m.html + m.subject), m.subject));
    assert.equal(alDespacho().filter((m) => /malo\.example/.test(m.html)).length, 3);
    for (const x of ["María José", "Mª. del Carmen O'Neill", "J. Núñez-Ruiz"]) assert.equal(nombreParaSaludar(x), x);
  });
  it("una sola dirección y un teléfono sin texto", () => {
    for (const x of ["a,b@example.com", "a;b@example.com", "a@example.com,b", "a@b", "a b@example.com", "a@example..com"]) assert.equal(emailValido(x), false, x);
    for (const x of ["a@example.com", "ana.perez+x@sub.example.es", "info@peñíscola.es", "o_1-2@ex-ample.com"]) assert.equal(emailValido(x), true, x);
    assert.equal(telefonoValido("malo.example 600000001"), false);
    for (const x of ["600 00 00 01", "+34 (600) 000-001", "0034600000001", "+44 7700 900123"]) assert.equal(telefonoValido(x), true, x);
  });
});
