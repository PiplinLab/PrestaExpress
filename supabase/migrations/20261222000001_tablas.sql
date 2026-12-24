-- Tablas de PrestaExpress. El dinero va en pesos enteros (bigint).

create type public.rol as enum ('gerencia', 'administracion', 'supervisor', 'cobrador');
create type public.frecuencia as enum ('diario', 'semanal', 'quincenal', 'mensual');
create type public.modalidad as enum ('consumo', 'bajo_monto', 'productivo_urbano', 'popular_urbano');
create type public.estado_solicitud as enum ('pendiente', 'aprobada', 'rechazada', 'entregada');
-- cuotas: capital más interés en cuotas fijas.
-- solo_interes: paga interés cada periodo y el capital baja solo cuando abona.
-- acuerdo: reparte una deuda existente en cuotas, sin interés nuevo.
create type public.tipo_credito as enum ('cuotas', 'solo_interes', 'acuerdo');

create table public.zonas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (nombre <> ''),
  activa boolean not null default true
);

create table public.usuarios (
  id uuid primary key references auth.users (id),
  nombre text not null check (nombre <> ''),
  rol public.rol not null,
  activo boolean not null default true
);

create table public.usuario_zona (
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  zona_id uuid not null references public.zonas (id),
  primary key (usuario_id, zona_id)
);

-- Clientes y codeudores: una sola ficha por cédula.
create table public.personas (
  id uuid primary key default gen_random_uuid(),
  cedula text not null unique check (cedula ~ '^[0-9]{5,10}$'),
  nombre text not null check (nombre <> ''),
  telefono text not null default '',
  direccion text not null default '',
  ocupacion text not null default '',
  creada_en timestamptz not null default now()
);

-- Tope de usura por modalidad y vigencia, en fracción efectiva anual (0.2927 es 29,27 %).
create table public.topes_tasa (
  modalidad public.modalidad not null,
  desde date not null,
  hasta date not null,
  tope numeric(8, 4) not null check (tope > 0),
  fuente text not null,
  primary key (modalidad, desde),
  check (hasta >= desde)
);

-- Una sola fila con las reglas que gerencia puede cambiar sin tocar el código.
create table public.ajustes (
  id boolean primary key default true check (id),
  mora_activa boolean not null default false,
  -- Fracción de la mora que le queda al cobrador.
  mora_parte_cobrador numeric(4, 3) not null default 0.5 check (mora_parte_cobrador between 0 and 1)
);
insert into public.ajustes default values;

create table public.solicitudes (
  id uuid primary key,
  persona_id uuid not null references public.personas (id),
  codeudor_id uuid references public.personas (id),
  zona_id uuid not null references public.zonas (id),
  -- Copia de lo que el cliente llenó y firmó. No cambia aunque después se corrija su ficha.
  datos jsonb not null,
  tipo public.tipo_credito not null,
  capital bigint not null check (capital > 0),
  tasa_diaria numeric(9, 6) not null check (tasa_diaria >= 0),
  -- Solo interés no tiene plazo: dura hasta que abonen todo el capital.
  plazo_dias int check (plazo_dias between 1 and 720),
  frecuencia public.frecuencia not null,
  modalidad public.modalidad not null,
  -- Crédito que se cancela con este, en renovaciones y acuerdos de pago.
  renueva_id uuid,
  firma_ruta text not null,
  firma_sha256 text not null check (firma_sha256 ~ '^[0-9a-f]{64}$'),
  firma_codeudor_ruta text,
  firma_codeudor_sha256 text check (firma_codeudor_sha256 ~ '^[0-9a-f]{64}$'),
  estado public.estado_solicitud not null default 'pendiente',
  motivo_rechazo text,
  -- El fiador se pide siempre; aquí queda por qué gerencia aprobó sin él.
  motivo_sin_fiador text,
  creada_por uuid not null references public.usuarios (id),
  creada_en timestamptz not null default now(),
  decidida_por uuid references public.usuarios (id),
  decidida_en timestamptz,
  check (codeudor_id is distinct from persona_id),
  check (codeudor_id is null or (firma_codeudor_ruta is not null and firma_codeudor_sha256 is not null)),
  check ((tipo = 'solo_interes') = (plazo_dias is null)),
  check (tipo <> 'acuerdo' or (tasa_diaria = 0 and renueva_id is not null))
);

-- El código sigue el consecutivo del Excel; al migrar se ajusta el inicio de la secuencia.
create sequence public.codigo_credito;

create table public.creditos (
  id uuid primary key default gen_random_uuid(),
  codigo bigint not null unique default nextval('public.codigo_credito'),
  solicitud_id uuid unique references public.solicitudes (id),
  -- Una renovación es un crédito nuevo que cancela el anterior; el anterior queda intacto.
  renueva_id uuid unique references public.creditos (id),
  persona_id uuid not null references public.personas (id),
  codeudor_id uuid references public.personas (id),
  zona_id uuid not null references public.zonas (id),
  orden_ruta int not null default 0,
  desembolso date not null,
  -- Lo que el cliente recibió en la mano: el capital menos el saldo que se canceló.
  entregado bigint not null check (entregado >= 0),
  entregado_por uuid references public.usuarios (id),
  -- Cartera perdida o en recuperación: se totaliza aparte del balance.
  en_recuperacion boolean not null default false,
  creado_en timestamptz not null default now()
);
alter table public.solicitudes add foreign key (renueva_id) references public.creditos (id);

create table public.condiciones (
  credito_id uuid primary key references public.creditos (id),
  tipo public.tipo_credito not null,
  capital bigint not null check (capital > 0),
  tasa_diaria numeric(9, 6) not null check (tasa_diaria >= 0),
  plazo_dias int check (plazo_dias > 0),
  frecuencia public.frecuencia not null,
  modalidad public.modalidad not null,
  tasa_ea double precision not null,
  check ((tipo = 'solo_interes') = (plazo_dias is null))
);

-- Los créditos de solo interés no tienen cuotas fijas: su interés se calcula por día.
create table public.cuotas (
  credito_id uuid not null references public.creditos (id),
  numero int not null check (numero > 0),
  vence date not null,
  capital bigint not null check (capital >= 0),
  interes bigint not null check (interes >= 0),
  valor bigint not null check (valor > 0 and valor = capital + interes),
  primary key (credito_id, numero)
);

-- El id lo genera la tablet: reenviar el mismo pago por falta de señal no lo duplica.
create table public.pagos (
  id uuid primary key,
  credito_id uuid not null references public.creditos (id),
  capital bigint not null check (capital >= 0),
  interes bigint not null check (interes >= 0),
  mora bigint not null default 0 check (mora >= 0),
  valor bigint not null check (valor > 0 and valor = capital + interes + mora),
  mora_cobrador bigint not null default 0 check (mora_cobrador between 0 and mora),
  -- Día en que pagó el cliente: cuenta para el interés y el atraso.
  fecha date not null,
  -- Día en cuyo cuadre entra. Es otro si el pago llegó sin señal, con el cuadre ya cerrado.
  fecha_caja date not null check (fecha_caja >= fecha),
  -- Descuento y renovación bajan la deuda, pero no son dinero recibido.
  medio text not null check (medio in ('efectivo', 'transferencia', 'descuento', 'renovacion')),
  nota text not null default '',
  registrado_por uuid not null references public.usuarios (id),
  registrado_en timestamptz not null default now()
);

-- El cobrador registra en la calle y administración confirma que el dinero llegó.
create table public.pago_validaciones (
  pago_id uuid primary key references public.pagos (id),
  validado_por uuid not null references public.usuarios (id),
  validado_en timestamptz not null default now()
);

create table public.pago_anulaciones (
  pago_id uuid primary key references public.pagos (id),
  motivo text not null check (length(trim(motivo)) >= 3),
  anulado_por uuid not null references public.usuarios (id),
  anulado_en timestamptz not null default now()
);

-- Visitas en las que no se recibió dinero.
create table public.visitas (
  id uuid primary key,
  credito_id uuid not null references public.creditos (id),
  fecha date not null,
  resultado text not null check (resultado in ('no_pago', 'no_estaba', 'promesa')),
  nota text not null default '',
  registrada_por uuid not null references public.usuarios (id),
  registrada_en timestamptz not null default now()
);

create table public.cuadres (
  zona_id uuid not null references public.zonas (id),
  fecha date not null,
  recaudo_efectivo bigint not null,
  recaudo_transferencia bigint not null,
  creditos_entregados bigint not null,
  efectivo bigint not null check (efectivo >= 0),
  monedas bigint not null check (monedas >= 0),
  vales bigint not null check (vales >= 0),
  -- Positivo sobra, negativo falta.
  descuadre bigint not null,
  cerrado_por uuid not null references public.usuarios (id),
  cerrado_en timestamptz not null default now(),
  primary key (zona_id, fecha)
);

create table public.movimientos_caja (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  tipo text not null check (tipo in ('entrada', 'salida')),
  categoria text not null default 'general' check (categoria in ('general', 'gasto', 'vale', 'multa')),
  concepto text not null check (concepto <> ''),
  valor bigint not null check (valor > 0),
  empleado_id uuid references public.usuarios (id),
  registrado_por uuid not null references public.usuarios (id),
  registrado_en timestamptz not null default now(),
  check (categoria not in ('vale', 'multa') or empleado_id is not null)
);

create table public.documentos (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas (id),
  credito_id uuid references public.creditos (id),
  tipo text not null check (tipo in ('cedula', 'contrato', 'letra_cambio', 'acuerdo_pago', 'paz_y_salvo', 'huella', 'otro')),
  ruta text,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  ubicacion_fisica text,
  -- De la letra de cambio: número, valor, fecha y lugar de pago, a la orden de quién, interés y ciudad.
  datos jsonb not null default '{}',
  creado_por uuid not null references public.usuarios (id),
  creado_en timestamptz not null default now(),
  check (ruta is not null or ubicacion_fisica is not null)
);

-- Permiso del cliente para usar sus datos. La biometría se autoriza aparte.
create table public.autorizaciones (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas (id),
  solicitud_id uuid references public.solicitudes (id),
  tipo text not null check (tipo in ('datos', 'biometria')),
  version_texto text not null check (version_texto <> ''),
  registrada_por uuid not null references public.usuarios (id),
  registrada_en timestamptz not null default now()
);

-- Créditos viejos del Excel que solo conservan el resumen, sin pagos uno por uno.
-- Se guardan como estaban: la cédula puede faltar o venir mal, y el código repetirse.
create table public.creditos_historicos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null,
  persona_id uuid references public.personas (id),
  cedula_original text not null default '',
  nombre_original text not null,
  zona_original text not null default '',
  capital bigint check (capital >= 0),
  total bigint check (total >= 0),
  plazo_dias int,
  forma_pago_original text not null default '',
  inicio date,
  fin date,
  fuente text not null,
  importado_en timestamptz not null default now(),
  -- Los datos de la fila original que no tienen columna propia.
  otros jsonb not null default '{}'
);

create table public.auditoria (
  id bigint generated always as identity primary key,
  en timestamptz not null default now(),
  usuario_id uuid,
  tabla text not null,
  accion text not null,
  antes jsonb,
  despues jsonb
);

create index on public.usuario_zona (zona_id);
create index on public.solicitudes (zona_id, estado);
create index on public.solicitudes (persona_id);
create index on public.solicitudes (codeudor_id);
create index on public.creditos (zona_id, orden_ruta);
create index on public.creditos (persona_id);
create index on public.creditos (codeudor_id);
create index on public.cuotas (vence);
create index on public.pagos (credito_id);
create index on public.pagos (fecha_caja);
create index on public.creditos_historicos (persona_id);
create index on public.creditos_historicos (codigo);
create index on public.visitas (credito_id, fecha);
create index on public.movimientos_caja (fecha);
create index on public.documentos (persona_id);
create index on public.documentos (credito_id);
create index on public.autorizaciones (persona_id);
create index on public.auditoria (tabla, en);

-- Topes de diciembre de 2026: 1,5 veces el interés bancario corriente certificado.
insert into public.topes_tasa (modalidad, desde, hasta, tope, fuente) values
  ('consumo', '2026-12-01', '2026-12-31', 0.2927, 'Resolución 1908 de 2026'),
  ('bajo_monto', '2026-12-01', '2026-12-31', 0.7319, 'Resolución 1908 de 2026'),
  ('productivo_urbano', '2026-12-01', '2026-12-31', 0.6467, 'Resolución 1908 de 2026'),
  ('popular_urbano', '2026-12-01', '2026-12-31', 0.9191, 'Resolución 1908 de 2026');
