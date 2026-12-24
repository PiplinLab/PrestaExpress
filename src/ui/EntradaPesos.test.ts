import { expect, it } from 'vitest'
import { lugarDelCursor } from './EntradaPesos'

it('el cursor conserva los números que tenía a la derecha', () => {
  expect(lugarDelCursor('$59.000', 0)).toBe(7)
  expect(lugarDelCursor('$59.000', 3)).toBe(3)
  expect(lugarDelCursor('$1.259.000', 5)).toBe(4)
  expect(lugarDelCursor('', 0)).toBe(0)
})
