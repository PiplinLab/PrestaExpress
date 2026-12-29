-- Doble factor obligatorio en la base y las consultas que arman las pantallas.

-- Gerencia y administración no tienen ningún permiso hasta entrar con el código
-- de su aplicación, aunque alguien use la clave por fuera de la plataforma.
create or replace function privado.mi_rol() returns public.rol
language sql stable security definer set search_path = '' as $$
  select rol from public.usuarios
  where id = (select auth.uid()) and activo
    and (rol not in ('gerencia', 'administracion') or (select auth.jwt()) ->> 'aal' = 'aal2')
$$;

-- Lo que toca cobrar en una fecha: lo atrasado más lo que vence ese día.
create function privado.por_cobrar(p_credito uuid, p_fecha date) returns bigint
language sql stable security definer set search_path = '' as $$
  -- La cuota que vence hoy cuenta como atrasada mañana, si nadie paga.
  select case when k.tipo = 'solo_interes'
    then greatest(0, privado.interes_causado(c.id, c.desembolso + greatest(0, p_fecha - c.desembolso) / privado.dias(k.frecuencia) * privado.dias(k.frecuencia)) - s.interes_pagado)
    else greatest(0, (select coalesce(sum(q.valor), 0) from public.cuotas q where q.credito_id = c.id and q.vence <= p_fecha) - s.capital_pagado - s.interes_pagado)
  end::bigint
  from public.creditos c join public.condiciones k on k.credito_id = c.id
  cross join lateral privado.situacion(c.id, p_fecha) s where c.id = p_credito
$$;

-- Todo lo que las pantallas muestran en listas, en una sola consulta.
-- Corre con los permisos de quien la llama: cada uno recibe solo sus zonas.
create function public.tablero() returns jsonb
language sql stable set search_path = '' as $$
  with dia as (select privado.hoy() as hoy)
  select jsonb_build_object(
    'zonas', (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'nombre', z.nombre, 'activa', z.activa) order by z.nombre), '[]') from public.zonas z),
    'topes', (select coalesce(jsonb_object_agg(t.modalidad, t.tope), '{}') from public.topes_tasa t, dia where dia.hoy between t.desde and t.hasta),
    'creditos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'codigo', c.codigo, 'zonaId', c.zona_id, 'desembolso', c.desembolso, 'enRecuperacion', c.en_recuperacion,
        'cliente', jsonb_build_object('id', p.id, 'cedula', p.cedula, 'nombre', p.nombre, 'telefono', p.telefono,
          'direccion', p.direccion, 'ocupacion', p.ocupacion),
        'codeudor', (select jsonb_build_object('id', f.id, 'cedula', f.cedula, 'nombre', f.nombre, 'telefono', f.telefono,
          'direccion', f.direccion, 'ocupacion', f.ocupacion) from public.personas f where f.id = c.codeudor_id),
        'tipo', k.tipo, 'capital', k.capital, 'tasaDiaria', k.tasa_diaria, 'tasaEA', k.tasa_ea, 'plazoDias', k.plazo_dias,
        'frecuencia', k.frecuencia, 'modalidad', k.modalidad,
        'termina', q.termina, 'cuotas', q.cuotas, 'total', q.total,
        'valorCuota', coalesce(q.valor_cuota, round(s.saldo_capital * k.tasa_diaria * privado.dias(k.frecuencia))),
        'saldo', s.saldo, 'saldoCapital', s.saldo_capital, 'pagado', s.capital_pagado + s.interes_pagado,
        'atrasado', s.atrasado, 'diasAtraso', s.dias_mora, 'llamar', s.llamar,
        'porCobrar', case when s.saldo > 0 then privado.por_cobrar(c.id, dia.hoy) else 0 end,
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
        'frecuencia', s.frecuencia, 'modalidad', s.modalidad, 'renuevaId', s.renueva_id,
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

-- Días con dinero que todavía no tienen cuadre.
create view public.dias_abiertos with (security_invoker = true) as
select x.zona_id, x.fecha, sum(x.efectivo)::bigint as efectivo, sum(x.transferencia)::bigint as transferencia,
  sum(x.entregado)::bigint as entregado, sum(x.sin_validar)::int as sin_validar
from (
  select c.zona_id, p.fecha_caja as fecha, case when p.medio = 'efectivo' then p.valor else 0 end as efectivo,
    case when p.medio = 'transferencia' then p.valor else 0 end as transferencia, 0 as entregado,
    case when exists (select 1 from public.pago_validaciones v where v.pago_id = p.id) then 0 else 1 end as sin_validar
  from public.pagos p join public.creditos c on c.id = p.credito_id
  where p.medio in ('efectivo', 'transferencia') and not exists (select 1 from public.pago_anulaciones a where a.pago_id = p.id)
  union all
  select zona_id, desembolso, 0, 0, entregado, 0 from public.creditos where entregado > 0 and entregado_por is not null
) x
where not exists (select 1 from public.cuadres q where q.zona_id = x.zona_id and q.fecha = x.fecha)
group by x.zona_id, x.fecha;

---------------------------------------------------------------- personas con acceso

-- La cuenta (correo y clave) se crea en Supabase. Aquí gerencia le da nombre, rol y zonas.
create function public.dar_acceso(p_correo text, p_nombre text, p_rol public.rol, p_activo boolean, p_zonas uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform privado.exigir_rol('gerencia');
  select id into v_id from auth.users where lower(email) = lower(trim(p_correo)) and email_confirmed_at is not null;
  if v_id is null then raise exception 'No hay una cuenta confirmada con ese correo. Créala primero en Supabase'; end if;
  if v_id = auth.uid() and (p_rol <> 'gerencia' or not p_activo) then
    raise exception 'No puedes quitarte el acceso de gerencia a ti mismo';
  end if;
  if trim(coalesce(p_nombre, '')) = '' then raise exception 'Escribe el nombre'; end if;
  insert into public.usuarios (id, nombre, rol, activo) values (v_id, trim(p_nombre), p_rol, p_activo)
  on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = excluded.activo;
  delete from public.usuario_zona where usuario_id = v_id and zona_id <> all (coalesce(p_zonas, '{}'));
  insert into public.usuario_zona (usuario_id, zona_id) select v_id, unnest(p_zonas) on conflict do nothing;
  return v_id;
end $$;

create function public.accesos() returns table (id uuid, correo text, nombre text, rol public.rol, activo boolean, zonas uuid[])
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_rol('gerencia');
  return query select u.id, a.email::text, u.nombre, u.rol, u.activo,
    array(select z.zona_id from public.usuario_zona z where z.usuario_id = u.id)
  from public.usuarios u join auth.users a on a.id = u.id order by u.nombre;
end $$;

revoke all on public.dias_abiertos from anon, authenticated;
grant select on public.dias_abiertos to authenticated;
revoke execute on function privado.por_cobrar(uuid, date), public.tablero(), public.accesos(),
  public.dar_acceso(text, text, public.rol, boolean, uuid[]) from public, anon, authenticated;
grant execute on function privado.hoy(), privado.dias(public.frecuencia), privado.por_cobrar(uuid, date), public.tablero(),
  public.accesos(), public.dar_acceso(text, text, public.rol, boolean, uuid[]) to authenticated;
