-- Tablas de PrestaExpress. El dinero va en pesos enteros (bigint).

create type public.rol as enum ('gerencia', 'administracion', 'supervisor', 'cobrador');
create type public.frecuencia as enum ('diario', 'semanal', 'quincenal', 'mensual');
create type public.modalidad as enum ('consumo', 'bajo_monto', 'productivo_urbano', 'popular_urbano');
create type public.estado_solicitud as enum ('pendiente', 'rechazada', 'entregada');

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

create table public.solicitudes (
  id uuid primary key,
  persona_id uuid not null references public.personas (id),
  codeudor_id uuid references public.personas (id),
  zona_id uuid not null references public.zonas (id),
  -- Copia de lo que el cliente llenó y firmó. No cambia aunque después se corrija su ficha.
  datos jsonb not null,
  capital bigint not null check (capital > 0),
  tasa_diaria numeric(9, 6) not null check (tasa_diaria >= 0),
  plazo_dias int not null check (plazo_dias between 1 and 720),
  frecuencia public.frecuencia not null,
  modalidad public.modalidad not null,
  firma_ruta text not null,
  firma_sha256 text not null check (firma_sha256 ~ '^[0-9a-f]{64}$'),
  estado public.estado_solicitud not null default 'pendiente',
  motivo_rechazo text,
  creada_por uuid not null references public.usuarios (id),
  creada_en timestamptz not null default now(),
  decidida_por uuid references public.usuarios (id),
  decidida_en timestamptz,
  check (codeudor_id is distinct from persona_id)
);

-- El código sigue el consecutivo del Excel; al migrar se ajusta el inicio de la secuencia.
create sequence public.codigo_credito;

create table public.creditos (
  id uuid primary key default gen_random_uuid(),
  codigo bigint not null unique default nextval('public.codigo_credito'),
  solicitud_id uuid unique references public.solicitudes (id),
  persona_id uuid not null references public.personas (id),
  codeudor_id uuid references public.personas (id),
  zona_id uuid not null references public.zonas (id),
  orden_ruta int not null default 0,
  desembolso date not null,
  entregado_por uuid references public.usuarios (id),
  creado_en timestamptz not null default now()
);

-- Cada refinanciación agrega una versión; las anteriores se conservan.
create table public.credito_condiciones (
  id uuid primary key default gen_random_uuid(),
  credito_id uuid not null references public.creditos (id),
  version int not null check (version > 0),
  capital bigint not null check (capital > 0),
  tasa_diaria numeric(9, 6) not null check (tasa_diaria >= 0),
  plazo_dias int not null check (plazo_dias > 0),
  frecuencia public.frecuencia not null,
  modalidad public.modalidad not null,
  cargos bigint not null check (cargos >= 0),
  total bigint not null check (total = capital + cargos),
  tasa_ea double precision not null,
  creada_en timestamptz not null default now(),
  unique (credito_id, version)
);

create table public.cuotas (
  condicion_id uuid not null references public.credito_condiciones (id),
  numero int not null check (numero > 0),
  vence date not null,
  valor bigint not null check (valor > 0),
  primary key (condicion_id, numero)
);

-- El id lo genera la tablet: reenviar el mismo pago por falta de señal no lo duplica.
create table public.pagos (
  id uuid primary key,
  credito_id uuid not null references public.creditos (id),
  valor bigint not null check (valor > 0),
  fecha date not null,
  medio text not null default 'efectivo' check (medio in ('efectivo', 'transferencia')),
  registrado_por uuid not null references public.usuarios (id),
  registrado_en timestamptz not null default now()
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
  concepto text not null check (concepto <> ''),
  valor bigint not null check (valor > 0),
  registrado_por uuid not null references public.usuarios (id),
  registrado_en timestamptz not null default now()
);

create table public.documentos (
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas (id),
  credito_id uuid references public.creditos (id),
  tipo text not null check (tipo in ('cedula', 'contrato', 'letra_cambio', 'acuerdo_pago', 'paz_y_salvo', 'huella', 'otro')),
  ruta text,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  ubicacion_fisica text,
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
create index on public.pagos (fecha);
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
