// Textos de las páginas de Ley de Segunda Oportunidad.
// Editar aquí y volver a desplegar: las páginas se generan solas.
const situaciones = [
  {
    slug: "administradores-deudas-derivadas",
    menu: "Administradores y socios",
    gancho: "La empresa cayó y ahora te reclaman a ti",
    titulo: "Administradores con deudas de su empresa",
    seoTitulo: "Segunda oportunidad para administradores con deudas derivadas",
    descripcion: "Hacienda o la Seguridad Social te han derivado deudas de tu sociedad, o firmaste avales. Cuándo puedes cancelarlas con la Ley de Segunda Oportunidad.",
    entradilla: "Cerraste la sociedad y la deuda no se fue con ella: Hacienda te la ha derivado o el banco ejecuta los avales que firmaste. Desde ese momento la debes tú, con tu patrimonio.",
    claves: ["Derivaciones de Hacienda y Seguridad Social", "Avales personales a la empresa", "Se estudia junto a la deuda de la sociedad"],
    bloques: [
      ["La derivación ya no cierra la puerta", "El Tribunal Supremo ha aclarado en 2026 que una derivación de responsabilidad no impide por sí sola la exoneración: tiene que quedar acreditada una conducta fraudulenta. Hay que leer qué supuesto aplicó la administración."],
      ["Primero, los plazos para recurrir", "Desde que te notifican la derivación tienes un mes para recurrirla. Si aún estás a tiempo, puede convenir discutirla y pedir la suspensión del cobro antes de pensar en el concurso."],
      ["Lo que debe la sociedad va aparte", "Esta ley cancela las deudas de las personas, no las de las empresas. Si la sociedad sigue viva, su deuda tiene otras vías: aplazarla o suspenderla con garantía inmobiliaria."],
    ],
    cruce: { texto: "¿Acabas de recibir el acuerdo de derivación? Mira antes cómo", enlace: "/suspension-deudas-aeat", ancla: "suspender la deuda mientras la recurres" },
    faq: [
      ["¿Cuánto de una deuda derivada se puede cancelar?", "Se le aplican los mismos límites que a cualquier deuda pública: de la parte principal, los primeros 5.000 € y la mitad del resto, hasta 10.000 € por cada administración. Los recargos y los intereses pueden cancelarse enteros."],
      ["¿Y los avales que firmé al banco?", "Lo que debes como avalista es una deuda privada tuya y puede cancelarse entera si cumples los requisitos."],
    ],
  },
  {
    slug: "hacienda-seguridad-social",
    menu: "Hacienda y Seguridad Social",
    gancho: "Debes dinero a Hacienda o a la Seguridad Social",
    titulo: "Deudas con Hacienda y la Seguridad Social",
    seoTitulo: "Cancelar deudas con Hacienda y Seguridad Social en 2026",
    descripcion: "Qué parte de tu deuda con Hacienda y la Seguridad Social se puede cancelar: límite de 10.000 € por administración, recargos y sanciones, con las sentencias de 2026.",
    entradilla: "La deuda pública es la que más dudas genera, porque se cancela con límites. Te explicamos cuáles son, qué cambió en 2026 y qué hacer con lo que no se cancele.",
    claves: ["Hasta 10.000 € de principal por administración", "Recargos e intereses, enteros", "Ayuntamientos y diputaciones también"],
    bloques: [
      ["Cuánto se cancela", "De la deuda principal con cada administración, los primeros 5.000 € enteros y la mitad de lo que pase de ahí, con un máximo de 10.000 €. Solo la primera vez que te acoges a la ley."],
      ["Qué ha cambiado en 2026", "El Tribunal Supremo ha fijado que el límite va por cada administración, que alcanza también a ayuntamientos y diputaciones, y que los recargos y los intereses quedan fuera del tope. En octubre añadió que una sanción grave no impide la exoneración; una muy grave sin pagar, sí puede impedirla."],
      ["Qué hacer con el resto", "Lo que no se cancele se puede aplazar o fraccionar. Si supera los 50.000 € y Hacienda pide garantía, es justo lo que hacemos en Avalium con la hipoteca unilateral."],
    ],
    cruce: { texto: "Si puedes pagar a plazos y tienes un inmueble, quizá no necesites ir al juzgado. Compáralo con", enlace: "/aplazamiento-fraccionamiento-aeat", ancla: "el aplazamiento con garantía inmobiliaria" },
    faq: [
      ["¿Se puede cancelar la deuda con el ayuntamiento?", "Sí, con las mismas reglas. Cada administración tiene su propio límite de 10.000 €."],
      ["Tengo una sanción de Hacienda. ¿Me impide acogerme?", "Solo las muy graves, firmes, de los diez años anteriores y sin pagar pueden impedirlo. Una sanción grave ya no lo impide, según las sentencias del Supremo de 2 de octubre de 2026. Hay que mirar la calificación en la resolución."],
      ["¿Se paran los embargos de Hacienda?", "Los embargos administrativos tienen un régimen propio dentro del concurso y no siempre se levantan. Lo revisamos con las diligencias de embargo delante."],
    ],
  },
  {
    slug: "autonomos",
    menu: "Autónomos",
    gancho: "Tu negocio no salió y arrastras las deudas",
    titulo: "Autónomos con deudas del negocio",
    seoTitulo: "Ley de Segunda Oportunidad para autónomos con deudas",
    descripcion: "Autónomos en activo o que ya cerraron: cómo cancelar deudas con proveedores, bancos, Hacienda y Seguridad Social con la Ley de Segunda Oportunidad.",
    entradilla: "Como autónomo respondes con todo lo tuyo: la cuenta, el coche, la casa. Proveedores, bancos, cuotas e IVA atrasado entran en el mismo procedimiento.",
    claves: ["En activo o con el negocio cerrado", "Deudas del negocio y personales juntas", "Procedimiento propio para microempresas"],
    bloques: [
      ["Si sigues trabajando", "Hay un procedimiento especial para microempresas, tramitado en gran parte con formularios en línea. Sirve para continuar con un plan o para liquidar el negocio, y puede terminar en la exoneración."],
      ["Si ya cerraste", "Te acoges como cualquier persona. Las deudas que quedaron del negocio cuentan igual que las personales."],
      ["Las cuotas y los impuestos", "Es donde más se acumula. Se cancelan con el límite de cada administración, y los recargos aparte. Pide los certificados de deuda: el desglose cambia el resultado."],
    ],
    faq: [
      ["¿Puedo seguir de alta como autónomo?", "Sí. Acogerte a la ley no te obliga a dejar tu actividad ni te impide empezar otra."],
      ["¿Me quitarán las herramientas o la furgoneta?", "Los bienes necesarios para trabajar tienen un trato distinto y su valor cuenta mucho. Lo vemos al elegir la vía."],
    ],
  },
  {
    slug: "avalistas",
    menu: "Avalistas",
    gancho: "Avalaste a alguien y ahora te reclaman a ti",
    titulo: "Firmé un aval y me reclaman la deuda",
    seoTitulo: "Cancelar la deuda de un aval con la Segunda Oportunidad",
    descripcion: "Si avalaste a un familiar o a una empresa y te reclaman a ti, la deuda del aval también puede cancelarse con la Ley de Segunda Oportunidad.",
    entradilla: "Un hijo, un hermano, la empresa de un socio. Firmaste para ayudar, quien debía pagar no pagó y el banco ha ido a por ti.",
    claves: ["Avales a familiares o a empresas", "Cuenta como deuda tuya", "Puede cancelarse entera"],
    bloques: [
      ["Es una deuda más", "Para la ley, lo que debes por un aval es deuda privada tuya. Si cumples los requisitos, se cancela como un préstamo."],
      ["Qué pasa con quien pidió el préstamo", "Tu exoneración solo te libera a ti. La otra persona sigue debiendo, salvo que también se acoja."],
      ["Lee el aval antes", "Conviene revisar el contrato: a veces la reclamación no se ajusta a lo firmado. Se mira antes de incluirla en la lista de deudas."],
    ],
    faq: [
      ["¿Puedo acogerme si el titular sigue pagando?", "Mientras pague, lo normal es que no te reclamen. La ley te sirve cuando ya te reclaman, o es inminente, y no puedes hacerte cargo."],
      ["¿Mi vivienda corre peligro?", "Si es tuya, el banco puede ir contra ella. Con un plan de pagos se puede intentar conservarla."],
    ],
  },
  {
    slug: "embargos",
    menu: "Embargos",
    gancho: "Te embargan la nómina, la pensión o la cuenta",
    titulo: "Me están embargando",
    seoTitulo: "Parar un embargo con la Ley de Segunda Oportunidad",
    descripcion: "Embargo de nómina, pensión o cuenta: cuándo se paraliza con el concurso, qué parte es embargable y cómo cancelar la deuda de fondo.",
    entradilla: "Cada mes se llevan una parte antes de que llegue a tu cuenta, y la deuda apenas baja. Aquí el tiempo cuenta.",
    urgente: true,
    claves: ["Regla general: se suspenden las ejecuciones", "Lo ya embargado no suele volver", "Llamada con prioridad"],
    bloques: [
      ["Qué ocurre al declararse el concurso", "Por regla general se suspenden las ejecuciones de los juzgados contra tu patrimonio. En el concurso sin masa y en los embargos de Hacienda o la Seguridad Social hay matices que revisamos en tu caso."],
      ["Qué parte pueden embargarte", "La ley protege una cantidad equivalente al salario mínimo y, a partir de ahí, aplica porcentajes por tramos. No es raro que el cálculo esté mal hecho."],
      ["Parar no es cancelar", "La suspensión te da aire. Lo que resuelve el problema es la exoneración: que esa deuda deje de existir."],
    ],
    faq: [
      ["¿Me devolverán lo que ya me han quitado?", "Lo normal es que no. Por eso conviene moverse pronto."],
      ["¿Se enterará mi empresa?", "Si te embargan la nómina, ya lo sabe, porque es quien la retiene. Cuando se suspende, recibe la orden de dejar de hacerlo."],
    ],
  },
  {
    slug: "conservar-vivienda",
    menu: "Conservar la vivienda",
    gancho: "Quieres salir de las deudas sin perder tu casa",
    titulo: "Cancelar deudas sin perder la casa",
    seoTitulo: "Segunda oportunidad con hipoteca: conservar la vivienda",
    descripcion: "Con un plan de pagos de tres a cinco años puedes cancelar deudas y conservar tu vivienda habitual. Requisitos y qué pasa con la hipoteca.",
    entradilla: "No siempre hay que vender. Si tienes ingresos estables, la ley permite pagar una parte durante unos años, quedarte en tu casa y cancelar el resto al final.",
    claves: ["Plan de tres o cinco años", "Sigues pagando la hipoteca", "Al final se cancela el resto"],
    bloques: [
      ["Cómo funciona el plan", "Propones al juzgado una cuota según lo que ingresas y lo que necesitas para vivir. Dura tres años, o cinco si conservas la vivienda habitual."],
      ["Qué pasa con la hipoteca", "Se sigue pagando. La parte cubierta por el valor de la casa no se cancela."],
      ["Cuándo no es buena idea", "Si no llegas a la hipoteca ni sin las demás deudas, el plan no se va a cumplir. En ese caso suele encajar mejor la liquidación, y te lo diremos."],
    ],
    faq: [
      ["¿Y si el banco ya ha iniciado la ejecución?", "Llámanos cuanto antes. La fase en la que esté la ejecución decide lo que se puede hacer."],
      ["¿Qué pasa si no puedo cumplir el plan?", "El incumplimiento puede hacer que se revoque la exoneración provisional. Por eso el plan tiene que ser realista desde el principio."],
    ],
  },
  {
    slug: "tarjetas-prestamos",
    menu: "Tarjetas y préstamos",
    gancho: "Pagas una tarjeta con otra y la deuda no baja",
    titulo: "Tarjetas, préstamos y microcréditos",
    seoTitulo: "Cancelar deudas de tarjetas, préstamos y microcréditos",
    descripcion: "Tarjetas revolving, préstamos personales y microcréditos pueden cancelarse enteros con la Ley de Segunda Oportunidad si cumples los requisitos.",
    entradilla: "Empieza con una tarjeta para llegar a fin de mes, sigue con un préstamo para pagar la tarjeta y acaba en microcréditos. Es deuda privada, y es la que mejor se cancela.",
    claves: ["Se cancelan enteras", "También si las compró un fondo", "Sin importe mínimo legal"],
    bloques: [
      ["Por qué no baja", "En una revolving la cuota apenas cubre intereses. Con varias a la vez, puedes pagar durante años sin tocar lo que pediste."],
      ["Si llama una empresa de recobro", "Da igual quién la tenga ahora: si la deuda se vendió, el acreedor es quien la compró, y entra en el procedimiento."],
      ["Revisa los contratos", "Si el interés era usurario, puede que debas menos de lo que te piden. Se mira antes de presentar la lista de acreedores."],
    ],
    faq: [
      ["¿Tengo que haber dejado de pagar?", "No. También puedes acogerte si prevés que en los próximos meses no vas a poder. Se llama insolvencia inminente."],
      ["¿Dejaré de aparecer en ficheros de morosos?", "Las deudas canceladas no deben seguir constando como impagadas. En la solicitud pedimos que se comunique a esos ficheros."],
    ],
  },
];

const faq = [
  ["¿Qué es la Ley de Segunda Oportunidad?", "Es la parte de la Ley Concursal que permite a una persona que no puede pagar sus deudas pedir al juzgado que las cancele. Su nombre técnico es exoneración del pasivo insatisfecho."],
  ["¿Sirve para mi empresa?", "No. Es solo para personas físicas: particulares, autónomos, administradores y socios por lo que deban ellos. Si quien debe es la sociedad, hay otras vías, como aplazar o suspender la deuda con Hacienda con una garantía inmobiliaria."],
  ["¿Qué requisitos hay?", "Ser persona física, no poder pagar (o prever que no podrás en los próximos meses) y ser deudor de buena fe. La buena fe se pierde, por ejemplo, con una condena por delitos económicos en los últimos diez años, una sanción muy grave de Hacienda o de la Seguridad Social sin pagar, un concurso culpable o un endeudamiento temerario."],
  ["¿Qué deudas no se cancelan?", "Las pensiones de alimentos, la responsabilidad civil por delito o por daños personales, las multas penales y las sanciones muy graves, los salarios de los últimos sesenta días de trabajo y la parte de una hipoteca que cubre el valor de la vivienda. La deuda pública se cancela con límites."],
  ["¿Cuánto se cancela de Hacienda y la Seguridad Social?", "De la deuda principal, los primeros 5.000 € y la mitad del resto, hasta 10.000 € por cada administración. Según el Tribunal Supremo, los recargos y los intereses pueden cancelarse enteros."],
  ["¿Perderé mi casa?", "No necesariamente. Con un plan de pagos puedes conservar la vivienda habitual si sigues pagando la hipoteca y cumples el plan."],
  ["¿Se paran los embargos?", "Por regla general, la declaración de concurso suspende las ejecuciones contra tu patrimonio. Los embargos de Hacienda y la Seguridad Social tienen reglas propias. Lo que ya te han embargado no suele devolverse."],
  ["¿Cuánto tarda?", "Depende del juzgado y de la vía. Sin bienes que vender es más corto; con un plan de pagos son tres o cinco años, aunque el efecto protector empieza mucho antes. En la consulta te damos una estimación para tu caso."],
  ["¿Cuánto cuesta?", "La primera consulta es gratuita. Si seguimos, tendrás los honorarios por escrito en la hoja de encargo antes de empezar, con lo que incluyen y lo que no, como el procurador."],
  ["¿Tengo que desplazarme?", "No. La consulta puede ser por teléfono o videollamada y la documentación se envía por correo. Atendemos en Madrid y Castellón, y trabajamos en toda España."],
];

const faqCalculadora = [
  ["¿Es fiable el cálculo?", "Aplica el artículo 489 de la Ley Concursal y la doctrina del Tribunal Supremo de 2026. Es orientativo: parte de los importes que escribes y da por hecho que cumples los requisitos."],
  ["¿Por qué no se cancela toda mi deuda con Hacienda?", "Porque la ley pone un tope: de la deuda principal con cada administración se cancelan los primeros 5.000 € y la mitad del resto, hasta 10.000 €. Los recargos y los intereses van aparte."],
  ["¿Y si no sé cuánto debo?", "Pon una cifra aproximada. Después pedimos contigo los certificados de Hacienda y de la Seguridad Social y el informe CIRBE del Banco de España."],
  ["¿Se guarda lo que escribo?", "El cálculo se hace en tu navegador y se borra al cerrar la pestaña. Solo nos llega si después nos pides que te llamemos."],
];

const ld = (lista) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: lista.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});

module.exports = {
  version: "20261225", // cambiarlo al tocar los JS o el CSS de /assets/lso
  situaciones, faq, faqCalculadora,
  faqLd: ld(faq), faqCalculadoraLd: ld(faqCalculadora),
  faqLdDe: Object.fromEntries(situaciones.map((s) => [s.slug, ld(s.faq)])),
};
