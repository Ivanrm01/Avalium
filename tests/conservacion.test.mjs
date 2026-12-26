/**
 * Borrado automático de los contactos que no contrataron. Datos ficticios.
 */
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrancarRedis } from "./_redis-simulado.mjs";

process.env.MAIL_DRY_RUN = "1";
process.env.CRON_SECRET = "cron-de-prueba";
const servidor = await arrancarRedis();
const { redis } = servidor;
const { default: aviso } = await import("../api/lso-avisos.js");
const { listarYBorrarCaducados } = await import("../api/_lib/lso/diario.js");
const { resumir, hoy, M } = await import("../api/_lib/lso/comun.js");
const { guardarTextoEscrito } = await import("../api/_lib/lso/almacen.js");
const { ultimosAccesos } = await import("../api/_lib/seguridad.js");

const hace = (dias) => M.sumarDias(hoy(), -dias) + "T10:00:00.000Z";
let n = 0;
/** Se escribe directamente: guardarExpediente pondría la fecha de hoy. */
function poner(dias, mas = {}, resumen = {}) {
  const id = "S250101-" + String(++n).padStart(5, "0");
  const e = { id, creado: hace(dias), actualizado: hace(dias), fase: "contactado", cliente: { nombre: "Nombre Ficticio " + n, telefono: "600000000" }, historial: [{ fecha: hace(dias), tipo: "nota", que: "x" }], ...mas };
  redis.ejecutar(["SET", "avalium:lso:exp:" + id, JSON.stringify(e)]);
  redis.ejecutar(["ZADD", "avalium:lso:indice", "1", id]);
  redis.ejecutar(["HSET", "avalium:lso:resumen", id, JSON.stringify({ ...resumir(e), ...resumen })]);
  return id;
}
beforeEach(() => { redis.datos.clear(); globalThis.__correosEnviados = []; });
after(() => servidor.parar());
const quedan = async () => (await listarYBorrarCaducados()).todos.map((x) => x.id);

describe("borrado al año", () => {
  it("borra todo lo del contacto al pasar el año, ni un día antes", async () => {
    const viejo = poner(366), justo = poner(365), descartado = poner(400, { fase: "descartado" });
    await guardarTextoEscrito("otro", "memoria", "se queda");
    const r = await listarYBorrarCaducados();
    assert.deepEqual(r.borrados.sort(), [viejo, descartado].sort());
    assert.deepEqual(r.todos.map((x) => x.id), [justo]);
    const claves = JSON.stringify([...redis.datos].filter(([k]) => k.includes("lso:")).map(([k, v]) => [k, v.valor instanceof Map ? [...v.valor] : v.valor]));
    assert.ok(!claves.includes(viejo) && claves.includes(justo));
    const log = await ultimosAccesos();
    assert.equal(log.length, 2);
    assert.ok(log.some((x) => x.motivo.includes(viejo)) && !/Ficticio/.test(JSON.stringify(log)));
  });
  it("nunca borra a quien contrató, aunque después se descartara", async () => {
    const ids = [
      poner(900, { fase: "concurso" }), poner(900, { fase: "exonerado" }),
      poner(900, { fase: "descartado", judicial: { hitos: {} } }),
      poner(900, { fase: "descartado", escritos: { memoria: { estado: "borrador" } } }),
      poner(900, { fase: "descartado", honorarios: { pagos: [{ importe: 1 }] } }),
      poner(900, { fase: "descartado", historial: [{ fecha: hace(900), tipo: "fase", que: "Fase: Propuesta → Contratado" }] })
    ];
    assert.deepEqual((await quedan()).sort(), ids);
  });
  it("un guardado, una cita o un seguimiento posteriores aplazan el borrado", async () => {
    const ids = [poner(500, { actualizado: hace(100) }), poner(500, { cita: hace(30).slice(0, 16) }), poner(500, { proximoSeguimiento: hace(-10).slice(0, 10) })];
    assert.deepEqual((await quedan()).sort(), ids);
  });
  it("manda el expediente, no un resumen atrasado", async () => {
    const id = poner(10, {}, { ultimoMovimiento: hace(500), actualizado: hace(500), creado: hace(500) });
    const otro = poner(900, { fase: "concurso" }, { fase: "contactado", contrato: undefined });
    assert.deepEqual((await quedan()).sort(), [id, otro]);
  });
  it("si alguien lo está guardando en ese momento, se vuelve a comprobar", async () => {
    const id = poner(500);
    redis.ejecutar(["SET", "avalium:cerrojo:" + id, "otra persona"]);
    const p = listarYBorrarCaducados();
    await new Promise((ok) => setTimeout(ok, 300));
    const e = JSON.parse(redis.ejecutar(["GET", "avalium:lso:exp:" + id]));
    redis.ejecutar(["SET", "avalium:lso:exp:" + id, JSON.stringify({ ...e, actualizado: hace(0) })]);
    redis.ejecutar(["DEL", "avalium:cerrojo:" + id]);
    assert.deepEqual((await p).borrados, []);
  });
  it("el aviso diario borra, dice qué ha borrado y anuncia lo próximo", async () => {
    const viejo = poner(400); poner(355); poner(300); poner(900, { fase: "descartado", judicial: {} });
    assert.equal((await new Promise((ok) => { const r = { status(c) { this.c = c; return this; }, json() { ok({ codigo: this.c }); } }; aviso({ headers: { authorization: "Bearer cron-de-prueba" } }, r); })).codigo, 200);
    const [m] = globalThis.__correosEnviados;
    assert.match(m.text, new RegExp("Borrados hoy.*" + viejo));
    assert.match(m.text, /se borrará solo/);
    assert.match(m.text, /llegó a contratar/);
    assert.match(m.text, /Conservación de datos \(2\)/);
  });
});
