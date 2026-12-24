# PrestaExpress

Plataforma para administrar préstamos: solicitudes, cobros por zona, clientes y cartera.

Hoy funciona con **datos inventados que viven en memoria**. La base de datos (Supabase) ya está escrita y probada en `supabase/`, pero las pantallas todavía no la usan y no hay inicio de sesión, así que no se debe usar con clientes reales.

## Correr en el computador

Requiere Node 22 o superior.

```bash
npm install
npm run dev      # abre http://localhost:5173
npm test         # pruebas de cálculo y de la base de datos (no necesita Docker)
npm run lint
npm run build    # revisa tipos y compila en dist/
```

## Dónde está cada cosa

| Carpeta | Contenido |
| --- | --- |
| `src/dominio` | Reglas del negocio sin pantalla: cuotas, mora, tasa efectiva anual, topes y fechas |
| `src/datos` | Tipos, datos de ejemplo y el almacén que usan las pantallas |
| `src/paginas` | Una pantalla por archivo |
| `src/ui` | Piezas compartidas: menú, firma y campos |
| `supabase/migrations` | Tablas, permisos y operaciones de la base de datos |
| `supabase/pruebas` | Pruebas de permisos, pagos, entrega y cuadre sobre un Postgres embebido |

Para conectar la base de datos se reemplaza `src/datos/almacen.tsx`; las pantallas solo conocen `useAlmacen`.

## Reglas

- El dinero va en pesos enteros y las cuotas suman exactamente el total.
- Saldo, atraso y mora se calculan a partir de los pagos; nunca se escriben a mano.
- Un pago no se edita ni se borra: se anula y queda en el historial.
- "Hoy" es siempre la fecha de Colombia.
- La solicitud no avanza si la tasa efectiva anual supera el tope de usura de la modalidad.
- Ningún dato real de clientes entra al repositorio, ni siquiera en pruebas.

## Base de datos

Las pantallas leen las tablas, pero no escriben en ellas: todo cambio pasa por una función (`crear_solicitud`, `aprobar_solicitud`, `entregar_credito`, `registrar_pago`, `validar_pagos`, `cerrar_cuadre`...) que revisa permisos y guarda todo o nada.

| Rol | Puede |
| --- | --- |
| Gerencia | Todo. Solo gerencia aprueba, anula, da descuentos, marca cartera en recuperación y ve los ingresos por ruta |
| Administración | Entregar créditos aprobados, validar pagos, cerrar cuadres y llevar la caja |
| Supervisor | Lo mismo que un cobrador, en las zonas que tenga asignadas |
| Cobrador | Ver sus zonas, tomar solicitudes y registrar pagos |

Hay tres tipos de crédito: `cuotas` (capital más interés), `solo_interes` (el interés corre por día y el capital baja con abonos) y `acuerdo` (reparte una deuda sin interés nuevo). Una renovación es un crédito nuevo que cancela el anterior y entrega la diferencia.

- Cada pago guarda por separado capital, interés y mora. El cobro de mora viene apagado; gerencia lo activa en `ajustes`.
- Un pago tomado sin señal se acepta hasta 7 días después. Si ese cuadre ya se cerró, el dinero entra al de hoy o al de mañana (`fecha_caja`).
- El fiador se pide siempre. Gerencia puede aprobar sin él si escribe el motivo.
- Los créditos viejos que solo tienen resumen van en `creditos_historicos` y no suman en la cartera.
- La vista `saldos` marca `llamar` a los 3 días de atraso.
- Un día no se cierra si faltan pagos por validar.
- El cálculo de cuotas y tasa existe en `src/dominio/credito.ts` y en SQL. Si cambia uno hay que cambiar el otro; las pruebas los comparan.
- El tope de usura se registra cada mes en `topes_tasa`. Sin tope vigente no se aprueban ni entregan créditos, y limita también la mora.
- El primer usuario de gerencia se crea a mano en Supabase; los demás los crea gerencia.

## Por definir

- Campos y texto de la solicitud, según el formato de papel.
- Si los domingos y festivos se cobran. Por ahora el pago diario cuenta todos los días.
- Cuánto se cobra de mora, y cómo cuentan los «dominicales ganados» de la tarjeta.
- Guardar en la tablet los pagos sin señal: la base ya los recibe, falta la pantalla.
- Registro de llamadas y mensajes de cobro con los límites de la Ley 2300 de 2023.
- Doble factor obligatorio para gerencia y administración: va con el inicio de sesión.
- Captura de huella: depende de la tablet y del lector.
