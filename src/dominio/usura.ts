import type { Fecha } from './fechas'

/**
 * Topes de usura, efectivo anual. La Superfinanciera los cambia cada mes, así
 * que van a pasar a la base de datos con su fecha de vigencia.
 * Resolución 1908 de 2026: https://www.superfinanciera.gov.co/publicaciones/10116342/
 */
export const TOPES = {
  desde: '2026-12-01' as Fecha,
  hasta: '2026-12-31' as Fecha,
  modalidades: {
    consumo: { nombre: 'Consumo y ordinario', tope: 0.2927 },
    bajo_monto: { nombre: 'Consumo de bajo monto', tope: 0.7319 },
    productivo_urbano: { nombre: 'Productivo urbano', tope: 0.6467 },
    popular_urbano: { nombre: 'Popular productivo urbano', tope: 0.9191 },
  },
} as const

export type Modalidad = keyof typeof TOPES.modalidades

export const superaTope = (tasaEA: number, modalidad: Modalidad) => tasaEA > TOPES.modalidades[modalidad].tope
