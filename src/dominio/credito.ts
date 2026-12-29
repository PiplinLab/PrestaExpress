import type { Pesos } from './dinero'
import { hoy, sumarDias, type Fecha } from './fechas'

export const FRECUENCIAS = {
  diario: { nombre: 'Todos los días', dias: 1 },
  semanal: { nombre: 'Cada semana', dias: 7 },
  quincenal: { nombre: 'Cada quincena', dias: 15 },
  mensual: { nombre: 'Cada mes', dias: 30 },
} as const

export type Frecuencia = keyof typeof FRECUENCIAS

/** Cuándo paga: la fecha del primer pago y, en mensual y quincenal, el día del mes. */
export type DiasDePago = {
  frecuencia: Frecuencia
  primerPago: Fecha
  /** Mensual: el día del mes. Quincenal: el primero de los dos; el otro es 15 días después. */
  diaPago: number | null
}

const SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const diaDe = (f: Fecha) => Number(f.slice(8))
const ultimoDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
/** `mes` empieza en 0 y puede pasar de 11. Si el mes no tiene ese día, usa el último. */
const enElMes = (anio: number, mes: number, dia: number): Fecha => {
  const a = anio + Math.floor(mes / 12)
  const m = ((mes % 12) + 12) % 12
  return new Date(Date.UTC(a, m, Math.min(dia, ultimoDelMes(a, m)))).toISOString().slice(0, 10)
}

/** Fecha del pago número `n`. Mismo cálculo que `privado.fecha_pago` en la base. */
export function fechaDePago({ frecuencia, primerPago, diaPago }: DiasDePago, n: number): Fecha {
  if (frecuencia === 'diario') return sumarDias(primerPago, n - 1)
  if (frecuencia === 'semanal') return sumarDias(primerPago, 7 * (n - 1))
  const anio = Number(primerPago.slice(0, 4))
  const mes = Number(primerPago.slice(5, 7)) - 1
  const dia = diaPago ?? diaDe(primerPago)
  if (frecuencia === 'mensual') return enElMes(anio, mes + n - 1, dia)
  const puesto = diaDe(primerPago) > 15 ? n : n - 1
  return enElMes(anio, mes + Math.floor(puesto / 2), puesto % 2 === 1 ? dia + 15 : dia)
}

/** Las próximas fechas que caen en el día de pago elegido, para escoger el primer pago. */
export function proximasFechas(frecuencia: Frecuencia, dia: number, desde: Fecha, cuantas = 4): Fecha[] {
  const fechas: Fecha[] = []
  for (let i = 1; fechas.length < cuantas && i < 400; i++) {
    const f = sumarDias(desde, i)
    if (frecuencia === 'diario') fechas.push(f)
    else if (frecuencia === 'semanal') {
      if (new Date(`${f}T00:00:00Z`).getUTCDay() === dia) fechas.push(f)
    } else {
      const [anio, mes] = [Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1]
      if (f === enElMes(anio, mes, dia) || (frecuencia === 'quincenal' && f === enElMes(anio, mes, dia + 15))) fechas.push(f)
    }
  }
  return fechas
}

/** El primer pago normal: el primero que deja pasar al menos medio periodo. */
export const primerPagoSugerido = (frecuencia: Frecuencia, dia: number, desde: Fecha): Fecha =>
  proximasFechas(frecuencia, dia, sumarDias(desde, Math.floor(FRECUENCIAS[frecuencia].dias / 2)), 1)[0]!

/** "Cada mes, el 5", "El 1 y el 16", "Cada sábado". */
export function cuandoPaga(c: { frecuencia: Frecuencia; primerPago: Fecha | null; diaPago: number | null }): string {
  if (c.frecuencia === 'diario') return 'Todos los días'
  if (!c.primerPago) return FRECUENCIAS[c.frecuencia].nombre
  if (c.frecuencia === 'semanal') return `Cada ${SEMANA[new Date(`${c.primerPago}T00:00:00Z`).getUTCDay()]}`
  if (c.frecuencia === 'mensual') return `Cada mes, el ${c.diaPago}`
  return `El ${c.diaPago} y el ${(c.diaPago ?? 0) + 15}`
}

export type DatosPlan = DiasDePago & {
  capital: Pesos
  /** Interés simple por día sobre el capital inicial. 0.001 es 0,1 % diario. */
  tasaDiaria: number
  plazoDias: number
  numCuotas: number
}

export type Cuota = { numero: number; vence: Fecha; valor: Pesos }

export type Plan = { cuotas: Cuota[]; valorCuota: Pesos; interes: Pesos; total: Pesos }

/** Las cuotas suben al mil siguiente, como en el Excel: 4 cuotas de $163.000. */
const REDONDEO_CUOTA = 1000

/** Cuotas que normalmente caben en el plazo: 30 días por semana son 4, 90 días son 12. */
export const cuotasDelPlazo = (plazoDias: number, frecuencia: Frecuencia) =>
  Math.max(1, Math.floor(plazoDias / FRECUENCIAS[frecuencia].dias))

/**
 * Arma el plan de pagos. Las cuotas suman exactamente el total: la última
 * absorbe la diferencia del redondeo.
 */
export function crearPlan(c: DatosPlan): Plan {
  if (!Number.isSafeInteger(c.capital) || c.capital <= 0) throw new RangeError('El capital debe ser mayor que cero')
  if (!Number.isInteger(c.plazoDias) || c.plazoDias <= 0) throw new RangeError('El plazo debe ser mayor que cero')
  if (!Number.isInteger(c.numCuotas) || c.numCuotas <= 0) throw new RangeError('El número de cuotas debe ser mayor que cero')
  if (!Number.isFinite(c.tasaDiaria) || c.tasaDiaria < 0) throw new RangeError('La tasa no puede ser negativa')

  const interes = Math.round(c.capital * c.tasaDiaria * c.plazoDias)
  const total = c.capital + interes
  const valorCuota = Math.min(total, Math.ceil(total / c.numCuotas / REDONDEO_CUOTA) * REDONDEO_CUOTA)

  const cuotas: Cuota[] = []
  let falta = total
  for (let numero = 1; falta > 0; numero++) {
    const valor = numero === c.numCuotas ? falta : Math.min(valorCuota, falta)
    cuotas.push({ numero, vence: fechaDePago(c, numero), valor })
    falta -= valor
  }
  return { cuotas, valorCuota, interes, total }
}

/** Tasa diaria de una tasa mensual (0.05 es 5 %), con los decimales que guarda la base. */
export const diariaDeMensual = (mensual: number) => Number((mensual / 30).toFixed(10))

/** Interés mensual en porcentaje, para mostrarlo: 20, 12.5. */
export const mensualDe = (tasaDiaria: number) => Math.round(tasaDiaria * 30 * 10_000) / 100

/** Crédito de solo interés: cada fecha cobra el interés completo sobre el capital que debe. */
export const interesDelPeriodo = (capital: Pesos, tasaDiaria: number, frecuencia: Frecuencia): Pesos =>
  Math.round(capital * tasaDiaria * FRECUENCIAS[frecuencia].dias)

/** Cuánto de un pago es interés, con la proporción del préstamo. La base hace su propio reparto. */
export const parteInteres = (valor: Pesos, interes: Pesos, total: Pesos): Pesos => (total > 0 ? Math.round((valor * interes) / total) : 0)

export type EstadoCredito = 'al_dia' | 'atrasado' | 'vencido' | 'pagado'

export function estadoDe(c: { saldo: Pesos; atrasado: Pesos; termina: Fecha | null }, fecha: Fecha): EstadoCredito {
  if (c.saldo === 0) return 'pagado'
  if (c.termina && c.termina < fecha) return 'vencido'
  return c.atrasado > 0 ? 'atrasado' : 'al_dia'
}

type Acordado = Omit<DiasDePago, 'primerPago'> & {
  capital: Pesos; tasaDiaria: number; plazoDias: number | null; numCuotas: number | null; primerPago: Fecha | null
}

/** Lo que el cliente va a pagar, para mostrarlo antes de entregar. */
export function calcular(c: Acordado) {
  if (c.plazoDias === null) return { cuota: interesDelPeriodo(c.capital, c.tasaDiaria, c.frecuencia), plan: null }
  const plan = crearPlan({
    ...c, plazoDias: c.plazoDias,
    primerPago: c.primerPago ?? sumarDias(hoy(), FRECUENCIAS[c.frecuencia].dias),
    // Las solicitudes viejas no guardaban el número de cuotas.
    numCuotas: c.numCuotas ?? Math.ceil(c.plazoDias / FRECUENCIAS[c.frecuencia].dias),
  })
  return { cuota: plan.valorCuota, plan }
}
