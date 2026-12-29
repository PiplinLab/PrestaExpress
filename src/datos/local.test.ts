import { describe, expect, it } from 'vitest'
import { aplicarCobros, ponerAlDia, type Cobro } from './local'
import type { Credito, Tablero } from './tipos'

const credito = {
  id: 'c1', frecuencia: 'diario', proximoPago: '2026-12-24', valorCuota: 10_000, saldo: 200_000, pagado: 100_000, atrasado: 5_000, porCobrar: 15_000, pagadoHoy: 0, visitaHoy: null,
} as Credito
const pago: Cobro = { id: 'p1', creditoId: 'c1', nombre: 'Ana', fecha: '2026-12-24', estado: 'espera', tipo: 'pago', valor: 12_000, medio: 'efectivo' }

describe('aplicarCobros', () => {
  it('descuenta los que esperan señal y no cuenta los rechazados', () => {
    const [c] = aplicarCobros([credito], [pago, { ...pago, id: 'p2', estado: 'rechazado' }], '2026-12-24')
    expect(c).toMatchObject({ saldo: 188_000, pagado: 112_000, atrasado: 0, porCobrar: 3_000, pagadoHoy: 12_000 })
  })
  it('un pago de ayer sin enviar baja la deuda pero no es recaudo de hoy', () => {
    expect(aplicarCobros([credito], [pago], '2026-12-25')[0]).toMatchObject({ saldo: 188_000, pagadoHoy: 0 })
  })
})

it('con la copia de ayer, el que pagó ayer vuelve a la ruta', () => {
  const tablero = { creditos: [{ ...credito, atrasado: 0, porCobrar: 0, pagadoHoy: 15_000 }] } as unknown as Tablero
  const [c] = ponerAlDia({ usuario: 'u', fecha: '2026-12-23', tablero }, '2026-12-24').creditos
  expect(c).toMatchObject({ porCobrar: 10_000, pagadoHoy: 0 })
})
