# Avalium · Módulo de Ley de Segunda Oportunidad

Captación y gestión de expedientes de exoneración de deudas, dentro de la web y del panel de Avalium. No comparte datos, claves ni base de datos con ningún otro proyecto.

## 1. Ponerlo en marcha

1. **Sube el proyecto a GitHub** en una rama nueva (no en `main`) y deja que Vercel cree la vista previa.
2. **Crea la base de datos.** En Vercel: tu proyecto → *Storage* → *Upstash for Redis* → región europea → conectar al proyecto. Vercel añade solo `KV_REST_API_URL` y `KV_REST_API_TOKEN`.
3. **Añade las variables** de la tabla siguiente en *Settings → Environment Variables*.
4. **Vuelve a desplegar** y entra en `/admin` → *Segunda oportunidad* → *Diagnóstico*. Todo lo necesario debe salir como «configurado».
5. **Haz un test de prueba** en `/ley-segunda-oportunidad`: tiene que aparecer en el panel y llegar dos correos.
6. Si todo va bien, une la rama con `main`.

| Variable | ¿Necesaria? | Para qué |
| --- | --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Sí | Base de datos (las crea la integración) |
| `ADMIN_USER`, `ADMIN_PASSWORD`, `ADMIN_SECRET` | Ya las tienes | Acceso al panel |
| `SMTP_USER`, `SMTP_PASS`, `LEADS_TO` | Ya las tienes | Correos |
| `CRON_SECRET` | Sí, para el resumen diario | Una cadena larga y aleatoria. Sin ella, el resumen no se envía |
| `DESPACHO_LETRADO`, `DESPACHO_COLEGIADO`, `DESPACHO_COLEGIO`, `DESPACHO_PROCURADOR` | Recomendadas | Quién firma los escritos. Se pueden cambiar en cada expediente |
| `DESPACHO_FESTIVOS` | Muy recomendada | Festivos autonómicos y locales para los plazos: `03-19,10-09,2027-03-29` |
| `ADMIN_USUARIOS` | Opcional | Más usuarios del panel, uno por línea: `usuario\|contraseña\|Nombre`. Así el historial dice quién hizo cada cosa |
| `ADMIN_NOMBRE` | Opcional | Nombre visible del usuario principal |
| `DESPACHO_WHATSAPP` | Opcional | Añade el botón de WhatsApp a los correos |
| `LSO_RESPONSABLES` | Opcional | Reparte los contactos por turnos: `Nombre Uno, Nombre Dos` |
| `LSO_TARIFAS` | Opcional | Previsión interna de honorarios: `sin_masa:…,liquidacion:…,plan_pagos:…,microempresa:…,complejidad:…` |
| `LSO_RECORDATORIOS` | Opcional | `si` para recordar por correo a los clientes los documentos que faltan |

La primera vez que se publique habrá que volver a entrar en el panel, porque cambia la cookie de sesión.

## 2. Dónde está cada cosa

```
segunda-oportunidad/*.njk          plantillas: principal, calculadora y situaciones
_data/lso.js                       TEXTOS de las páginas y preguntas frecuentes
_includes/lso.njk                  estructura común (título, SEO, menú)
assets/lso/motor.js                test, cálculo, documentos, fases y plazos
assets/lso/escritos.js             plantillas de los escritos judiciales
assets/lso/web.js, lso.css         calculadora, test e informe de la web
assets/lso/panel.js                panel
admin/segunda-oportunidad.html     página del panel
api/segunda-oportunidad.js         recibe los contactos
api/expedientes-lso.js             API del panel (exige sesión)
api/lso-avisos.js                  resumen diario (Vercel Cron, de lunes a viernes)
api/_lib/                          sesión, base de datos, usuarios y correos
tests/                             pruebas: npm test
```

Si cambias algún archivo de `assets/lso`, cambia también `version` en `_data/lso.js` y el `?v=` de `admin/segunda-oportunidad.html`.

## 3. Antes de presentar un escrito

- Son **borradores**. Lo que falta sale entre corchetes y resaltado, y el panel no deja marcarlos como revisados hasta completarlo.
- Las citas del Tribunal Supremo de 2026 (SSTS 264, 1550, 1551, 1552 y 1557) se tomaron de fuentes secundarias. **Hay que cotejarlas en CENDOJ.**
- Los plazos excluyen fines de semana, festivos nacionales, agosto y del 24 de diciembre al 6 de enero. Los locales solo se excluyen si están en `DESPACHO_FESTIVOS`. El cálculo ayuda, pero no sustituye la comprobación del letrado.
- La sede judicial se propone por la capital de provincia. Hay que comprobarla.

## 4. Protección de datos

- Los expedientes se guardan en Redis, nunca en GitHub. «Eliminar definitivamente» los borra de verdad.
- El panel avisa de los contactos que llevan más de un año sin movimiento y no contrataron: la política de privacidad se compromete a no conservarlos más. No se borran solos.
- El test pregunta por condenas y sanciones. Conviene que quien lleve protección de datos revise la base jurídica, el registro de actividades y los contratos con Upstash, Vercel e IONOS.

## 5. Lo que no incluye

- El cliente no tiene un área propia para subir documentos: los envía por correo y se marcan en el panel.
- No hay envío automático de WhatsApp ni conexión con LexNET.
- El procedimiento especial de microempresas se gestiona como expediente, pero sus formularios oficiales se rellenan en la sede electrónica.
