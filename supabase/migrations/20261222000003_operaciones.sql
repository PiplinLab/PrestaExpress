-- Operaciones del negocio. Cada una revisa permisos y se guarda completa o no se guarda.
-- Los errores con código P0001 están escritos para mostrarse tal cual en pantalla.

create function privado.exigir_rol(variadic roles public.rol[]) returns void
language plpgsql stable set search_path = '' as $$
begin
  if privado.mi_rol() is null or not privado.mi_rol() = any (roles) then
    raise exception 'No tienes permiso para hacer esto' using errcode = 'insufficient_privilege';
  end if;
end $$;

create function privado.exigir_zona(p_zona uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_zona is null or p_zona not in (select privado.mis_zonas()) then
    raise exception 'No tienes permiso en esta zona' using errcode = 'insufficient_privilege';
  end if;
end $$;

-- Pagos, anulaciones y cierres de la misma zona y día hacen fila, para que
-- nada entre a un cuadre mientras se está cerrando.
create function privado.exigir_dia_abierto(p_zona uuid, p_fecha date) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_zona::text || p_fecha::text, 0));
  if exists (select 1 from public.cuadres where zona_id = p_zona and fecha = p_fecha) then
    raise exception 'El cuadre de esta zona ya se cerró para el %', to_char(p_fecha, 'DD/MM/YYYY');
  end if;
end $$;

-- Mismo cálculo que src/dominio/credito.ts; las pruebas comparan los dos.
create function privado.plan_cuotas(
  p_capital bigint, p_tasa numeric, p_plazo int, p_frecuencia public.frecuencia, p_desembolso date
) returns table (numero int, vence date, valor bigint)
language plpgsql immutable set search_path = '' as $$
declare
  dias int := case p_frecuencia when 'diario' then 1 when 'semanal' then 7 when 'quincenal' then 15 else 30 end;
  falta bigint := p_capital + round(p_capital * p_tasa * p_plazo);
  cantidad int := ceil(p_plazo::numeric / dias);
  cuota bigint := least(falta, ceil(falta::numeric / cantidad / 100) * 100);
begin
  numero := 1;
  while falta > 0 loop
    valor := case when numero = cantidad then falta else least(cuota, falta) end;
    vence := p_desembolso + least(numero * dias, p_plazo);
    return next;
    falta := falta - valor;
    numero := numero + 1;
  end loop;
end $$;

create function privado.tasa_ea(
  p_capital bigint, p_tasa numeric, p_plazo int, p_frecuencia public.frecuencia
) returns double precision
language plpgsql immutable set search_path = '' as $$
declare
  dias int[]; valores double precision[];
  bajo double precision := 0; alto double precision := 1; medio double precision; vp double precision;
begin
  select array_agg(q.vence - date '2000-01-01'), array_agg(q.valor::double precision) into dias, valores
  from privado.plan_cuotas(p_capital, p_tasa, p_plazo, p_frecuencia, '2000-01-01') q;
  if (select sum(v) from unnest(valores) v) <= p_capital then return 0; end if;
  loop
    select sum(v / power(1 + alto, d)) into vp from unnest(dias, valores) u (d, v);
    exit when vp <= p_capital;
    alto := alto * 2;
  end loop;
  for i in 1..60 loop
    medio := (bajo + alto) / 2;
    select sum(v / power(1 + medio, d)) into vp from unnest(dias, valores) u (d, v);
    if vp > p_capital then bajo := medio; else alto := medio; end if;
  end loop;
  return power(1 + (bajo + alto) / 2, 365) - 1;
end $$;

-- Guarda la ficha si la cédula es nueva. Si ya existe no la cambia: la
-- diferencia queda en la solicitud para que administración la revise.
create function privado.persona_por_cedula(p jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.personas (cedula, nombre, telefono, direccion, ocupacion)
  values (p ->> 'cedula', trim(p ->> 'nombre'), coalesce(p ->> 'telefono', ''), coalesce(p ->> 'direccion', ''), coalesce(p ->> 'ocupacion', ''))
  on conflict (cedula) do nothing;
  select id into v_id from public.personas where cedula = p ->> 'cedula';
  return v_id;
end $$;

-- p_datos: {"cliente": {cedula, nombre, ...}, "codeudor": {...} opcional, y lo demás del formato}
create function public.crear_solicitud(
  p_id uuid, p_zona uuid, p_datos jsonb, p_capital bigint, p_tasa_diaria numeric, p_plazo_dias int,
  p_frecuencia public.frecuencia, p_modalidad public.modalidad,
  p_firma_ruta text, p_firma_sha256 text, p_version_autorizacion text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_persona uuid; v_codeudor uuid;
begin
  perform privado.exigir_zona(p_zona);
  if exists (select 1 from public.solicitudes where id = p_id and creada_por = auth.uid()) then return p_id; end if;
  if p_firma_ruta is null or not starts_with(p_firma_ruta, p_zona::text || '/' || p_id::text || '/') then
    raise exception 'Falta la firma del cliente';
  end if;
  if coalesce(p_version_autorizacion, '') = '' then
    raise exception 'El cliente debe autorizar el uso de sus datos';
  end if;

  v_persona := privado.persona_por_cedula(p_datos -> 'cliente');
  if jsonb_typeof(p_datos -> 'codeudor') = 'object' then
    v_codeudor := privado.persona_por_cedula(p_datos -> 'codeudor');
  end if;
  insert into public.solicitudes (id, persona_id, codeudor_id, zona_id, datos, capital, tasa_diaria, plazo_dias,
    frecuencia, modalidad, firma_ruta, firma_sha256, creada_por)
  values (p_id, v_persona, v_codeudor, p_zona, p_datos, p_capital, p_tasa_diaria, p_plazo_dias,
    p_frecuencia, p_modalidad, p_firma_ruta, p_firma_sha256, auth.uid());
  insert into public.autorizaciones (persona_id, solicitud_id, tipo, version_texto, registrada_por)
  values (v_persona, p_id, 'datos', p_version_autorizacion, auth.uid());
  return p_id;
end $$;

create function public.rechazar_solicitud(p_solicitud uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe el motivo del rechazo'; end if;
  update public.solicitudes
  set estado = 'rechazada', motivo_rechazo = trim(p_motivo), decidida_por = auth.uid(), decidida_en = now()
  where id = p_solicitud and estado = 'pendiente';
  if not found then raise exception 'La solicitud no existe o ya se decidió'; end if;
end $$;

-- Aprueba y entrega: crea el crédito, sus condiciones y sus cuotas.
create function public.entregar_credito(p_solicitud uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.solicitudes; v_credito uuid; v_condicion uuid; v_total bigint; v_ea double precision; v_tope numeric;
  v_hoy date := privado.hoy();
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'pendiente' then raise exception 'La solicitud no existe o ya se decidió'; end if;
  perform privado.exigir_dia_abierto(s.zona_id, v_hoy);

  select tope into v_tope from public.topes_tasa
  where modalidad = s.modalidad and v_hoy between desde and hasta order by desde desc limit 1;
  if v_tope is null then raise exception 'Falta registrar el tope de usura vigente para esta modalidad'; end if;
  v_ea := privado.tasa_ea(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia);
  if v_ea > v_tope then
    raise exception 'La tasa efectiva anual (% %%) supera el tope de usura (% %%)',
      round((v_ea * 100)::numeric, 2), round(v_tope * 100, 2);
  end if;

  insert into public.creditos (solicitud_id, persona_id, codeudor_id, zona_id, orden_ruta, desembolso, entregado_por)
  values (s.id, s.persona_id, s.codeudor_id, s.zona_id,
    (select coalesce(max(orden_ruta), 0) + 1 from public.creditos where zona_id = s.zona_id), v_hoy, auth.uid())
  returning id into v_credito;

  select sum(valor) into v_total
  from privado.plan_cuotas(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, v_hoy);
  insert into public.credito_condiciones (credito_id, version, capital, tasa_diaria, plazo_dias, frecuencia, modalidad, cargos, total, tasa_ea)
  values (v_credito, 1, s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, s.modalidad, v_total - s.capital, v_total, v_ea)
  returning id into v_condicion;
  insert into public.cuotas (condicion_id, numero, vence, valor)
  select v_condicion, numero, vence, valor
  from privado.plan_cuotas(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, v_hoy);

  update public.solicitudes set estado = 'entregada', decidida_por = auth.uid(), decidida_en = now() where id = s.id;
  return v_credito;
end $$;

-- Un vistazo por crédito. Respeta los permisos de quien consulta.
create view public.saldos with (security_invoker = true) as
select
  c.id as credito_id, k.id as condicion_id, k.total, coalesce(p.pagado, 0)::bigint as pagado,
  (k.total - coalesce(p.pagado, 0))::bigint as saldo,
  greatest(0, coalesce(v.vencido, 0) - coalesce(p.pagado, 0))::bigint as atrasado
from public.creditos c
join lateral (
  select * from public.credito_condiciones x where x.credito_id = c.id order by x.version desc limit 1
) k on true
left join lateral (
  select sum(g.valor) as pagado from public.pagos g
  where g.credito_id = c.id and not exists (select 1 from public.pago_anulaciones a where a.pago_id = g.id)
) p on true
left join lateral (
  select sum(q.valor) as vencido from public.cuotas q
  where q.condicion_id = k.id and q.vence < (now() at time zone 'America/Bogota')::date
) v on true;
revoke all on public.saldos from anon, authenticated;
grant select on public.saldos to authenticated;

create function privado.exigir_fecha_reciente(p_fecha date) returns void
language plpgsql stable set search_path = '' as $$
begin
  -- Margen para lo que se registró sin señal y se envía después.
  if p_fecha is null or p_fecha > privado.hoy() or p_fecha < privado.hoy() - 7 then
    raise exception 'La fecha debe ser de los últimos 7 días';
  end if;
end $$;

create function public.registrar_pago(p_id uuid, p_credito uuid, p_valor bigint, p_fecha date, p_medio text default 'efectivo')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_zona uuid; v_saldo bigint; previo public.pagos;
begin
  select zona_id into v_zona from public.creditos where id = p_credito for update;
  perform privado.exigir_zona(v_zona);

  select * into previo from public.pagos where id = p_id;
  if previo.id is not null then
    if (previo.credito_id, previo.valor, previo.fecha, previo.medio) is distinct from (p_credito, p_valor, p_fecha, p_medio) then
      raise exception 'Ese pago ya se registró con otros datos';
    end if;
    return p_id;
  end if;

  perform privado.exigir_fecha_reciente(p_fecha);
  perform privado.exigir_dia_abierto(v_zona, p_fecha);
  select saldo into v_saldo from public.saldos where credito_id = p_credito;
  if p_valor > v_saldo then raise exception 'El pago supera el saldo del crédito'; end if;
  insert into public.pagos (id, credito_id, valor, fecha, medio, registrado_por)
  values (p_id, p_credito, p_valor, p_fecha, p_medio, auth.uid());
  return p_id;
end $$;

create function public.anular_pago(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_zona uuid; v_fecha date;
begin
  perform privado.exigir_rol('gerencia', 'administracion', 'supervisor');
  select c.zona_id, p.fecha into v_zona, v_fecha
  from public.pagos p join public.creditos c on c.id = p.credito_id where p.id = p_pago;
  perform privado.exigir_zona(v_zona);
  perform privado.exigir_dia_abierto(v_zona, v_fecha);
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe el motivo de la anulación'; end if;
  if exists (select 1 from public.pago_anulaciones where pago_id = p_pago) then raise exception 'Ese pago ya estaba anulado'; end if;
  insert into public.pago_anulaciones (pago_id, motivo, anulado_por) values (p_pago, trim(p_motivo), auth.uid());
end $$;

create function public.registrar_visita(p_id uuid, p_credito uuid, p_fecha date, p_resultado text, p_nota text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_zona((select zona_id from public.creditos where id = p_credito));
  if exists (select 1 from public.visitas where id = p_id and credito_id = p_credito) then return p_id; end if;
  perform privado.exigir_fecha_reciente(p_fecha);
  insert into public.visitas (id, credito_id, fecha, resultado, nota, registrada_por)
  values (p_id, p_credito, p_fecha, p_resultado, p_nota, auth.uid());
  return p_id;
end $$;

-- Lo que entregó el cobrador (efectivo, monedas, vales y créditos dados en la
-- ruta) contra lo que recibió en efectivo.
create function public.cerrar_cuadre(p_zona uuid, p_fecha date, p_efectivo bigint, p_monedas bigint, p_vales bigint)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_efectivo bigint; v_transferencia bigint; v_creditos bigint; v_descuadre bigint;
begin
  perform privado.exigir_rol('gerencia', 'administracion', 'supervisor');
  perform privado.exigir_zona(p_zona);
  if p_fecha is null or p_fecha > privado.hoy() then raise exception 'No se puede cerrar un día que no ha llegado'; end if;
  perform privado.exigir_dia_abierto(p_zona, p_fecha);

  select coalesce(sum(p.valor) filter (where p.medio = 'efectivo'), 0), coalesce(sum(p.valor) filter (where p.medio = 'transferencia'), 0)
  into v_efectivo, v_transferencia
  from public.pagos p join public.creditos c on c.id = p.credito_id
  where c.zona_id = p_zona and p.fecha = p_fecha
    and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id);
  select coalesce(sum(k.capital), 0) into v_creditos
  from public.creditos c join public.credito_condiciones k on k.credito_id = c.id and k.version = 1
  where c.zona_id = p_zona and c.desembolso = p_fecha;

  v_descuadre := p_efectivo + p_monedas + p_vales + v_creditos - v_efectivo;
  insert into public.cuadres (zona_id, fecha, recaudo_efectivo, recaudo_transferencia, creditos_entregados, efectivo, monedas, vales, descuadre, cerrado_por)
  values (p_zona, p_fecha, v_efectivo, v_transferencia, v_creditos, p_efectivo, p_monedas, p_vales, v_descuadre, auth.uid());
  return v_descuadre;
end $$;

create function public.registrar_movimiento_caja(p_fecha date, p_tipo text, p_concepto text, p_valor bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  insert into public.movimientos_caja (fecha, tipo, concepto, valor, registrado_por)
  values (p_fecha, p_tipo, trim(p_concepto), p_valor, auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- Por defecto Postgres deja que cualquiera ejecute las funciones nuevas.
revoke execute on all functions in schema public, privado from public, anon, authenticated;
grant execute on function privado.mi_rol(), privado.mis_zonas(), privado.mis_personas(), privado.mis_creditos() to authenticated;
grant execute on function
  public.crear_solicitud(uuid, uuid, jsonb, bigint, numeric, int, public.frecuencia, public.modalidad, text, text, text),
  public.rechazar_solicitud(uuid, text), public.entregar_credito(uuid),
  public.registrar_pago(uuid, uuid, bigint, date, text), public.anular_pago(uuid, text),
  public.registrar_visita(uuid, uuid, date, text, text),
  public.cerrar_cuadre(uuid, date, bigint, bigint, bigint),
  public.registrar_movimiento_caja(date, text, text, bigint)
to authenticated;
