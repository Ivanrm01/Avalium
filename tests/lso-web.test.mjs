/**
 * Pruebas del test de viabilidad en la web (assets/lso/web.js), con una página y un
 * reloj simulados: solo lo justo para pulsar opciones y ver qué pregunta sale.
 */
import { it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const codigo = ["motor", "web"].map((f) => fs.readFileSync(new URL(`../assets/lso/${f}.js`, import.meta.url), "utf8"));

function abrirTest(guardado) {
  let reloj = 1000, tareas = [], pulsar = null;
  const raiz = {
    innerHTML: "", classList: { add() {} },
    addEventListener(tipo, f) { if (tipo === "click") pulsar = f; },
    querySelector: () => null, querySelectorAll: () => []
  };
  const almacen = { avalium_lso_test: JSON.stringify(guardado) };
  const window = {
    sessionStorage: { getItem: (k) => almacen[k] || null, setItem: (k, v) => { almacen[k] = v; } },
    setTimeout: (f, ms) => { const t = { f, cuando: reloj + ms }; tareas.push(t); return t; },
    clearTimeout: (t) => { tareas = tareas.filter((x) => x !== t); },
    document: { referrer: "", getElementById: (id) => (id === "test-lso" ? raiz : null), querySelectorAll: () => [] },
    location: { search: "", pathname: "/ley-segunda-oportunidad", host: "x" },
    URLSearchParams
  };
  window.window = window.globalThis = window.self = window;
  vm.createContext(window);
  vm.runInContext("Date.now = () => ahora()", Object.assign(window, { ahora: () => reloj }));
  codigo.forEach((c) => vm.runInContext(c, window));
  const clic = (atributos, detail) => pulsar({
    detail,
    target: { closest: (s) => (s === ".opcion" ? atributos["data-valor"] : s === "[data-accion]" ? atributos["data-accion"] : null)
      ? { getAttribute: (k) => atributos[k] } : null }
  });
  return {
    M: window.MotorLSO,
    pasar(ms) {
      reloj += ms;
      const listas = tareas.filter((t) => t.cuando <= reloj);
      tareas = tareas.filter((t) => t.cuando > reloj);
      listas.forEach((t) => t.f());
    },
    elegir: (valor, detail = 1) => clic({ "data-valor": valor }, detail),
    accion: (a, detail = 1) => clic({ "data-accion": a }, detail),
    pregunta: () => Number(raiz.innerHTML.match(/Pregunta (\d+) de/)[1]),
    respuestas: () => JSON.parse(almacen.avalium_lso_test).respuestas
  };
}

const { M } = abrirTest({});
const [p1, p2] = M.PREGUNTAS;
const v = (p, i = 0) => p.opciones[i].valor;
// Las dos primeras ya contestadas, como al volver atrás o venir de la calculadora
const contestado = { respuestas: { [p1.id]: v(p1), [p2.id]: v(p2) }, indice: 0 };

it("un clic pasa a la pregunta siguiente", () => {
  const t = abrirTest({});
  t.elegir(v(p1));
  t.pasar(200);
  assert.equal(t.pregunta(), 2);
});

it("un doble clic, rápido o lento, no se salta la siguiente aunque ya esté contestada", () => {
  for (const pausa of [50, 170, 250, 400]) {
    const t = abrirTest(contestado);
    t.pasar(5000);
    t.elegir(v(p1, 1));
    t.pasar(pausa);
    if (t.pregunta() === 1) t.elegir(v(p1, 1), 2); else t.elegir(v(p2, 1), 2);
    t.pasar(1000);
    assert.equal(t.pregunta(), 2, `con ${pausa} ms entre clics`);
    assert.equal(t.respuestas()[p2.id], v(p2), "la respuesta de la segunda no cambia sola");
  }
});

it("si se rectifica enseguida, cuenta la última opción", () => {
  const t = abrirTest(contestado);
  t.pasar(5000);
  t.elegir(v(p1, 1));
  t.pasar(100);
  t.elegir(v(p1, 2));
  t.pasar(1000);
  assert.equal(t.pregunta(), 2);
  assert.equal(t.respuestas()[p1.id], v(p1, 2));
});

it("un doble clic en «Continuar», o pulsarlo justo tras elegir, avanza una sola vez", () => {
  const t = abrirTest(contestado);
  t.pasar(5000);
  t.accion("seguir");
  t.pasar(150);
  t.accion("seguir", 2);
  assert.equal(t.pregunta(), 2);
  t.pasar(5000);
  t.accion("atras");
  t.pasar(5000);
  t.elegir(v(p1));
  t.pasar(50);
  t.accion("seguir");
  t.pasar(1000);
  assert.equal(t.pregunta(), 2);
});
