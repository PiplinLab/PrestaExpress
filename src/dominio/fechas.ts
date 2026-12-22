/** Fecha de calendario en formato AAAA-MM-DD, sin hora ni zona horaria. */
export type Fecha = string

const MS_DIA = 86_400_000
const enColombia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' })
const corta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const larga = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

const aMs = (f: Fecha) => Date.parse(`${f}T00:00:00Z`)

/** El día de hoy en Colombia, sin importar la zona horaria del equipo. */
export const hoy = (ahora = new Date()): Fecha => enColombia.format(ahora)

export const sumarDias = (f: Fecha, dias: number): Fecha =>
  new Date(aMs(f) + dias * MS_DIA).toISOString().slice(0, 10)

export const diasEntre = (desde: Fecha, hasta: Fecha): number => Math.round((aMs(hasta) - aMs(desde)) / MS_DIA)

export const fechaCorta = (f: Fecha) => corta.format(aMs(f))
export const fechaLarga = (f: Fecha) => larga.format(aMs(f))
