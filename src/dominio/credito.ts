import type { Pesos } from './dinero'
import { diasEntre, sumarDias, type Fecha } from './fechas'

export const FRECUENCIAS = {
  diario: { nombre: 'Diario', dias: 1 },
  semanal: { nombre: 'Semanal', dias: 7 },
  quincenal: { nombre: 'Quincenal', dias: 15 },
  mensual: { nombre: 'Mensual', dias: 30 },
} as const

export type Frecuencia = keyof typeof FRECUENCIAS

export type Condiciones = {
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
export function crearPlan(c: Condiciones, desembolso: Fecha): Plan {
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

export type EstadoCredito = 'al_dia' | 'en_mora' | 'vencido' | 'pagado'

export type Situacion = {
  estado: EstadoCredito
  pagado: Pesos
  saldo: Pesos
  /** Lo que debía haber pagado hasta ayer y no ha pagado. */
  atrasado: Pesos
  /** Días desde la cuota sin cubrir más antigua. */
  diasMora: number
  cuotasPagadas: number
  /** Lo que hay que cobrar hoy: lo atrasado más la cuota que vence hoy. */
  porCobrarHoy: Pesos
  proxima: Cuota | null
}

/** Los pagos cubren las cuotas en orden, de la más antigua a la más nueva. */
export function situacion(plan: Plan, pagado: Pesos, fecha: Fecha): Situacion {
  let cubierto = pagado
  let cuotasPagadas = 0
  let atrasado = 0
  let venceHoy = 0
  let primeraSinCubrir: Cuota | null = null

  for (const q of plan.cuotas) {
    const falta = q.valor - Math.min(q.valor, cubierto)
    cubierto -= q.valor - falta
    if (falta === 0) {
      cuotasPagadas++
      continue
    }
    primeraSinCubrir ??= q
    if (q.vence < fecha) atrasado += falta
    else if (q.vence === fecha) venceHoy += falta
  }

  const saldo = Math.max(0, plan.total - pagado)
  const ultima = plan.cuotas.at(-1)
  const diasMora = atrasado > 0 && primeraSinCubrir ? diasEntre(primeraSinCubrir.vence, fecha) : 0
  const estado: EstadoCredito =
    saldo === 0 ? 'pagado' : ultima && ultima.vence < fecha ? 'vencido' : atrasado > 0 ? 'en_mora' : 'al_dia'

  return { estado, pagado, saldo, atrasado, diasMora, cuotasPagadas, porCobrarHoy: atrasado + venceHoy, proxima: primeraSinCubrir }
}
