import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_CLAVE
if (!url || !clave) throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_CLAVE. Mira .env.example')

export const supabase = createClient(url, clave)

/** Falla de la base o de la red, con un texto que se puede mostrar tal cual. */
export class Falla extends Error {}

type ErrorBase = { message: string; code?: string }

function explicar({ message, code }: ErrorBase) {
  if (/fetch|network|load failed/i.test(message)) return 'No hay conexión. Revisa el internet y vuelve a intentar.'
  // P0001 lo escriben nuestras funciones para la persona que usa la plataforma.
  if (code === 'P0001' || message.startsWith('No tienes permiso')) return message
  if (code === '42501') return 'No tienes permiso para hacer esto.'
  if (code === '23505') return 'Ese registro ya existe.'
  if (code?.startsWith('23') || code?.startsWith('22')) return 'Hay un dato que no es válido. Revisa el formulario.'
  return 'No se pudo completar. Vuelve a intentar en un momento.'
}

/** Espera la respuesta de Supabase y entrega los datos, o lanza una `Falla`. */
export async function pedir<T>(consulta: PromiseLike<{ data: T; error: ErrorBase | null }>): Promise<NonNullable<T>> {
  const { data, error } = await consulta
  if (error) {
    console.error(error)
    throw new Falla(explicar(error), { cause: error })
  }
  return data as NonNullable<T>
}

export const textoDe = (e: unknown) => (e instanceof Falla ? e.message : explicar({ message: String(e) }))
