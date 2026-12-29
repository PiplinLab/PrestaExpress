import { expect, it } from 'vitest'
import { tramoDe, vecino } from './periodos'

it('cada periodo empieza y termina donde lo cuenta el negocio', () => {
  // El 29 de diciembre de 2026 es martes.
  expect(tramoDe('dia', '2026-12-29')).toMatchObject({ desde: '2026-12-29', hasta: '2026-12-29' })
  expect(tramoDe('semana', '2026-12-29')).toMatchObject({ desde: '2026-12-28', hasta: '2027-01-03' })
  expect(tramoDe('semana', '2027-01-03')).toMatchObject({ desde: '2026-12-28' })
  expect(tramoDe('quincena', '2026-12-15')).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-15' })
  expect(tramoDe('quincena', '2027-02-16')).toMatchObject({ desde: '2027-02-16', hasta: '2027-02-28' })
  expect(tramoDe('mes', '2026-12-29')).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-31', nombre: 'diciembre de 2026' })
})
it('se puede ir al anterior y al siguiente', () => {
  expect(vecino('mes', tramoDe('mes', '2026-12-29'), 1)).toMatchObject({ desde: '2027-01-01', hasta: '2027-01-31' })
  expect(vecino('quincena', tramoDe('quincena', '2027-03-02'), -1)).toMatchObject({ desde: '2027-02-16', hasta: '2027-02-28' })
})
