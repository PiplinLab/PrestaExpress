import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

/** Lo mínimo que Supabase trae de fábrica y las migraciones dan por hecho. */
const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select jsonb_build_object('aal', current_setting('request.jwt.claim.aal', true)) $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant select, insert on storage.objects to authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`

const carpeta = new URL('../migrations/', import.meta.url)

export async function crearBase() {
  const db = new PGlite()
  await db.exec(SUPABASE)
  for (const archivo of readdirSync(carpeta).sort()) await db.exec(readFileSync(new URL(archivo, carpeta), 'utf8'))
  return db
}

/** Ejecuta una consulta con los permisos de un usuario; sin usuario, como visitante anónimo. `aal2` es con doble factor. */
export function como(db: PGlite, usuario: string | null, aal: 'aal1' | 'aal2' = 'aal2') {
  return async <T = Record<string, unknown>>(sql: string, valores: unknown[] = []): Promise<T[]> =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [usuario ?? ''])
      await tx.query(`select set_config('request.jwt.claim.aal', $1, true)`, [aal])
      await tx.exec(`set local role ${usuario ? 'authenticated' : 'anon'}`)
      return (await tx.query<T>(sql, valores)).rows
    })
}
