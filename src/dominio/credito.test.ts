import { describe, expect, it } from 'vitest'
import {
  crearPlan, cuandoPaga, cuotasDelPlazo, diariaDeMensual, estadoDe, fechaDePago, interesDelPeriodo, mensualDe, parteInteres, primerPagoSugerido,
  proximasFechas, type Frecuencia,
} from './credito'
import { leerPesos, pesos } from './dinero'
import { hoy, sumarDias } from './fechas'

const DIAS: Record<Frecuencia, number | null> = { diario: null, semanal: null, quincenal: 10, mensual: 10 }

describe('crearPlan', () => {
  it('las cuotas suman exactamente el total en todas las combinaciones', () => {
    for (const frecuencia of Object.keys(DIAS) as Frecuencia[])
      for (const capital of [50, 100_000, 333_333, 1_500_000])
        for (const numCuotas of [1, 4, 30, 45])
          for (const tasaDiaria of [0, 0.0004, 0.005]) {
            const plan = crearPlan({ capital, tasaDiaria, plazoDias: 30, numCuotas, frecuencia, primerPago: '2026-01-10', diaPago: DIAS[frecuencia] })
            expect(plan.cuotas.reduce((s, q) => s + q.valor, 0)).toBe(plan.total)
            expect(plan.cuotas.every((q) => q.valor > 0)).toBe(true)
            expect(plan.cuotas.length).toBeLessThanOrEqual(numCuotas)
          }
  })

  it('los ejemplos del negocio: 5 millones al 10 % por 3 meses son 6 y medio en 12 cuotas', () => {
    const plan = crearPlan({ capital: 5_000_000, tasaDiaria: diariaDeMensual(0.1), plazoDias: 90, numCuotas: 12, frecuencia: 'semanal', primerPago: '2026-01-10', diaPago: null })
    expect(plan).toMatchObject({ interes: 1_500_000, total: 6_500_000, valorCuota: 542_000 })
    expect(plan.cuotas).toHaveLength(12)
    expect(parteInteres(plan.total, plan.interes, plan.total)).toBe(1_500_000)
  })

  it('500 mil al 30 % en 4 cuotas son 4 de 163 mil, con la última más baja', () => {
    const plan = crearPlan({ capital: 500_000, tasaDiaria: diariaDeMensual(0.3), plazoDias: 30, numCuotas: 4, frecuencia: 'semanal', primerPago: '2026-01-10', diaPago: null })
    expect(plan.cuotas.map((q) => q.valor)).toEqual([163_000, 163_000, 163_000, 161_000])
  })

  it('rechaza valores inválidos', () => {
    const base = { capital: 100_000, tasaDiaria: 0, plazoDias: 30, numCuotas: 30, frecuencia: 'diario', primerPago: '2026-01-10', diaPago: null } as const
    expect(() => crearPlan({ ...base, capital: 0 })).toThrow()
    expect(() => crearPlan({ ...base, plazoDias: 0 })).toThrow()
    expect(() => crearPlan({ ...base, numCuotas: 0 })).toThrow()
    expect(() => crearPlan({ ...base, tasaDiaria: -1 })).toThrow()
  })

  it.each([[30, 'semanal', 4], [90, 'semanal', 12], [45, 'quincenal', 3], [60, 'mensual', 2], [30, 'diario', 30], [15, 'mensual', 1]] as const)(
    'en %d días, %s, normalmente son %d cuotas', (dias, frecuencia, cuotas) => expect(cuotasDelPlazo(dias, frecuencia)).toBe(cuotas))
})

describe('días de pago', () => {
  const fechas = (frecuencia: Frecuencia, primerPago: string, diaPago: number | null, n = 5) =>
    Array.from({ length: n }, (_, i) => fechaDePago({ frecuencia, primerPago, diaPago }, i + 1))

  it('cada mes el 30: en febrero paga el último día y en marzo vuelve al 30', () => {
    expect(fechas('mensual', '2026-12-30', 30, 4)).toEqual(['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'])
  })
  it('el 15 y el 30, empezando por cualquiera de los dos', () => {
    expect(fechas('quincenal', '2027-01-30', 15)).toEqual(['2027-01-30', '2027-02-15', '2027-02-28', '2027-03-15', '2027-03-30'])
    expect(fechas('quincenal', '2026-12-01', 1, 4)).toEqual(['2026-12-01', '2026-12-16', '2027-01-01', '2027-01-16'])
    expect(fechas('quincenal', '2027-02-28', 15, 3)).toEqual(['2027-02-28', '2027-03-15', '2027-03-30'])
  })
  it('sugiere un primer pago que deje pasar al menos medio periodo', () => {
    // El 29 de diciembre de 2026 es martes.
    expect(primerPagoSugerido('mensual', 1, '2026-12-29')).toBe('2027-02-01')
    expect(primerPagoSugerido('mensual', 30, '2026-12-29')).toBe('2027-01-30')
    expect(primerPagoSugerido('quincenal', 1, '2026-12-29')).toBe('2027-01-16')
    expect(primerPagoSugerido('semanal', 6, '2026-12-29')).toBe('2027-01-02')
    expect(primerPagoSugerido('diario', 0, '2026-12-29')).toBe('2026-12-30')
    expect(proximasFechas('quincenal', 15, '2026-12-29', 3)).toEqual(['2026-12-30', '2027-01-15', '2027-01-30'])
  })
  it('lo dice con palabras', () => {
    expect(cuandoPaga({ frecuencia: 'semanal', primerPago: '2027-01-02', diaPago: null })).toBe('Cada sábado')
    expect(cuandoPaga({ frecuencia: 'quincenal', primerPago: '2027-01-16', diaPago: 1 })).toBe('El 1 y el 16')
    expect(cuandoPaga({ frecuencia: 'mensual', primerPago: '2027-01-05', diaPago: 5 })).toBe('Cada mes, el 5')
  })
})

describe('interés', () => {
  it('solo interés: 2 y medio millones al 8 % son $200.000 cada mes, sin mover el capital', () => {
    expect(interesDelPeriodo(2_500_000, diariaDeMensual(0.08), 'mensual')).toBe(200_000)
    expect(interesDelPeriodo(2_500_000, diariaDeMensual(0.08), 'quincenal')).toBe(100_000)
  })
  it('en cuotas cada peso lleva la misma parte de capital: 30 mil de un 5,5 a 8 son 20.625', () => {
    expect(30_000 - parteInteres(30_000, 2_500_000, 8_000_000)).toBe(20_625)
  })
  it.each([5, 10, 12.5, 20, 30, 100])('%d %% mensual se guarda y se lee igual', (m) => expect(mensualDe(diariaDeMensual(m / 100))).toBe(m))
})

describe('estadoDe', () => {
  const dia = '2026-12-24'
  it.each([
    [{ saldo: 0, atrasado: 0, termina: '2026-12-01' }, 'pagado'],
    [{ saldo: 10, atrasado: 10, termina: '2026-12-23' }, 'vencido'],
    [{ saldo: 10, atrasado: 5, termina: '2026-12-24' }, 'atrasado'],
    [{ saldo: 10, atrasado: 0, termina: null }, 'al_dia'],
  ])('%o es %s', (credito, estado) => expect(estadoDe(credito, dia)).toBe(estado))
})

describe('fechas y dinero', () => {
  it('a las 8 p. m. en Colombia sigue siendo el mismo día aunque en UTC ya cambió', () => {
    expect(hoy(new Date('2026-03-02T01:00:00Z'))).toBe('2026-03-01')
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('formatea y lee pesos', () => {
    expect(pesos(1_500_000)).toBe('$1.500.000')
    expect(leerPesos('$ 1.500.000')).toBe(1_500_000)
  })
})
