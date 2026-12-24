import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_CLAVE
if (!url || !clave) throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_CLAVE. Mira .env.example')

/** Donde la librería guarda la sesión en el navegador. */
export const LUGAR_SESION = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
const ESPERA_MAXIMA = 20_000

export const supabase = createClient(url, clave, {
  auth: { storageKey: LUGAR_SESION },
  // Con mala señal una petición puede quedarse colgada para siempre.
  global: { fetch: (a, b) => fetch(a, { ...b, signal: b?.signal ?? AbortSignal.timeout(ESPERA_MAXIMA) }) },
})

/**
 * Falla de la base o de la red, con un texto que se puede mostrar tal cual.
 * - red: no se sabe si llegó; se puede reintentar.
 * - rechazo: la base lo revisó y dijo que no; reintentar no cambia nada.
 */
export class Falla extends Error {
  readonly tipo: 'red' | 'rechazo' | 'otra'
  constructor(mensaje: string, tipo: Falla['tipo'], causa?: unknown) {
    super(mensaje, { cause: causa })
    this.tipo = tipo
  }
}

type ErrorBase = { message: string; code?: string }

const sinRed = (causa?: unknown) => new Falla('No hay conexión. Revisa el internet y vuelve a intentar.', 'red', causa)

export function aFalla(e: unknown): Falla {
  if (e instanceof Falla) return e
  const { message = String(e), code } = (e ?? {}) as Partial<ErrorBase>
  if (/fetch|network|load failed|timed out|timeout|aborted/i.test(message)) return sinRed(e)
  // P0001 lo escriben nuestras funciones para la persona que usa la plataforma.
  if (code === 'P0001' || message.startsWith('No tienes permiso')) return new Falla(message, 'rechazo', e)
  if (code === '42501') return new Falla('No tienes permiso para hacer esto.', 'rechazo', e)
  if (code === '23505') return new Falla('Ese registro ya existe.', 'rechazo', e)
  if (code?.startsWith('23') || code?.startsWith('22')) return new Falla('Hay un dato que no es válido. Revisa el formulario.', 'rechazo', e)
  return new Falla('No se pudo completar. Vuelve a intentar en un momento.', 'otra', e)
}

export const textoDe = (e: unknown) => aFalla(e).message

/** Espera la respuesta de Supabase y entrega los datos, o lanza una `Falla`. */
export async function pedir<T>(consulta: PromiseLike<{ data: T; error: ErrorBase | null }>): Promise<NonNullable<T>> {
  const { data, error } = await consulta
  if (error) {
    console.error(error)
    throw aFalla(error)
  }
  return data as NonNullable<T>
}

/**
 * Sin red y con el pase vencido, la librería enviaría la petición como visitante y la
 * base la rechazaría. Eso haría ver como rechazado un cobro que solo está esperando señal.
 */
export async function exigirConexion() {
  if (!navigator.onLine) throw sinRed()
  const limite = new Promise<null>((listo) => setTimeout(listo, 8000, null))
  const sesion = await Promise.race([supabase.auth.getSession().then((r) => r.data.session, () => null), limite])
  if (!sesion) throw sinRed()
}
