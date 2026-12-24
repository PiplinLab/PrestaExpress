-- El negocio decide el interés de cada crédito: ya no se compara con el tope de usura.
-- La tasa efectiva anual se sigue calculando y guardando.

alter function privado.exigir_tasa_legal(public.solicitudes) rename to tasa_de;
create or replace function privado.tasa_de(s public.solicitudes) returns double precision
language sql stable set search_path = '' as $$
  select privado.tasa_ea(s.tipo, s.capital, s.tasa_diaria, s.plazo_dias, s.frecuencia)
$$;

create or replace function public.aprobar_solicitud(p_solicitud uuid, p_motivo_sin_fiador text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  perform privado.exigir_rol('gerencia');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'pendiente' then raise exception 'La solicitud no existe o ya se decidió'; end if;
  if s.codeudor_id is null and length(trim(coalesce(p_motivo_sin_fiador, ''))) < 3 then
    raise exception 'Falta el fiador. Para aprobar sin él, escribe el motivo';
  end if;
  update public.solicitudes set estado = 'aprobada', decidida_por = auth.uid(), decidida_en = now(),
    motivo_sin_fiador = case when s.codeudor_id is null then trim(p_motivo_sin_fiador) end
  where id = s.id;
end $$;

create or replace function public.entregar_credito(p_solicitud uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.solicitudes; v_credito uuid; v_ea double precision; v_hoy date := privado.hoy();
  deuda record; v_saldo bigint := 0; v_capital_anterior bigint;
begin
  perform privado.exigir_rol('gerencia', 'administracion');
  select * into s from public.solicitudes where id = p_solicitud for update;
  if s.id is null or s.estado <> 'aprobada' then raise exception 'La solicitud no está aprobada o ya se entregó'; end if;
  v_ea := privado.tasa_de(s);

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
