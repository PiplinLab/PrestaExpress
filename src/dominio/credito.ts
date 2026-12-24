import type { Pesos } from './dinero'
import { diasEntre, hoy, sumarDias, type Fecha } from './fechas'

export const FRECUENCIAS = {
  diario: { nombre: 'Diario', dias: 1 },
  semanal: { nombre: 'Semanal', dias: 7 },
  quincenal: { nombre: 'Quincenal', dias: 15 },
  mensual: { nombre: 'Mensual', dias: 30 },
} as const

export type Frecuencia = keyof typeof FRECUENCIAS

export type DatosPlan = {
  capital: Pesos
  /** Interés simple por día sobre el capital inicial. 0.001 es 0,1 % diario. */
  tasaDiaria: number
  plazoDias: number
  frecuencia: Frecuencia
}

export type Cuota = { numero: number; vence: Fecha; valor: Pesos }

export type Plan = { cuotas: Cuota[]; valorCuota: Pesos; interes: Pesos; total: Pesos }

/** Las cuotas se cobran en efectivo, así que se redondean hacia arriba a la moneda de $100. */
const REDONDEO_CUOTA = 100

/**
 * Arma el plan de pagos. Las cuotas suman exactamente el total: la última
 * absorbe la diferencia del redondeo.
 */
export function crearPlan(c: DatosPlan, desembolso: Fecha): Plan {
  if (!Number.isSafeInteger(c.capital) || c.capital <= 0) throw new RangeError('El capital debe ser mayor que cero')
  if (!Number.isInteger(c.plazoDias) || c.plazoDias <= 0) throw new RangeError('El plazo debe ser mayor que cero')
  if (!Number.isFinite(c.tasaDiaria) || c.tasaDiaria < 0) throw new RangeError('La tasa no puede ser negativa')

  const { dias } = FRECUENCIAS[c.frecuencia]
  const interes = Math.round(c.capital * c.tasaDiaria * c.plazoDias)
  const total = c.capital + interes
  const cantidad = Math.ceil(c.plazoDias / dias)
  const valorCuota = Math.min(total, Math.ceil(total / cantidad / REDONDEO_CUOTA) * REDONDEO_CUOTA)

  const cuotas: Cuota[] = []
  let falta = total
  for (let numero = 1; falta > 0; numero++) {
    const valor = numero === cantidad ? falta : Math.min(valorCuota, falta)
    cuotas.push({ numero, vence: sumarDias(desembolso, Math.min(numero * dias, c.plazoDias)), valor })
    falta -= valor
  }
  return { cuotas, valorCuota, interes, total }
}

/**
 * Tasa efectiva anual real del plan (0.25 es 25 % E.A.): la que iguala lo
 * entregado con lo que se va recibiendo. Es la que se compara con la usura.
 */
export function tasaEfectivaAnual(capital: Pesos, plan: Plan, desembolso: Fecha): number {
  if (plan.interes === 0) return 0
  const flujos = plan.cuotas.map((q) => ({ t: diasEntre(desembolso, q.vence), v: q.valor }))
  const valorPresente = (r: number) => flujos.reduce((s, f) => s + f.v / (1 + r) ** f.t, 0)
  let bajo = 0
  let alto = 1
  while (valorPresente(alto) > capital) alto *= 2
  for (let i = 0; i < 100; i++) {
    const medio = (bajo + alto) / 2
    if (valorPresente(medio) > capital) bajo = medio
    else alto = medio
  }
  return (1 + (bajo + alto) / 2) ** 365 - 1
}

/** Tasa diaria de una tasa mensual (0.05 es 5 %), con los decimales que guarda la base. */
export const diariaDeMensual = (mensual: number) => Number((mensual / 30).toFixed(10))

/** Crédito de solo interés: se paga cada periodo y el capital baja solo con abonos. */
export function soloInteres(capital: Pesos, tasaDiaria: number, frecuencia: Frecuencia) {
  const { dias } = FRECUENCIAS[frecuencia]
  return { cuota: Math.round(capital * tasaDiaria * dias), tasaEA: (1 + tasaDiaria * dias) ** (365 / dias) - 1 }
}

export type EstadoCredito = 'al_dia' | 'atrasado' | 'vencido' | 'pagado'

export function estadoDe(c: { saldo: Pesos; atrasado: Pesos; termina: Fecha | null }, fecha: Fecha): EstadoCredito {
  if (c.saldo === 0) return 'pagado'
  if (c.termina && c.termina < fecha) return 'vencido'
  return c.atrasado > 0 ? 'atrasado' : 'al_dia'
}

/** Lo que el cliente va a pagar, para mostrarlo antes de entregar. La base hace su propio cálculo. */
export function calcular(c: { tipo: string; capital: Pesos; tasaDiaria: number; plazoDias: number | null; frecuencia: Frecuencia }) {
  if (c.plazoDias === null) {
    const { cuota, tasaEA } = soloInteres(c.capital, c.tasaDiaria, c.frecuencia)
    return { cuota, tasaEA, cantidad: null, total: null }
  }
  const plan = crearPlan({ ...c, plazoDias: c.plazoDias }, hoy())
  return { cuota: plan.valorCuota, tasaEA: tasaEfectivaAnual(c.capital, plan, hoy()), cantidad: plan.cuotas.length, total: plan.total }
}
