-- Quién puede ver qué. Nadie escribe directo en las tablas del negocio: los
-- cambios pasan por las funciones de la migración siguiente.

create schema privado;
grant usage on schema privado to authenticated;

create function privado.hoy() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Bogota')::date
$$;

-- Nulo si la persona no es usuaria o está desactivada.
create function privado.mi_rol() returns public.rol
language sql stable security definer set search_path = '' as $$
  select rol from public.usuarios where id = (select auth.uid()) and activo
$$;

-- Gerencia y administración ven todas las zonas; los demás, las asignadas.
create function privado.mis_zonas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.zonas where privado.mi_rol() in ('gerencia', 'administracion')
  union
  select zona_id from public.usuario_zona
  where usuario_id = (select auth.uid()) and privado.mi_rol() is not null
$$;

-- Personas con una solicitud o un crédito, como cliente o codeudor, en mis zonas.
create function privado.mis_personas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.personas where privado.mi_rol() in ('gerencia', 'administracion')
  union
  select unnest(array[persona_id, codeudor_id]) from public.solicitudes where zona_id in (select privado.mis_zonas())
  union
  select unnest(array[persona_id, codeudor_id]) from public.creditos where zona_id in (select privado.mis_zonas())
$$;

create function privado.mis_creditos() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.creditos where zona_id in (select privado.mis_zonas())
$$;

do $$
declare t text;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on sequence public.codigo_credito from anon, authenticated;

create policy ver on public.zonas for select to authenticated using (id in (select privado.mis_zonas()));
create policy ver on public.usuarios for select to authenticated
  using (id = (select auth.uid()) or (select privado.mi_rol()) in ('gerencia', 'administracion'));
create policy ver on public.usuario_zona for select to authenticated
  using (usuario_id = (select auth.uid()) or (select privado.mi_rol()) in ('gerencia', 'administracion'));
create policy ver on public.topes_tasa for select to authenticated using ((select privado.mi_rol()) is not null);
create policy ver on public.ajustes for select to authenticated using ((select privado.mi_rol()) is not null);
create policy ver on public.creditos_historicos for select to authenticated
  using ((select privado.mi_rol()) in ('gerencia', 'administracion'));
create policy ver on public.personas for select to authenticated using (id in (select privado.mis_personas()));
create policy ver on public.solicitudes for select to authenticated using (zona_id in (select privado.mis_zonas()));
create policy ver on public.creditos for select to authenticated using (zona_id in (select privado.mis_zonas()));
create policy ver on public.condiciones for select to authenticated using (credito_id in (select privado.mis_creditos()));
create policy ver on public.cuotas for select to authenticated using (credito_id in (select privado.mis_creditos()));
create policy ver on public.pagos for select to authenticated using (credito_id in (select privado.mis_creditos()));
create policy ver on public.pago_anulaciones for select to authenticated using (
  pago_id in (select p.id from public.pagos p where p.credito_id in (select privado.mis_creditos())));
create policy ver on public.pago_validaciones for select to authenticated using (
  pago_id in (select p.id from public.pagos p where p.credito_id in (select privado.mis_creditos())));
create policy ver on public.visitas for select to authenticated using (credito_id in (select privado.mis_creditos()));
create policy ver on public.cuadres for select to authenticated using (zona_id in (select privado.mis_zonas()));
create policy ver on public.autorizaciones for select to authenticated using (persona_id in (select privado.mis_personas()));
create policy ver on public.movimientos_caja for select to authenticated
  using ((select privado.mi_rol()) in ('gerencia', 'administracion'));
create policy ver on public.documentos for select to authenticated
  using ((select privado.mi_rol()) in ('gerencia', 'administracion'));
create policy ver on public.auditoria for select to authenticated using ((select privado.mi_rol()) = 'gerencia');

-- Configuración que gerencia sí edita directo. Todo queda en la auditoría.
grant insert, update on public.zonas, public.usuarios, public.topes_tasa to authenticated;
grant insert, delete on public.usuario_zona to authenticated;
grant update (mora_activa, mora_parte_cobrador) on public.ajustes to authenticated;
create policy editar on public.ajustes for update to authenticated
  using ((select privado.mi_rol()) = 'gerencia') with check ((select privado.mi_rol()) = 'gerencia');
create policy crear on public.zonas for insert to authenticated with check ((select privado.mi_rol()) = 'gerencia');
create policy editar on public.zonas for update to authenticated
  using ((select privado.mi_rol()) = 'gerencia') with check ((select privado.mi_rol()) = 'gerencia');
create policy crear on public.usuarios for insert to authenticated with check ((select privado.mi_rol()) = 'gerencia');
create policy editar on public.usuarios for update to authenticated
  using ((select privado.mi_rol()) = 'gerencia') with check ((select privado.mi_rol()) = 'gerencia');
create policy crear on public.topes_tasa for insert to authenticated with check ((select privado.mi_rol()) = 'gerencia');
create policy editar on public.topes_tasa for update to authenticated
  using ((select privado.mi_rol()) = 'gerencia') with check ((select privado.mi_rol()) = 'gerencia');
create policy crear on public.usuario_zona for insert to authenticated with check ((select privado.mi_rol()) = 'gerencia');
create policy quitar on public.usuario_zona for delete to authenticated using ((select privado.mi_rol()) = 'gerencia');

create function privado.auditar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auditoria (usuario_id, tabla, accion, antes, despues)
  values (
    auth.uid(), tg_table_name, lower(tg_op),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end $$;

-- Vale también para la clave de servicio, que se salta los permisos por fila.
create function privado.impedir_cambio() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Los registros de % no se modifican ni se borran', tg_table_name using errcode = 'restrict_violation';
end $$;

do $$
declare t text;
begin
  foreach t in array array['ajustes', 'creditos_historicos', 'zonas', 'usuarios', 'usuario_zona', 'personas', 'topes_tasa', 'solicitudes', 'creditos',
    'condiciones', 'pagos', 'pago_validaciones', 'pago_anulaciones', 'visitas', 'cuadres', 'movimientos_caja', 'documentos', 'autorizaciones'] loop
    execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function privado.auditar()', t);
  end loop;
  foreach t in array array['condiciones', 'cuotas', 'pagos', 'pago_validaciones', 'pago_anulaciones', 'visitas', 'cuadres',
    'movimientos_caja', 'autorizaciones', 'auditoria'] loop
    execute format('create trigger fijo before update or delete on public.%I for each row execute function privado.impedir_cambio()', t);
    execute format('create trigger fijo_todo before truncate on public.%I for each statement execute function privado.impedir_cambio()', t);
  end loop;
end $$;

-- Firmas y documentos: privados. Ruta: <zona>/<solicitud>/<archivo>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expedientes', 'expedientes', false, 10485760, array['image/png', 'image/jpeg', 'application/pdf']);

create policy subir_expediente on storage.objects for insert to authenticated with check (
  bucket_id = 'expedientes' and (storage.foldername(name))[1] in (select z::text from privado.mis_zonas() z));
create policy ver_expediente on storage.objects for select to authenticated using (
  bucket_id = 'expedientes' and (select privado.mi_rol()) in ('gerencia', 'administracion'));
