import { describe, expect, it } from 'vitest'
import { crearPlan, diariaDeMensual, FRECUENCIAS, situacion, soloInteres, tasaEfectivaAnual, type Frecuencia } from './credito'
import { leerPesos, pesos } from './dinero'
import { hoy, sumarDias } from './fechas'

const inicio = '2026-01-10'

describe('crearPlan', () => {
  it('las cuotas suman exactamente el total en todas las combinaciones', () => {
    for (const frecuencia of Object.keys(FRECUENCIAS) as Frecuencia[])
      for (const capital of [50, 100_000, 333_333, 1_500_000])
        for (const plazoDias of [1, 25, 30, 32, 45, 60])
          for (const tasaDiaria of [0, 0.0004, 0.005]) {
            const plan = crearPlan({ capital, tasaDiaria, plazoDias, frecuencia }, inicio)
            expect(plan.cuotas.reduce((s, q) => s + q.valor, 0)).toBe(plan.total)
            expect(plan.cuotas.every((q) => q.valor > 0)).toBe(true)
            expect(plan.cuotas.length).toBeLessThanOrEqual(Math.ceil(plazoDias / FRECUENCIAS[frecuencia].dias))
          }
  })

  it('calcula interés simple y la última cuota vence con el plazo', () => {
    const plan = crearPlan({ capital: 1_000_000, tasaDiaria: 0.001, plazoDias: 45, frecuencia: 'semanal' }, inicio)
    expect(plan.interes).toBe(45_000)
    expect(plan.cuotas).toHaveLength(7)
    expect(plan.cuotas.at(-1)?.vence).toBe(sumarDias(inicio, 45))
  })

  it('rechaza valores inválidos', () => {
    const base = { capital: 100_000, tasaDiaria: 0, plazoDias: 30, frecuencia: 'diario' } as const
    expect(() => crearPlan({ ...base, capital: 0 }, inicio)).toThrow()
    expect(() => crearPlan({ ...base, plazoDias: 0 }, inicio)).toThrow()
    expect(() => crearPlan({ ...base, tasaDiaria: -1 }, inicio)).toThrow()
  })
})

describe('tasaEfectivaAnual', () => {
  it('con un solo pago coincide con la fórmula de interés compuesto', () => {
    const plan = crearPlan({ capital: 1_000_000, tasaDiaria: 0.001, plazoDias: 30, frecuencia: 'mensual' }, inicio)
    expect(tasaEfectivaAnual(1_000_000, plan, inicio)).toBeCloseTo(1.03 ** (365 / 30) - 1, 6)
  })

  it('pagar por cuotas sale más caro que pagar al final con el mismo interés', () => {
    const c = { capital: 1_000_000, tasaDiaria: 0.001, plazoDias: 30 }
    const diario = tasaEfectivaAnual(c.capital, crearPlan({ ...c, frecuencia: 'diario' }, inicio), inicio)
    const mensual = tasaEfectivaAnual(c.capital, crearPlan({ ...c, frecuencia: 'mensual' }, inicio), inicio)
    expect(diario).toBeGreaterThan(mensual)
  })
})

describe('soloInteres', () => {
  it('5 % mensual sobre un millón son $50.000 cada mes', () => {
    const s = soloInteres(1_000_000, diariaDeMensual(0.05), 'mensual')
    expect(s.cuota).toBe(50_000)
    expect(s.tasaEA).toBeCloseTo(1.05 ** (365 / 30) - 1, 6)
  })
})

describe('situacion', () => {
  const plan = crearPlan({ capital: 300_000, tasaDiaria: 0, plazoDias: 30, frecuencia: 'diario' }, inicio) // 30 x 10.000

  it('está al día si pagó todo lo vencido, y hoy debe la cuota de hoy', () => {
    const s = situacion(plan, 40_000, sumarDias(inicio, 5))
    expect(s).toMatchObject({ estado: 'al_dia', atrasado: 0, diasMora: 0, porCobrarHoy: 10_000, cuotasPagadas: 4 })
  })

  it('un abono parcial deja la cuota pendiente y cuenta la mora desde ella', () => {
    const s = situacion(plan, 25_000, sumarDias(inicio, 5))
    expect(s).toMatchObject({ estado: 'en_mora', atrasado: 15_000, diasMora: 2, porCobrarHoy: 25_000, cuotasPagadas: 2 })
  })

  it('queda vencido al pasar la última cuota y pagado al llegar a cero', () => {
    expect(situacion(plan, 290_000, sumarDias(inicio, 31)).estado).toBe('vencido')
    expect(situacion(plan, 300_000, sumarDias(inicio, 31))).toMatchObject({ estado: 'pagado', saldo: 0, proxima: null })
  })
})

describe('fechas y dinero', () => {
  it('a las 8 p. m. en Colombia sigue siendo el mismo día aunque en UTC ya cambió', () => {
    expect(hoy(new Date('2026-03-02T01:00:00Z'))).toBe('2026-03-01')
  })
  it('formatea y lee pesos', () => {
    expect(pesos(1_500_000)).toBe('$1.500.000')
    expect(leerPesos('$ 1.500.000')).toBe(1_500_000)
  })
})
