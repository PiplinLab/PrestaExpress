# PrestaExpress

Plataforma para administrar préstamos: solicitudes, cobros por zona, clientes y cartera.

Hoy funciona con **datos inventados que viven en memoria**. Todavía no tiene base de datos ni inicio de sesión, así que no se debe usar con clientes reales.

## Correr en el computador

Requiere Node 22 o superior.

```bash
npm install
npm run dev      # abre http://localhost:5173
npm test         # pruebas de cuotas, mora y tasas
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

Para conectar la base de datos se reemplaza `src/datos/almacen.tsx`; las pantallas solo conocen `useAlmacen`.

## Reglas

- El dinero va en pesos enteros y las cuotas suman exactamente el total.
- Saldo, atraso y mora se calculan a partir de los pagos; nunca se escriben a mano.
- Un pago no se edita ni se borra: se anula y queda en el historial.
- "Hoy" es siempre la fecha de Colombia.
- La solicitud no avanza si la tasa efectiva anual supera el tope de usura de la modalidad.
- Ningún dato real de clientes entra al repositorio, ni siquiera en pruebas.

## Por definir

- Campos y texto de la solicitud, según el formato de papel.
- Si los domingos y festivos se cobran. Por ahora el pago diario cuenta todos los días.
- Captura de huella: depende de la tablet y del lector.
