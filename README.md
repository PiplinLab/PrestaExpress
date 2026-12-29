# PrestaExpress

Plataforma para administrar préstamos: solicitudes, cobros por zona, clientes y cartera.

Las pantallas trabajan con la base de datos de Supabase, con inicio de sesión. Por ahora hay solo un proyecto de pruebas (`prestaexpress-pruebas`): **no se debe usar con clientes reales**.

## Correr en el computador

Requiere Node 22 o superior.

```bash
npm install
cp .env.example .env.local   # y llenar la dirección y la clave pública del proyecto
npm run dev      # abre http://localhost:5173
npm test         # pruebas de cálculo y de la base de datos (no necesita Docker)
npm run lint
npm run build    # revisa tipos y compila en dist/
```

Para probar sin tocar el proyecto alojado: `npx supabase init`, `npx supabase start` (necesita Docker) y activar `auth.mfa.totp` en su configuración.

## Personas con acceso

1. En Supabase, Authentication > Users > Add user, con «Auto Confirm User». Ahí se pone el correo y una primera clave.
2. En la plataforma, gerencia entra a Ajustes y le da nombre, rol y zonas. Sin este paso la cuenta no ve nada.
3. Cada persona cambia su clave en su nombre, arriba. Gerencia y administración configuran además una aplicación de códigos; la base no les responde sin ese código.

La primera persona de gerencia se registra en el editor SQL de Supabase: `insert into usuarios (id, nombre, rol) values ('<id de la cuenta>', '<nombre>', 'gerencia');`. Conviene apagar el registro abierto en Authentication > Sign In / Providers. Si alguien pierde el celular de los códigos, se le borra el factor desde Authentication > Users.

## Cobrar sin internet

El cobrador y el supervisor entran una vez con internet y abren Cobros. Desde ahí la tablet guarda la aplicación y la última lista, y se puede cobrar sin señal. Los pagos y visitas quedan en una cola en la tablet y se envían solos, en orden, cuando vuelve la conexión.

- Cada cobro lleva un `id` puesto por la tablet, así que enviarlo dos veces no lo duplica.
- Si la base no acepta un cobro, queda en rojo con el motivo hasta que alguien lo reintente o lo descarte.
- No se puede salir con cobros sin enviar. Al salir se borran de la tablet los datos de clientes.
- La base acepta pagos de hasta 7 días atrás: hay que conectarse antes.
- Borrar los datos del navegador borra también los cobros sin enviar.
- Lo demás (solicitudes, aprobaciones, cuadre) necesita internet. Gerencia y administración no guardan copia de las listas.

El código está en `src/datos/local.ts`, `src/datos/almacen.tsx` y `public/sw.js`.

## Publicar

Está en https://prestaexpress.pages.dev (Cloudflare Pages, proyecto `prestaexpress`), conectada a la base de pruebas. No se actualiza sola: hay que compilar con las variables de `.env.example` y subir `dist/`, por ejemplo con `npx wrangler pages deploy dist --project-name prestaexpress --branch main`.

## Dónde está cada cosa

| Carpeta | Contenido |
| --- | --- |
| `src/dominio` | Reglas del negocio sin pantalla: cuotas, días de pago, interés y periodos |
| `src/datos` | Sesión, conexión con Supabase, consultas y operaciones |
| `src/paginas` | Una pantalla por archivo |
| `src/ui` | Piezas compartidas: menú, firma y campos |
| `supabase/migrations` | Tablas, permisos y operaciones de la base de datos |
| `supabase/pruebas` | Pruebas de permisos, pagos, entrega y cuadre sobre un Postgres embebido |

Las listas salen de una sola consulta, `tablero()`, que cada pantalla lee con `useAlmacen`. Los cambios están en `src/datos/operaciones.ts`.

## Reglas

- El dinero va en pesos enteros y las cuotas suman exactamente el total.
- La solicitud se llena por pasos y se imprime como el papel. La larga es para préstamos nuevos y la corta para renovaciones y acuerdos. Sus campos están en `src/dominio/formato.ts`.
- Las pantallas usan las palabras del negocio: ruta, fiador, cuota, abono, cuadre. Sin términos técnicos.
- Saldo, atraso y mora se calculan a partir de los pagos; nunca se escriben a mano.
- Un pago no se edita ni se borra: se anula y queda en el historial.
- "Hoy" es siempre la fecha de Colombia.
- El negocio decide el interés. No se compara con el tope de usura. La tasa efectiva anual se guarda en la base, pero no se muestra.
- Ningún dato real de clientes entra al repositorio, ni siquiera en pruebas.

## Base de datos

Las pantallas leen las tablas, pero no escriben en ellas: todo cambio pasa por una función (`crear_solicitud`, `aprobar_solicitud`, `entregar_credito`, `registrar_pago`, `registrar_abono`, `validar_pagos`, `cerrar_cuadre`...) que revisa permisos y guarda todo o nada.

| Rol | Puede |
| --- | --- |
| Gerencia | Todo. Solo gerencia aprueba, anula, da descuentos, y marca cartera en recuperación |
| Administración | Entregar créditos aprobados, anotar y validar pagos, cerrar cuadres, llevar la caja y ver las cuentas por ruta |
| Supervisor | Lo mismo que un cobrador, en las zonas que tenga asignadas |
| Cobrador | Ver sus zonas, tomar solicitudes y registrar pagos |

### El interés

Sale del Excel del negocio y de lo que explicaron en los audios.

- **Cuotas**: el interés es capital × interés mensual × meses. $5.000.000 al 10 % por 3 meses son $6.500.000, en las cuotas que se acuerden. Las cuotas suben al mil siguiente y la última lleva la diferencia. Cada pago se reparte en la misma proporción del préstamo (la hoja del cliente y el Balance Zona hacen lo mismo).
- **Solo interés**: cada fecha de pago cobra el interés completo del periodo sobre el capital que se debe. El saldo es el capital más ese interés y no se mueve hasta que abonen. Al anotar el pago se dice cuánto es interés y cuánto abona. El Balance Zona del Excel repartía estos pagos en proporción y por eso mostraba menos interés del real; aquí todo el pago de interés cuenta como interés.
- **Días de pago**: `primer_pago`, `dia_pago` y `num_cuotas`. Mensual, un día del mes; quincenal, dos días separados por 15 (el 1 y el 16); semanal, un día de la semana. Si un mes no tiene ese día, paga el último.
- **Cuentas por ruta**: `resumen_rutas(desde, hasta)` da por ruta y día lo cobrado, su interés, su capital y lo que tocaba cobrar. Lo que se cancela al renovar va aparte, porque no es plata que entró.

Hay tres tipos de crédito: `cuotas`, `solo_interes` y `acuerdo` (reparte una deuda sin interés nuevo). Una renovación es un crédito nuevo que cancela el anterior y entrega la diferencia.

- Cada pago guarda por separado capital, interés y mora. El negocio no cobra mora, así que viene apagada en `ajustes`.
- Un pago tomado sin señal se acepta hasta 7 días después. Si ese cuadre ya se cerró, el dinero entra al de hoy o al de mañana (`fecha_caja`).
- Los «dominicales ganados» del Excel no se usan.
- El fiador se pide siempre. Gerencia puede aprobar sin él si escribe el motivo.
- Los créditos viejos que solo tienen resumen van en `creditos_historicos` y no suman en la cartera.
- La vista `saldos` marca `llamar` a los 3 días de atraso.
- Un día no se cierra si faltan pagos por validar.
- El cálculo de cuotas y fechas existe en `src/dominio/credito.ts` y en SQL. Si cambia uno hay que cambiar el otro; las pruebas los comparan.
- Las migraciones de `supabase/migrations` ya están instaladas: no se editan, cada cambio va en un archivo nuevo.
- La tabla `topes_tasa` solo limita la mora, que está apagada. Para activarla hay que registrar ahí el tope de cada mes.

## Por definir

- Texto legal de la solicitud y de la autorización de datos: lo revisa un abogado.
- Si los domingos y festivos se cobran. Por ahora el pago diario cuenta todos los días.
- Registro de llamadas y mensajes de cobro con los límites de la Ley 2300 de 2023.
- Datos y foto de la letra de cambio: la base ya los recibe, falta la pantalla.
- Captura de huella: depende de la tablet y del lector, y necesita su propia autorización.
