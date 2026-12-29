import { diaDeLaSemana, fechaConDia, fechaCorta, nombreDelMes, sumarDias, type Fecha } from './fechas'

export const PERIODOS = { dia: 'Día', semana: 'Semana', quincena: 'Quincena', mes: 'Mes' } as const
export type Periodo = keyof typeof PERIODOS
export type Tramo = { desde: Fecha; hasta: Fecha; nombre: string }

const primero = (f: Fecha): Fecha => `${f.slice(0, 7)}-01`
const finDeMes = (f: Fecha): Fecha => sumarDias(primero(sumarDias(primero(f), 32)), -1)

/** El día, la semana (de lunes a domingo), la quincena (1 al 15 y 16 al final) o el mes que contiene la fecha. */
export function tramoDe(periodo: Periodo, f: Fecha): Tramo {
  if (periodo === 'dia') return { desde: f, hasta: f, nombre: fechaConDia(f) }
  if (periodo === 'semana') {
    const desde = sumarDias(f, -((diaDeLaSemana(f) + 6) % 7))
    const hasta = sumarDias(desde, 6)
    return { desde, hasta, nombre: `${fechaCorta(desde)} al ${fechaCorta(hasta)}` }
  }
  const mes = nombreDelMes(f)
  if (periodo === 'mes') return { desde: primero(f), hasta: finDeMes(f), nombre: mes }
  const mitad = `${f.slice(0, 7)}-15`
  return f <= mitad
    ? { desde: primero(f), hasta: mitad, nombre: `1 al 15 de ${mes}` }
    : { desde: sumarDias(mitad, 1), hasta: finDeMes(f), nombre: `16 al ${Number(finDeMes(f).slice(8))} de ${mes}` }
}

export const vecino = (periodo: Periodo, t: Tramo, hacia: -1 | 1): Tramo => tramoDe(periodo, hacia === 1 ? sumarDias(t.hasta, 1) : sumarDias(t.desde, -1))
