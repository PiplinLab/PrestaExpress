-- El interés como lo lleva el negocio en su Excel, y los días de pago del calendario.
--
-- 1. Cuotas: cada pago se reparte en la misma proporción del préstamo. Si de $6.500.000
--    son $5.000.000 de capital, de cada peso pagado 5/6,5 es capital y el resto interés.
-- 2. Solo interés: cada fecha de pago cobra el interés completo del periodo sobre el
--    capital que se debe. El capital no se mueve hasta que abonen a capital.
-- 3. Los pagos caen en días fijos: el 5 de cada mes, el 1 y el 16, cada sábado.
-- `privado.plan_cuotas` queda sin uso.

alter table public.solicitudes
  add column primer_pago date,
  -- Mensual: el día del mes. Quincenal: el primero de los dos; el otro es 15 días después.
  add column dia_pago smallint check (dia_pago between 1 and 31),
  add column num_cuotas int check (num_cuotas between 1 and 720);
alter table public.condiciones
  add column primer_pago date,
  add column dia_pago smallint check (dia_pago between 1 and 31),
  add column num_cuotas int check (num_cuotas between 1 and 720);

---------------------------------------------------------------- fechas y cuotas

-- Fecha del pago número p_n. Un día que el mes no tiene pasa al último del mes.
-- Mismo cálculo que `fechaDePago` en src/dominio/credito.ts.
create function privado.fecha_pago(p_primero date, p_dia int, p_frecuencia public.frecuencia, p_n int) returns date
language plpgsql immutable set search_path = '' as $$
declare v_puesto int; v_mes date; v_dia int;
begin
  if p_frecuencia = 'diario' then return p_primero + (p_n - 1); end if;
  if p_frecuencia = 'semanal' then return p_primero + 7 * (p_n - 1); end if;
  v_mes := date_trunc('month', p_primero)::date;
  if p_frecuencia = 'mensual' then
    v_mes := (v_mes + make_interval(months => p_n - 1))::date;
    v_dia := p_dia;
  else
    v_puesto := case when extract(day from p_primero) > 15 then p_n else p_n - 1 end;
    v_mes := (v_mes + make_interval(months => v_puesto / 2))::date;
    v_dia := case when v_puesto % 2 = 1 then p_dia + 15 else p_dia end;
  end if;
  return v_mes + least(v_dia, extract(day from v_mes + interval '1 month' - interval '1 day')::int) - 1;
end $$;

-- Primer pago, día y número de cuotas con que se entrega. Si el primer pago
-- acordado ya pasó, empieza en el siguiente de sus días de pago.
create function privado.fechas_de(s public.solicitudes, p_entrega date, out primero date, out dia int, out cantidad int)
language plpgsql immutable set search_path = '' as $$
declare n int := 1;
begin
  primero := coalesce(s.primer_pago, p_entrega + privado.dias(s.frecuencia));
  dia := s.dia_pago;
  if dia is null and s.frecuencia in ('quincenal', 'mensual') then
    dia := extract(day from primero);
    if s.frecuencia = 'quincenal' and dia > 15 then dia := dia - 15; end if;
  end if;
  while privado.fecha_pago(primero, dia, s.frecuencia, n) <= p_entrega loop n := n + 1; end loop;
  primero := privado.fecha_pago(primero, dia, s.frecuencia, n);
  if s.tipo <> 'solo_interes' then
    cantidad := coalesce(s.num_cuotas, ceil(s.plazo_dias::numeric / privado.dias(s.frecuencia)));
  end if;
end $$;

-- Mismo cálculo que `crearPlan` en src/dominio/credito.ts; las pruebas comparan los dos.
-- Las cuotas suben al mil siguiente, como en el Excel, y la última lleva la diferencia.
create function privado.plan_pagos(
  p_capital bigint, p_tasa numeric, p_plazo int, p_frecuencia public.frecuencia, p_primero date, p_dia int, p_cantidad int
) returns table (numero int, vence date, capital bigint, interes bigint, valor bigint)
language plpgsql immutable set search_path = '' as $$
declare
  cargos bigint := round(p_capital * p_tasa * p_plazo);
  total bigint := p_capital + cargos;
  cuota bigint := least(total, ceil(total::numeric / p_cantidad / 1000) * 1000);
  falta bigint := total;
  interes_previo bigint := 0;
begin
  numero := 1;
  while falta > 0 loop
    valor := case when numero = p_cantidad then falta else least(cuota, falta) end;
    vence := privado.fecha_pago(p_primero, p_dia, p_frecuencia, numero);
    falta := falta - valor;
    interes := round((total - falta)::numeric * cargos / total) - interes_previo;
    interes_previo := interes_previo + interes;
    capital := valor - interes;
    return next;
    numero := numero + 1;
  end loop;
end $$;

-- Tasa efectiva anual con las fechas y cuotas reales. Se guarda; las pantallas no la muestran.
create function privado.tasa_real(s public.solicitudes, p_primero date, p_dia int, p_cantidad int, p_entrega date) returns double precision
language plpgsql immutable set search_path = '' as $$
declare
  dias int[]; valores double precision[]; vp double precision;
  bajo double precision := 0; alto double precision := 1; medio double precision;
begin
  if s.tipo = 'solo_interes' then
    return power(1 + (s.tasa_diaria * privado.dias(s.frecuencia))::double precision, 365.0 / privado.dias(s.frecuencia)) - 1;
  end if;
  select array_agg(q.vence - p_entrega), array_agg(q.valor::double precision) into dias, valores
  from privado.plan_pagos(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, p_primero, p_dia, p_cantidad) q;
  if (select sum(v) from unnest(valores) v) <= s.capital then return 0; end if;
  loop
    select sum(v * exp(-d * ln(1 + alto))) into vp from unnest(dias, valores) u (d, v);
    exit when vp <= s.capital or alto > 1000;
    alto := alto * 2;
  end loop;
  for i in 1..60 loop
    medio := (bajo + alto) / 2;
    select sum(v * exp(-d * ln(1 + medio))) into vp from unnest(dias, valores) u (d, v);
    if vp > s.capital then bajo := medio; else alto := medio; end if;
  end loop;
  -- Con un primer pago casi inmediato la tasa crece sin medida: se guarda hasta donde cabe.
  return exp(least(700, 365 * ln(1 + (bajo + alto) / 2))) - 1;
end $$;

---------------------------------------------------------------- solo interés

-- Interés de un periodo: 10 % mensual sobre $2.000.000 son $200.000 cada mes.
create function privado.interes_periodo(p_capital bigint, k public.condiciones) returns bigint
language sql immutable set search_path = '' as $$
  select round(p_capital * k.tasa_diaria * privado.dias(k.frecuencia))::bigint
$$;

-- El interés que ha cobrado cada fecha de pago, hasta p_hasta. Se calcula sobre el capital
-- que se debía al llegar esa fecha, o al pagarlo si lo pagaron antes: un abono a capital
-- baja el interés de las fechas siguientes, nunca el que ya se pagó.
create function privado.cortes(p_credito uuid, p_hasta date) returns table (numero int, vence date, interes bigint)
language plpgsql stable security definer set search_path = '' as $$
declare k public.condiciones; v_desembolso date; v_capital bigint; v_cobrado bigint := 0; v_pagado bigint := 0; p record; v_fecha date;
begin
  select * into k from public.condiciones where credito_id = p_credito;
  if k.tipo is distinct from 'solo_interes' then return; end if;
  select desembolso into v_desembolso from public.creditos where id = p_credito;
  v_capital := k.capital;
  numero := 0;
  for p in
    select g.fecha, g.capital, g.interes, g.registrado_en from public.pagos g
    where g.credito_id = p_credito and not exists (select 1 from public.pago_anulaciones a where a.pago_id = g.id)
    union all select null, 0, 0, null
    order by 1 nulls last, 4
  loop
    loop
      v_fecha := case when k.primer_pago is null then v_desembolso + (numero + 1) * privado.dias(k.frecuencia)
        else privado.fecha_pago(k.primer_pago, k.dia_pago, k.frecuencia, numero + 1) end;
      interes := privado.interes_periodo(v_capital, k);
      -- Sigue si ya llegó la fecha, o si este pago adelantó el interés de esa fecha.
      exit when v_fecha > coalesce(p.fecha, p_hasta) and (interes = 0 or v_pagado + p.interes <= v_cobrado);
      numero := numero + 1;
      vence := v_fecha;
      v_cobrado := v_cobrado + interes;
      return next;
    end loop;
    v_pagado := v_pagado + p.interes;
    v_capital := v_capital - p.capital;
  end loop;
end $$;

-- Como en el Excel, el saldo de un crédito de solo interés es el capital más el
-- interés pendiente, que nunca es menos que el del periodo en curso.
create or replace function privado.situacion(p_credito uuid, p_fecha date)
returns table (capital_pagado bigint, interes_pagado bigint, saldo_capital bigint, saldo_interes bigint, atrasado bigint, dias_mora int)
language plpgsql stable security definer set search_path = '' as $$
declare k public.condiciones; v_vence date; v_interes_plan bigint; v_pagado bigint;
begin
  select * into k from public.condiciones where credito_id = p_credito;
  select coalesce(sum(p.capital), 0), coalesce(sum(p.interes), 0) into capital_pagado, interes_pagado
  from public.pagos p where p.credito_id = p_credito
    and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id);
  saldo_capital := k.capital - capital_pagado;
  v_pagado := interes_pagado;

  if k.tipo = 'solo_interes' then
    select coalesce(sum(x.interes), 0) - v_pagado, greatest(0, coalesce(sum(x.interes) filter (where x.vence < p_fecha), 0) - v_pagado),
      min(x.vence) filter (where x.hasta > v_pagado and x.vence < p_fecha)
    into saldo_interes, atrasado, v_vence
    from (select c.*, sum(c.interes) over (order by c.numero) as hasta from privado.cortes(p_credito, p_fecha) c) x;
    if saldo_interes <= 0 then saldo_interes := privado.interes_periodo(saldo_capital, k); end if;
  else
    v_pagado := capital_pagado + interes_pagado;
    select coalesce(sum(q.interes), 0), greatest(0, coalesce(sum(q.valor) filter (where q.vence < p_fecha), 0) - v_pagado)
    into v_interes_plan, atrasado from public.cuotas q where q.credito_id = p_credito;
    saldo_interes := v_interes_plan - interes_pagado;
    if atrasado > 0 then
      select x.vence into v_vence
      from (select q.vence, q.numero, sum(q.valor) over (order by q.numero) as hasta from public.cuotas q where q.credito_id = p_credito) x
      where x.hasta > v_pagado order by x.numero limit 1;
    end if;
  end if;
  dias_mora := coalesce(p_fecha - v_vence, 0);
  return next;
end $$;

create or replace function privado.por_cobrar(p_credito uuid, p_fecha date) returns bigint
language sql stable security definer set search_path = '' as $$
  -- Lo atrasado más lo que vence ese día. Lo de hoy cuenta como atrasado mañana, si nadie paga.
  select case when k.tipo = 'solo_interes'
    then greatest(0, (select coalesce(sum(x.interes), 0) from privado.cortes(p_credito, p_fecha) x where x.vence <= p_fecha) - s.interes_pagado)
    else greatest(0, (select coalesce(sum(q.valor), 0) from public.cuotas q where q.credito_id = p_credito and q.vence <= p_fecha) - s.capital_pagado - s.interes_pagado)
  end::bigint
  from public.condiciones k cross join lateral privado.situacion(p_credito, p_fecha) s where k.credito_id = p_credito
$$;

-- Primera fecha de pago que todavía no está cubierta.
create function privado.proximo_pago(p_credito uuid, p_fecha date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare s record; v_vence date;
begin
  select * into s from privado.situacion(p_credito, p_fecha);
  select min(x.vence) into v_vence
  from (select q.vence, sum(q.valor) over (order by q.numero) as hasta from public.cuotas q where q.credito_id = p_credito) x
  where x.hasta > s.capital_pagado + s.interes_pagado;
  if v_vence is not null then return v_vence; end if;
  -- Solo interés: 70 días alcanzan para que aparezca al menos una fecha más.
  select min(x.vence) into v_vence
  from (select c.vence, sum(c.interes) over (order by c.numero) as hasta
    from privado.cortes(p_credito, p_fecha + 70) c) x
  where x.hasta > s.interes_pagado;
  return v_vence;
end $$;

---------------------------------------------------------------- pagos

-- Reparte un valor entre interés y capital, y lo guarda. En cuotas, con la proporción del
-- préstamo. En solo interés, primero el interés pendiente y el resto a capital.
create or replace function privado.guardar_pago(
  p_id uuid, p_credito uuid, p_valor bigint, p_mora bigint, p_fecha date, p_fecha_caja date, p_medio text, p_nota text
) returns void
language plpgsql set search_path = '' as $$
declare s record; k public.condiciones; a public.ajustes; v_abono bigint := p_valor - p_mora; v_total bigint; v_cargos bigint; v_interes bigint; v_maxima bigint;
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
    select sum(q.valor), sum(q.interes) into v_total, v_cargos from public.cuotas q where q.credito_id = p_credito;
    -- Sobre todo lo pagado, para que el redondeo no se acumule y el último pago cierre exacto.
    v_interes := round((s.capital_pagado + s.interes_pagado + v_abono)::numeric * v_cargos / v_total) - s.interes_pagado;
    v_interes := greatest(0, v_abono - s.saldo_capital, least(v_interes, v_abono, s.saldo_interes));
  end if;
  insert into public.pagos (id, credito_id, capital, interes, mora, mora_cobrador, valor, fecha, fecha_caja, medio, nota, registrado_por)
  values (p_id, p_credito, v_abono - v_interes, v_interes, p_mora, floor(p_mora * a.mora_parte_cobrador), p_valor, p_fecha, p_fecha_caja, p_medio, coalesce(trim(p_nota), ''), auth.uid());
end $$;

-- Pago de un crédito de solo interés diciendo cuánto es interés y cuánto abona al capital.
create function public.registrar_abono(p_id uuid, p_credito uuid, p_interes bigint, p_capital bigint, p_fecha date, p_medio text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_zona uuid; previo public.pagos; k public.condiciones; s record;
begin
  if p_medio not in ('efectivo', 'transferencia') then raise exception 'El medio de pago no es válido'; end if;
  if p_interes is null or p_capital is null or p_interes < 0 or p_capital < 0 or p_interes + p_capital = 0 then raise exception 'Revisa el valor del pago'; end if;
  select zona_id into v_zona from public.creditos where id = p_credito for update;
  perform privado.exigir_zona(v_zona);

  select * into previo from public.pagos where id = p_id;
  if previo.id is not null then
    if (previo.credito_id, previo.interes, previo.capital, previo.fecha, previo.medio)
      is distinct from (p_credito, p_interes, p_capital, p_fecha, p_medio) then
      raise exception 'Ese pago ya se registró con otros datos';
    end if;
    return p_id;
  end if;

  perform privado.exigir_fecha_reciente(p_fecha);
  select * into k from public.condiciones where credito_id = p_credito;
  if k.tipo <> 'solo_interes' then raise exception 'Este préstamo se paga por cuotas'; end if;
  select * into s from privado.situacion(p_credito, p_fecha);
  if p_capital > s.saldo_capital then raise exception 'El abono supera el capital que debe'; end if;
  -- Puede adelantar interés, hasta un año.
  if p_interes > s.saldo_interes + 12 * privado.interes_periodo(s.saldo_capital, k) then raise exception 'El interés es mucho más de lo que debe'; end if;
  if p_capital = s.saldo_capital and p_interes < s.saldo_interes and privado.mi_rol() not in ('gerencia', 'administracion') then
    raise exception 'Para cerrar el préstamo falta el interés de $%. Solo la oficina puede perdonarlo', s.saldo_interes - p_interes;
  end if;
  insert into public.pagos (id, credito_id, capital, interes, valor, fecha, fecha_caja, medio, registrado_por)
  values (p_id, p_credito, p_capital, p_interes, p_capital + p_interes, p_fecha, privado.dia_de_caja(v_zona, p_fecha), p_medio, auth.uid());
  if privado.mi_rol() in ('gerencia', 'administracion') then
    insert into public.pago_validaciones (pago_id, validado_por) values (p_id, auth.uid());
  end if;
  return p_id;
end $$;

---------------------------------------------------------------- solicitud y entrega

-- La misma solicitud, con el primer pago, el día y el número de cuotas acordados.
create function public.crear_solicitud(
  p_id uuid, p_zona uuid, p_datos jsonb, p_tipo public.tipo_credito, p_capital bigint, p_tasa_diaria numeric,
  p_plazo_dias int, p_frecuencia public.frecuencia, p_modalidad public.modalidad,
  p_firma_ruta text, p_firma_sha256 text, p_version_autorizacion text, p_renueva uuid,
  p_firma_codeudor_ruta text, p_firma_codeudor_sha256 text, p_primer_pago date, p_dia_pago int, p_num_cuotas int
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.solicitudes where id = p_id and creada_por = auth.uid()) then return p_id; end if;
  if p_primer_pago is null or p_primer_pago > privado.hoy() + 95 then raise exception 'Revisa la fecha del primer pago'; end if;
  if (p_dia_pago is null) <> (p_frecuencia in ('diario', 'semanal')) or (p_frecuencia = 'quincenal' and p_dia_pago > 15)
    or privado.fecha_pago(p_primer_pago, p_dia_pago, p_frecuencia, 1) <> p_primer_pago then
    raise exception 'La fecha del primer pago no cae en el día de pago';
  end if;
  if (p_num_cuotas is null) <> (p_tipo = 'solo_interes') then raise exception 'Revisa el número de cuotas'; end if;
  perform public.crear_solicitud(p_id, p_zona, p_datos, p_tipo, p_capital, p_tasa_diaria, p_plazo_dias, p_frecuencia, p_modalidad,
    p_firma_ruta, p_firma_sha256, p_version_autorizacion, p_renueva, p_firma_codeudor_ruta, p_firma_codeudor_sha256);
  update public.solicitudes set primer_pago = p_primer_pago, dia_pago = p_dia_pago, num_cuotas = p_num_cuotas where id = p_id;
  return p_id;
end $$;

create or replace function public.entregar_credito(p_solicitud uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.solicitudes; v_credito uuid; v_ea double precision; v_hoy date := privado.hoy();
  deuda record; v_saldo bigint := 0; v_capital_anterior bigint; f record;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'aprobada' then raise exception 'La solicitud no está aprobada o ya se entregó'; end if;
  select * into f from privado.fechas_de(s, v_hoy);
  v_ea := privado.tasa_real(s, f.primero, f.dia, f.cantidad, v_hoy);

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
  insert into public.condiciones (credito_id, tipo, capital, tasa_diaria, plazo_dias, frecuencia, modalidad, tasa_ea, primer_pago, dia_pago, num_cuotas)
  values (v_credito, s.tipo, s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, s.modalidad, v_ea, f.primero, f.dia, f.cantidad);
  if s.tipo <> 'solo_interes' then
    insert into public.cuotas (credito_id, numero, vence, capital, interes, valor)
    select v_credito, q.numero, q.vence, q.capital, q.interes, q.valor
    from privado.plan_pagos(s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia, f.primero, f.dia, f.cantidad) q;
  end if;
  update public.solicitudes set estado = 'entregada' where id = s.id;
  return v_credito;
end $$;

---------------------------------------------------------------- consultas

create or replace function public.tablero() returns jsonb
language sql stable set search_path = '' as $$
  with dia as (select privado.hoy() as hoy)
  select jsonb_build_object(
    'zonas', (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'nombre', z.nombre, 'activa', z.activa) order by z.nombre), '[]') from public.zonas z),
    'creditos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'codigo', c.codigo, 'zonaId', c.zona_id, 'desembolso', c.desembolso, 'enRecuperacion', c.en_recuperacion,
        'cliente', jsonb_build_object('id', p.id, 'cedula', p.cedula, 'nombre', p.nombre, 'telefono', p.telefono,
          'direccion', p.direccion, 'ocupacion', p.ocupacion),
        'codeudor', (select jsonb_build_object('id', f.id, 'cedula', f.cedula, 'nombre', f.nombre, 'telefono', f.telefono,
          'direccion', f.direccion, 'ocupacion', f.ocupacion) from public.personas f where f.id = c.codeudor_id),
        'tipo', k.tipo, 'capital', k.capital, 'tasaDiaria', k.tasa_diaria, 'tasaEA', k.tasa_ea, 'plazoDias', k.plazo_dias,
        'frecuencia', k.frecuencia, 'modalidad', k.modalidad, 'primerPago', k.primer_pago, 'diaPago', k.dia_pago, 'numCuotas', k.num_cuotas,
        'termina', q.termina, 'cuotas', q.cuotas, 'total', q.total,
        'valorCuota', coalesce(q.valor_cuota, privado.interes_periodo(s.saldo_capital, k)),
        'saldo', s.saldo, 'saldoCapital', s.saldo_capital, 'saldoInteres', s.saldo_interes, 'pagado', s.capital_pagado + s.interes_pagado,
        'atrasado', s.atrasado, 'diasAtraso', s.dias_mora, 'llamar', s.llamar,
        'porCobrar', case when s.saldo > 0 then privado.por_cobrar(c.id, dia.hoy) else 0 end,
        'proximoPago', case when s.saldo > 0 then privado.proximo_pago(c.id, dia.hoy) end,
        'cuotasPagas', (select count(*) from (select sum(y.valor) over (order by y.numero) as hasta from public.cuotas y where y.credito_id = c.id) y
          where y.hasta <= s.capital_pagado + s.interes_pagado),
        'ultimoPago', (select max(g.fecha) from public.pagos g where g.credito_id = c.id and g.medio in ('efectivo', 'transferencia')
          and not exists (select 1 from public.pago_anulaciones a where a.pago_id = g.id)),
        'pagadoHoy', (select coalesce(sum(g.valor), 0) from public.pagos g where g.credito_id = c.id and g.fecha = dia.hoy
          and g.medio in ('efectivo', 'transferencia') and not exists (select 1 from public.pago_anulaciones a where a.pago_id = g.id)),
        'visitaHoy', (select v.resultado from public.visitas v where v.credito_id = c.id and v.fecha = dia.hoy order by v.registrada_en desc limit 1)
      ) order by c.zona_id, c.orden_ruta, c.codigo), '[]')
      from public.creditos c
      join public.condiciones k on k.credito_id = c.id
      join public.personas p on p.id = c.persona_id
      join public.saldos s on s.credito_id = c.id
      left join lateral (select max(vence) as termina, count(*) as cuotas, sum(valor) as total, max(valor) as valor_cuota
        from public.cuotas where credito_id = c.id having count(*) > 0) q on true
    ),
    -- Las que esperan algo y las últimas ya resueltas.
    'solicitudes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'fecha', (s.creada_en at time zone 'America/Bogota')::date, 'estado', s.estado, 'zonaId', s.zona_id,
        'nombre', p.nombre, 'cedula', p.cedula, 'codeudor', f.nombre, 'datos', s.datos,
        'tipo', s.tipo, 'capital', s.capital, 'tasaDiaria', s.tasa_diaria, 'plazoDias', s.plazo_dias,
        'frecuencia', s.frecuencia, 'modalidad', s.modalidad, 'primerPago', s.primer_pago, 'diaPago', s.dia_pago, 'numCuotas', s.num_cuotas,
        'renuevaId', s.renueva_id,
        'firma', s.firma_ruta, 'firmaCodeudor', s.firma_codeudor_ruta,
        'motivoRechazo', s.motivo_rechazo, 'motivoSinFiador', s.motivo_sin_fiador,
        'otrasDeudas', (select coalesce(jsonb_agg(jsonb_build_object('codigo', a.codigo, 'saldo', a.saldo, 'otraZona', a.otra_zona,
          'delCliente', a.es_del_cliente)), '[]') from public.solicitud_alertas a where a.solicitud_id = s.id)
      ) order by s.creada_en desc), '[]')
      from (
        (select * from public.solicitudes where estado in ('pendiente', 'aprobada'))
        union all
        (select * from public.solicitudes where estado in ('rechazada', 'entregada') order by creada_en desc limit 20)
      ) s
      join public.personas p on p.id = s.persona_id
      left join public.personas f on f.id = s.codeudor_id
    )
  ) from dia
$$;

-- Resumen por ruta y día: lo que hoy sale del Balance Zona y del Balance Compañía.
-- Lo cobrado va por el día del cuadre; lo esperado, por la fecha en que tocaba pagar.
create function public.resumen_rutas(p_desde date, p_hasta date) returns table (
  zona_id uuid, fecha date, cobrado bigint, capital bigint, interes bigint, pagos int,
  renovado_capital bigint, renovado_interes bigint, prestamos int, prestado bigint, entregado bigint,
  esperado bigint, esperado_interes bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  if p_hasta - p_desde > 400 then raise exception 'Elige un periodo más corto'; end if;
  return query
  select x.zona_id, x.fecha, sum(x.valor)::bigint, sum(x.cap)::bigint, sum(x.inte)::bigint, sum(x.n)::int,
    sum(x.ren_cap)::bigint, sum(x.ren_int)::bigint, sum(x.pre_n)::int, sum(x.pre)::bigint, sum(x.ent)::bigint, sum(x.esp)::bigint, sum(x.esp_int)::bigint
  from (
    select c.zona_id, p.fecha_caja as fecha,
      case when p.medio in ('efectivo', 'transferencia') then p.valor else 0 end as valor,
      case when p.medio in ('efectivo', 'transferencia') then p.capital else 0 end as cap,
      case when p.medio in ('efectivo', 'transferencia') then p.interes + p.mora else 0 end as inte,
      case when p.medio in ('efectivo', 'transferencia') then 1 else 0 end as n,
      case when p.medio = 'renovacion' then p.capital else 0 end as ren_cap,
      case when p.medio = 'renovacion' then p.interes else 0 end as ren_int,
      0 as pre_n, 0::bigint as pre, 0::bigint as ent, 0::bigint as esp, 0::bigint as esp_int
    from public.pagos p join public.creditos c on c.id = p.credito_id
    where p.fecha_caja between p_desde and p_hasta and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id)
    union all
    select c.zona_id, c.desembolso, 0, 0, 0, 0, 0, 0, 1, k.capital, c.entregado, 0, 0
    from public.creditos c join public.condiciones k on k.credito_id = c.id
    where c.desembolso between p_desde and p_hasta and k.tipo <> 'acuerdo'
    union all
    -- Lo que venció después de renovar ya no se espera del crédito viejo.
    select c.zona_id, v.vence, 0, 0, 0, 0, 0, 0, 0, 0, 0, v.valor, v.interes
    from public.creditos c
    cross join lateral (
      select q.vence, q.valor, q.interes from public.cuotas q where q.credito_id = c.id
      union all select o.vence, o.interes, o.interes from privado.cortes(c.id, p_hasta) o
    ) v
    left join public.creditos r on r.renueva_id = c.id
    where not c.en_recuperacion and v.vence between p_desde and p_hasta and (r.id is null or v.vence < r.desembolso)
  ) x
  group by x.zona_id, x.fecha order by x.zona_id, x.fecha;
end $$;

revoke execute on function
  privado.fecha_pago(date, int, public.frecuencia, int), privado.fechas_de(public.solicitudes, date),
  privado.plan_pagos(bigint, numeric, int, public.frecuencia, date, int, int),
  privado.tasa_real(public.solicitudes, date, int, int, date), privado.interes_periodo(bigint, public.condiciones),
  privado.cortes(uuid, date), privado.proximo_pago(uuid, date),
  public.registrar_abono(uuid, uuid, bigint, bigint, date, text), public.resumen_rutas(date, date),
  public.crear_solicitud(uuid, uuid, jsonb, public.tipo_credito, bigint, numeric, int, public.frecuencia, public.modalidad, text, text, text, uuid, text, text, date, int, int)
from public, anon, authenticated;
grant execute on function privado.interes_periodo(bigint, public.condiciones), privado.proximo_pago(uuid, date),
  public.registrar_abono(uuid, uuid, bigint, bigint, date, text), public.resumen_rutas(date, date),
  public.crear_solicitud(uuid, uuid, jsonb, public.tipo_credito, bigint, numeric, int, public.frecuencia, public.modalidad, text, text, text, uuid, text, text, date, int, int)
to authenticated;
