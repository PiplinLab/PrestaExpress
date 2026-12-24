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

create function privado.exigir_motivo(p_motivo text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe el motivo'; end if;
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

-- Día de caja de un pago. Si el cuadre de ese día ya se cerró, el dinero entra al
-- de hoy, y si el de hoy también está cerrado, al de mañana. Así un pago tomado
-- sin señal nunca se pierde ni cambia un cuadre cerrado.
create function privado.dia_de_caja(p_zona uuid, p_fecha date) returns date
language plpgsql set search_path = '' as $$
declare v_dia date;
begin
  for v_dia in select distinct d from unnest(array[p_fecha, privado.hoy(), privado.hoy() + 1]) d order by d loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_zona::text || v_dia::text, 0));
    if not exists (select 1 from public.cuadres where zona_id = p_zona and fecha = v_dia) then return v_dia; end if;
  end loop;
  raise exception 'No hay un cuadre abierto para recibir este pago';
end $$;

---------------------------------------------------------------- cálculo

create function privado.dias(p_frecuencia public.frecuencia) returns int
language sql immutable set search_path = '' as $$
  select case p_frecuencia when 'diario' then 1 when 'semanal' then 7 when 'quincenal' then 15 else 30 end
$$;

-- Mismo cálculo que src/dominio/credito.ts; las pruebas comparan los dos.
-- El interés se reparte en proporción al valor de cada cuota y suma exacto.
create function privado.plan_cuotas(
  p_capital bigint, p_tasa numeric, p_plazo int, p_frecuencia public.frecuencia, p_desembolso date
) returns table (numero int, vence date, capital bigint, interes bigint, valor bigint)
language plpgsql immutable set search_path = '' as $$
declare
  dias int := privado.dias(p_frecuencia);
  cargos bigint := round(p_capital * p_tasa * p_plazo);
  total bigint := p_capital + cargos;
  cantidad int := ceil(p_plazo::numeric / dias);
  cuota bigint := least(total, ceil(total::numeric / cantidad / 100) * 100);
  falta bigint := total;
  interes_previo bigint := 0;
begin
  numero := 1;
  while falta > 0 loop
    valor := case when numero = cantidad then falta else least(cuota, falta) end;
    vence := p_desembolso + least(numero * dias, p_plazo);
    falta := falta - valor;
    interes := round((total - falta)::numeric * cargos / total) - interes_previo;
    interes_previo := interes_previo + interes;
    capital := valor - interes;
    return next;
    numero := numero + 1;
  end loop;
end $$;

create function privado.tasa_ea(
  p_tipo public.tipo_credito, p_capital bigint, p_tasa numeric, p_plazo int, p_frecuencia public.frecuencia
) returns double precision
language plpgsql immutable set search_path = '' as $$
declare
  dias int[]; valores double precision[];
  bajo double precision := 0; alto double precision := 1; medio double precision; vp double precision;
begin
  if p_tipo = 'solo_interes' then
    return power(1 + (p_tasa * privado.dias(p_frecuencia))::double precision, 365.0 / privado.dias(p_frecuencia)) - 1;
  end if;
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

create function privado.tope_vigente(p_modalidad public.modalidad, p_fecha date) returns numeric
language plpgsql stable set search_path = '' as $$
declare v_tope numeric;
begin
  select tope into v_tope from public.topes_tasa
  where modalidad = p_modalidad and p_fecha between desde and hasta order by desde desc limit 1;
  if v_tope is null then raise exception 'Falta registrar el tope de usura vigente para esta modalidad'; end if;
  return v_tope;
end $$;

-- Interés de un crédito de solo interés hasta una fecha: corre cada día sobre
-- el capital que se debe ese día.
create function privado.interes_causado(p_credito uuid, p_fecha date) returns bigint
language sql stable security definer set search_path = '' as $$
  select round(k.tasa_diaria * (
    k.capital * greatest(0, p_fecha - c.desembolso)
    - coalesce((select sum(p.capital * (p_fecha - p.fecha)) from public.pagos p
        where p.credito_id = c.id and p.fecha < p_fecha
          and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id)), 0)
  ))::bigint
  from public.creditos c join public.condiciones k on k.credito_id = c.id where c.id = p_credito
$$;

-- Todo lo que se sabe de la deuda en una fecha. Una cuota se atrasa el día después de vencer.
create function privado.situacion(p_credito uuid, p_fecha date)
returns table (capital_pagado bigint, interes_pagado bigint, saldo_capital bigint, saldo_interes bigint, atrasado bigint, dias_mora int)
language plpgsql stable security definer set search_path = '' as $$
declare k public.condiciones; v_desembolso date; v_dias int; v_vence date; v_interes_plan bigint;
begin
  select * into k from public.condiciones where credito_id = p_credito;
  select desembolso into v_desembolso from public.creditos where id = p_credito;
  select coalesce(sum(p.capital), 0), coalesce(sum(p.interes), 0) into capital_pagado, interes_pagado
  from public.pagos p where p.credito_id = p_credito
    and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id);
  saldo_capital := k.capital - capital_pagado;

  if k.tipo = 'solo_interes' then
    v_dias := privado.dias(k.frecuencia);
    saldo_interes := greatest(0, privado.interes_causado(p_credito, p_fecha) - interes_pagado);
    -- Último corte que ya pasó.
    atrasado := greatest(0, privado.interes_causado(
      p_credito, v_desembolso + greatest(0, (p_fecha - 1 - v_desembolso) / v_dias) * v_dias) - interes_pagado);
    if atrasado > 0 then
      select v_desembolso + n * v_dias into v_vence
      from generate_series(1, (p_fecha - 1 - v_desembolso) / v_dias) n
      where privado.interes_causado(p_credito, v_desembolso + n * v_dias) > interes_pagado
      order by n limit 1;
    end if;
  else
    select coalesce(sum(q.interes), 0), greatest(0, coalesce(sum(q.valor) filter (where q.vence < p_fecha), 0) - capital_pagado - interes_pagado)
    into v_interes_plan, atrasado from public.cuotas q where q.credito_id = p_credito;
    saldo_interes := v_interes_plan - interes_pagado;
    if atrasado > 0 then
      select x.vence into v_vence
      from (select q.vence, q.numero, sum(q.valor) over (order by q.numero) as hasta from public.cuotas q where q.credito_id = p_credito) x
      where x.hasta > capital_pagado + interes_pagado order by x.numero limit 1;
    end if;
  end if;
  dias_mora := coalesce(p_fecha - v_vence, 0);
  return next;
end $$;

---------------------------------------------------------------- solicitud y entrega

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

-- p_datos: {"cliente": {cedula, nombre, ...}, "codeudor": {...} opcional, y lo demás del formato}.
-- En renovaciones y acuerdos (p_renueva) el cliente y el codeudor salen del crédito
-- anterior, así que p_datos puede traer solo lo que cambió.
create function public.crear_solicitud(
  p_id uuid, p_zona uuid, p_datos jsonb, p_tipo public.tipo_credito, p_capital bigint, p_tasa_diaria numeric,
  p_plazo_dias int, p_frecuencia public.frecuencia, p_modalidad public.modalidad,
  p_firma_ruta text, p_firma_sha256 text, p_version_autorizacion text, p_renueva uuid default null,
  p_firma_codeudor_ruta text default null, p_firma_codeudor_sha256 text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_persona uuid; v_codeudor uuid; anterior public.creditos;
begin
  perform privado.exigir_zona(p_zona);
  if exists (select 1 from public.solicitudes where id = p_id and creada_por = auth.uid()) then return p_id; end if;
  if p_firma_ruta is null or not starts_with(p_firma_ruta, p_zona::text || '/' || p_id::text || '/') then
    raise exception 'Falta la firma del cliente';
  end if;
  if coalesce(p_version_autorizacion, '') = '' then
    raise exception 'El cliente debe autorizar el uso de sus datos';
  end if;

  if p_renueva is not null then
    select * into anterior from public.creditos where id = p_renueva and zona_id = p_zona;
    if anterior.id is null then raise exception 'El crédito que se renueva no es de esta zona'; end if;
    v_persona := anterior.persona_id;
    v_codeudor := anterior.codeudor_id;
  else
    v_persona := privado.persona_por_cedula(p_datos -> 'cliente');
  end if;
  if jsonb_typeof(p_datos -> 'codeudor') = 'object' then
    v_codeudor := privado.persona_por_cedula(p_datos -> 'codeudor');
  end if;
  if v_codeudor = v_persona then raise exception 'El codeudor no puede ser el mismo cliente'; end if;
  if v_codeudor is not null and not coalesce(starts_with(p_firma_codeudor_ruta, p_zona::text || '/' || p_id::text || '/'), false) then
    raise exception 'Falta la firma del codeudor';
  end if;

  insert into public.solicitudes (id, persona_id, codeudor_id, zona_id, datos, tipo, capital, tasa_diaria, plazo_dias,
    frecuencia, modalidad, renueva_id, firma_ruta, firma_sha256,
    firma_codeudor_ruta, firma_codeudor_sha256, creada_por)
  values (p_id, v_persona, v_codeudor, p_zona, p_datos, p_tipo, p_capital, p_tasa_diaria, p_plazo_dias,
    p_frecuencia, p_modalidad, p_renueva, p_firma_ruta, p_firma_sha256,
    p_firma_codeudor_ruta, p_firma_codeudor_sha256, auth.uid());
  -- Cada uno firma la autorización de sus propios datos.
  insert into public.autorizaciones (persona_id, solicitud_id, tipo, version_texto, registrada_por)
  select x, p_id, 'datos', p_version_autorizacion, auth.uid()
  from unnest(array[v_persona, v_codeudor]) x where x is not null;
  return p_id;
end $$;

create function privado.exigir_tasa_legal(s public.solicitudes) returns double precision
language plpgsql stable set search_path = '' as $$
declare
  v_tope numeric := privado.tope_vigente(s.modalidad, privado.hoy());
  v_ea double precision := privado.tasa_ea(s.tipo, s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia);
begin
  if v_ea > v_tope then
    raise exception 'La tasa efectiva anual (% %%) supera el tope de usura (% %%)',
      round((v_ea * 100)::numeric, 2), round(v_tope * 100, 2);
  end if;
  return v_ea;
end $$;

create function public.aprobar_solicitud(p_solicitud uuid, p_motivo_sin_fiador text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  perform privado.exigir_rol('gerencia');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'pendiente' then raise exception 'La solicitud no existe o ya se decidió'; end if;
  if s.codeudor_id is null and length(trim(coalesce(p_motivo_sin_fiador, ''))) < 3 then
    raise exception 'Falta el fiador. Para aprobar sin él, escribe el motivo';
  end if;
  perform privado.exigir_tasa_legal(s);
  update public.solicitudes set estado = 'aprobada', decidida_por = auth.uid(), decidida_en = now(),
    motivo_sin_fiador = case when s.codeudor_id is null then trim(p_motivo_sin_fiador) end
  where id = s.id;
end $$;

create function public.rechazar_solicitud(p_solicitud uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia');
  perform privado.exigir_motivo(p_motivo);
  update public.solicitudes
  set estado = 'rechazada', motivo_rechazo = trim(p_motivo), decidida_por = auth.uid(), decidida_en = now()
  where id = p_solicitud and estado in ('pendiente', 'aprobada');
  if not found then raise exception 'La solicitud no existe o ya se decidió'; end if;
end $$;

-- Reparte un valor entre mora, interés y capital, y lo guarda. Cada cuota
-- cubre primero su interés y luego su capital, de la más antigua a la más nueva.
create function privado.guardar_pago(
  p_id uuid, p_credito uuid, p_valor bigint, p_mora bigint, p_fecha date, p_fecha_caja date, p_medio text, p_nota text
) returns void
language plpgsql set search_path = '' as $$
declare s record; k public.condiciones; a public.ajustes; v_abono bigint := p_valor - p_mora; v_cubierto bigint; v_interes bigint; v_maxima bigint;
begin
  if p_valor is null or p_mora is null or p_valor <= 0 or p_mora < 0 or v_abono < 0 then raise exception 'Revisa el valor del pago'; end if;
  select * into s from privado.situacion(p_credito, p_fecha);
  select * into k from public.condiciones where credito_id = p_credito;
  if v_abono > s.saldo_capital + s.saldo_interes then raise exception 'El pago supera el saldo del crédito'; end if;

  select * into a from public.ajustes;
  if p_mora > 0 then
    if not a.mora_activa then raise exception 'El cobro de mora está desactivado'; end if;
    -- El interés de mora tampoco puede pasar del tope de usura.
    v_maxima := floor(s.atrasado * (power(1 + privado.tope_vigente(k.modalidad, p_fecha), s.dias_mora / 365.0) - 1));
    if p_mora > v_maxima then raise exception 'La mora máxima legal para este atraso es $%', v_maxima; end if;
  end if;

  if k.tipo = 'solo_interes' then
    v_interes := least(v_abono, s.saldo_interes);
  else
    v_cubierto := s.capital_pagado + s.interes_pagado + v_abono;
    select sum(least(x.interes, greatest(0, v_cubierto - x.antes))) into v_interes
    from (select q.interes, sum(q.valor) over (order by q.numero) - q.valor as antes from public.cuotas q where q.credito_id = p_credito) x;
    v_interes := least(v_abono, greatest(0, v_interes - s.interes_pagado));
  end if;
  insert into public.pagos (id, credito_id, capital, interes, mora, mora_cobrador, valor, fecha, fecha_caja, medio, nota, registrado_por)
  values (p_id, p_credito, v_abono - v_interes, v_interes, p_mora, floor(p_mora * a.mora_parte_cobrador), p_valor, p_fecha, p_fecha_caja, p_medio, coalesce(trim(p_nota), ''), auth.uid());
end $$;

-- Entrega el dinero de una solicitud aprobada. En una renovación cancela el
-- crédito anterior y entrega solo la diferencia.
create function public.entregar_credito(p_solicitud uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.solicitudes; v_credito uuid; v_ea double precision; v_hoy date := privado.hoy();
  deuda record; v_saldo bigint := 0; v_capital_anterior bigint;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'aprobada' then raise exception 'La solicitud no está aprobada o ya se entregó'; end if;
  v_ea := privado.exigir_tasa_legal(s);

  if s.renueva_id is not null then
    perform 1 from public.creditos where id = s.renueva_id for update;
    perform privado.exigir_dia_abierto(s.zona_id, v_hoy);
    select * into deuda from privado.situacion(s.renueva_id, v_hoy);
    v_saldo := deuda.saldo_capital + deuda.saldo_interes;
    if v_saldo <= 0 then raise exception 'El crédito anterior ya está pagado. Haz una solicitud nueva'; end if;
    if s.tipo = 'acuerdo' then
      if s.capital <> v_saldo then raise exception 'El saldo cambió. El acuerdo debe hacerse por $%', v_saldo; end if;
    else
      select capital into v_capital_anterior from public.condiciones where credito_id = s.renueva_id;
      if v_saldo >= v_capital_anterior then raise exception 'Solo se renueva cuando el saldo es menor al monto prestado'; end if;
      if s.capital <= v_saldo then raise exception 'El monto nuevo debe ser mayor que el saldo de $%', v_saldo; end if;
    end if;
    perform privado.guardar_pago(gen_random_uuid(), s.renueva_id, v_saldo, 0, v_hoy, v_hoy, 'renovacion', '');
  else
    perform privado.exigir_dia_abierto(s.zona_id, v_hoy);
  end if;

  insert into public.creditos (solicitud_id, renueva_id, persona_id, codeudor_id, zona_id, orden_ruta, desembolso, entregado, entregado_por)
  values (s.id, s.renueva_id, s.persona_id, s.codeudor_id, s.zona_id,
    coalesce((select orden_ruta from public.creditos where id = s.renueva_id),
      (select coalesce(max(orden_ruta), 0) + 1 from public.creditos where zona_id = s.zona_id)),
    v_hoy, s.capital - v_saldo, auth.uid())
  returning id into v_credito;
  insert into public.condiciones (credito_id, tipo, capital, tasa_diaria, plazo_dias, frecuencia, modalidad, tasa_ea)
  values (v_credito, s.tipo, s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, s.modalidad, v_ea);
  if s.tipo <> 'solo_interes' then
    insert into public.cuotas (credito_id, numero, vence, capital, interes, valor)
    select v_credito, q.numero, q.vence, q.capital, q.interes, q.valor
    from privado.plan_cuotas(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, v_hoy) q;
  end if;
  update public.solicitudes set estado = 'entregada' where id = s.id;
  return v_credito;
end $$;

---------------------------------------------------------------- pagos y cobro

create function privado.exigir_fecha_reciente(p_fecha date) returns void
language plpgsql stable set search_path = '' as $$
begin
  -- Margen para lo que se registró sin señal y se envía después.
  if p_fecha is null or p_fecha > privado.hoy() or p_fecha < privado.hoy() - 7 then
    raise exception 'La fecha debe ser de los últimos 7 días';
  end if;
end $$;

-- p_valor es todo lo que entregó el cliente; p_mora, la parte que es mora.
create function public.registrar_pago(
  p_id uuid, p_credito uuid, p_valor bigint, p_fecha date, p_medio text default 'efectivo', p_mora bigint default 0
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_zona uuid; previo public.pagos;
begin
  if p_medio not in ('efectivo', 'transferencia') then raise exception 'El medio de pago no es válido'; end if;
  select zona_id into v_zona from public.creditos where id = p_credito for update;
  perform privado.exigir_zona(v_zona);

  select * into previo from public.pagos where id = p_id;
  if previo.id is not null then
    if (previo.credito_id, previo.valor, previo.mora, previo.fecha, previo.medio)
      is distinct from (p_credito, p_valor, p_mora, p_fecha, p_medio) then
      raise exception 'Ese pago ya se registró con otros datos';
    end if;
    return p_id;
  end if;

  perform privado.exigir_fecha_reciente(p_fecha);
  perform privado.guardar_pago(p_id, p_credito, p_valor, p_mora, p_fecha, privado.dia_de_caja(v_zona, p_fecha), p_medio, '');
  -- Lo que recibe la oficina no necesita que la oficina lo confirme.
  if privado.mi_rol() in ('gerencia', 'administracion') then
    insert into public.pago_validaciones (pago_id, validado_por) values (p_id, auth.uid());
  end if;
  return p_id;
end $$;

create function public.validar_pagos(p_pagos uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  insert into public.pago_validaciones (pago_id, validado_por)
  select p.id, auth.uid() from public.pagos p
  where p.id = any (p_pagos) and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id)
  on conflict do nothing;
end $$;

create function public.dar_descuento(p_credito uuid, p_valor bigint, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_zona uuid;
begin
  perform privado.exigir_rol('gerencia');
  perform privado.exigir_motivo(p_motivo);
  select zona_id into v_zona from public.creditos where id = p_credito for update;
  perform privado.exigir_zona(v_zona);
  perform privado.exigir_dia_abierto(v_zona, privado.hoy());
  perform privado.guardar_pago(v_id, p_credito, p_valor, 0, privado.hoy(), privado.hoy(), 'descuento', p_motivo);
  return v_id;
end $$;

create function public.anular_pago(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_credito uuid; v_zona uuid; v_fecha date;
begin
  perform privado.exigir_rol('gerencia');
  perform privado.exigir_motivo(p_motivo);
  select c.id, c.zona_id, p.fecha_caja into v_credito, v_zona, v_fecha
  from public.pagos p join public.creditos c on c.id = p.credito_id where p.id = p_pago for update of c;
  perform privado.exigir_zona(v_zona);
  perform privado.exigir_dia_abierto(v_zona, v_fecha);
  if exists (select 1 from public.creditos where renueva_id = v_credito) then
    raise exception 'Este crédito ya se renovó y sus pagos no se pueden anular';
  end if;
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

create function public.marcar_recuperacion(p_credito uuid, p_en_recuperacion boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia');
  update public.creditos set en_recuperacion = p_en_recuperacion where id = p_credito;
  if not found then raise exception 'El crédito no existe'; end if;
end $$;

---------------------------------------------------------------- cuadre y caja

-- Lo que entregó el cobrador (efectivo, monedas, vales y créditos dados en la
-- ruta) contra lo que recibió en efectivo.
create function public.cerrar_cuadre(p_zona uuid, p_fecha date, p_efectivo bigint, p_monedas bigint, p_vales bigint)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_efectivo bigint; v_transferencia bigint; v_sin_validar bigint; v_creditos bigint; v_descuadre bigint;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  if p_fecha is null or p_fecha > privado.hoy() then raise exception 'No se puede cerrar un día que no ha llegado'; end if;
  perform privado.exigir_dia_abierto(p_zona, p_fecha);

  select coalesce(sum(p.valor) filter (where p.medio = 'efectivo'), 0), coalesce(sum(p.valor) filter (where p.medio = 'transferencia'), 0),
    count(*) filter (where p.medio in ('efectivo', 'transferencia') and not exists (select 1 from public.pago_validaciones v where v.pago_id = p.id))
  into v_efectivo, v_transferencia, v_sin_validar
  from public.pagos p join public.creditos c on c.id = p.credito_id
  where c.zona_id = p_zona and p.fecha_caja = p_fecha
    and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id);
  if v_sin_validar > 0 then raise exception 'Faltan % pagos por validar antes de cerrar', v_sin_validar; end if;
  select coalesce(sum(entregado), 0) into v_creditos from public.creditos where zona_id = p_zona and desembolso = p_fecha;

  v_descuadre := p_efectivo + p_monedas + p_vales + v_creditos - v_efectivo;
  insert into public.cuadres (zona_id, fecha, recaudo_efectivo, recaudo_transferencia, creditos_entregados, efectivo, monedas, vales, descuadre, cerrado_por)
  values (p_zona, p_fecha, v_efectivo, v_transferencia, v_creditos, p_efectivo, p_monedas, p_vales, v_descuadre, auth.uid());
  return v_descuadre;
end $$;

create function public.registrar_movimiento_caja(
  p_fecha date, p_tipo text, p_concepto text, p_valor bigint, p_categoria text default 'general', p_empleado uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  insert into public.movimientos_caja (fecha, tipo, categoria, concepto, valor, empleado_id, registrado_por)
  values (p_fecha, p_tipo, p_categoria, trim(p_concepto), p_valor, p_empleado, auth.uid()) returning id into v_id;
  return v_id;
end $$;

---------------------------------------------------------------- fichas y soportes

create function public.actualizar_persona(p_persona uuid, p_nombre text, p_telefono text, p_direccion text, p_ocupacion text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  update public.personas set nombre = trim(p_nombre), telefono = p_telefono, direccion = p_direccion, ocupacion = p_ocupacion
  where id = p_persona;
  if not found then raise exception 'La persona no existe'; end if;
end $$;

create function public.registrar_autorizacion(p_persona uuid, p_tipo text, p_version_texto text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_persona is null or p_persona not in (select privado.mis_personas()) then
    raise exception 'No tienes permiso sobre esta persona' using errcode = 'insufficient_privilege';
  end if;
  insert into public.autorizaciones (persona_id, tipo, version_texto, registrada_por)
  values (p_persona, p_tipo, p_version_texto, auth.uid());
end $$;

create function public.registrar_documento(
  p_persona uuid, p_credito uuid, p_tipo text, p_ruta text, p_sha256 text, p_ubicacion_fisica text default null,
  p_datos jsonb default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_persona is null or p_persona not in (select privado.mis_personas()) then
    raise exception 'No tienes permiso sobre esta persona' using errcode = 'insufficient_privilege';
  end if;
  if p_credito is not null and not exists (
    select 1 from public.creditos where id = p_credito and p_persona in (persona_id, codeudor_id) and id in (select privado.mis_creditos())
  ) then raise exception 'Ese crédito no es de esta persona'; end if;
  if p_ruta is not null and (p_sha256 is null or split_part(p_ruta, '/', 1) not in (select z::text from privado.mis_zonas() z)) then
    raise exception 'El archivo no está en una zona tuya';
  end if;
  if p_tipo = 'huella' and not exists (select 1 from public.autorizaciones where persona_id = p_persona and tipo = 'biometria') then
    raise exception 'Primero la persona debe autorizar el uso de su huella';
  end if;
  insert into public.documentos (persona_id, credito_id, tipo, ruta, sha256, ubicacion_fisica, datos, creado_por)
  values (p_persona, p_credito, p_tipo, p_ruta, p_sha256, p_ubicacion_fisica, p_datos, auth.uid()) returning id into v_id;
  return v_id;
end $$;

---------------------------------------------------------------- consultas

-- Un vistazo por crédito. Respeta los permisos de quien consulta.
create view public.saldos with (security_invoker = true) as
select c.id as credito_id, c.zona_id, c.en_recuperacion, s.*, s.saldo_capital + s.saldo_interes as saldo,
  s.dias_mora >= 3 as llamar
from public.creditos c cross join lateral privado.situacion(c.id, (now() at time zone 'America/Bogota')::date) s;

-- Créditos que aún debe el cliente o su codeudor, en cualquier zona, para revisar antes de aprobar.
create view public.solicitud_alertas with (security_invoker = true) as
select s.id as solicitud_id, c.id as credito_id, c.codigo, c.zona_id, c.zona_id <> s.zona_id as otra_zona,
  s.persona_id in (c.persona_id, c.codeudor_id) as es_del_cliente, x.saldo
from public.solicitudes s
join public.creditos c on (c.persona_id in (s.persona_id, s.codeudor_id) or c.codeudor_id in (s.persona_id, s.codeudor_id))
  and c.id is distinct from s.renueva_id and c.solicitud_id is distinct from s.id
join public.saldos x on x.credito_id = c.id and x.saldo > 0;

-- Dinero recibido por ruta y día, separado. La semana, la quincena y el mes se suman de aquí.
create view public.ingresos_diarios with (security_invoker = true) as
select c.zona_id, p.fecha_caja as fecha, sum(p.capital)::bigint as capital, sum(p.interes)::bigint as interes, sum(p.mora)::bigint as mora,
  sum(p.mora_cobrador)::bigint as mora_cobrador, sum(p.valor)::bigint as total
from public.pagos p join public.creditos c on c.id = p.credito_id
where p.medio in ('efectivo', 'transferencia') and (select privado.mi_rol()) = 'gerencia'
  and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id)
group by c.zona_id, p.fecha_caja;

revoke all on public.saldos, public.solicitud_alertas, public.ingresos_diarios from anon, authenticated;
grant select on public.saldos, public.solicitud_alertas, public.ingresos_diarios to authenticated;

-- Por defecto Postgres deja que cualquiera ejecute las funciones nuevas. Aquí se
-- quita y se da solo lo necesario. El esquema privado no se expone en la API.
revoke execute on all functions in schema public, privado from public, anon, authenticated;
grant execute on function privado.mi_rol(), privado.mis_zonas(), privado.mis_personas(), privado.mis_creditos(),
  privado.situacion(uuid, date) to authenticated;
grant execute on function
  public.crear_solicitud(uuid, uuid, jsonb, public.tipo_credito, bigint, numeric, int, public.frecuencia, public.modalidad, text, text, text, uuid, text, text),
  public.aprobar_solicitud(uuid, text), public.rechazar_solicitud(uuid, text), public.entregar_credito(uuid),
  public.registrar_pago(uuid, uuid, bigint, date, text, bigint), public.validar_pagos(uuid[]),
  public.dar_descuento(uuid, bigint, text), public.anular_pago(uuid, text),
  public.registrar_visita(uuid, uuid, date, text, text), public.marcar_recuperacion(uuid, boolean),
  public.cerrar_cuadre(uuid, date, bigint, bigint, bigint),
  public.registrar_movimiento_caja(date, text, text, bigint, text, uuid),
  public.actualizar_persona(uuid, text, text, text, text), public.registrar_autorizacion(uuid, text, text),
  public.registrar_documento(uuid, uuid, text, text, text, text, jsonb)
to authenticated;
