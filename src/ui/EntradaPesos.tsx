import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { leerPesos, pesos, type Pesos } from '../dominio/dinero'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { valor: Pesos; alCambiar: (v: Pesos) => void; maximo?: Pesos }

const cuantosNumeros = (texto: string) => texto.replace(/\D/g, '').length

/** Dónde queda el cursor para tener a la derecha la misma cantidad de números que antes. */
export function lugarDelCursor(texto: string, numerosALaDerecha: number) {
  let lugar = texto.length
  while (lugar > 1 && cuantosNumeros(texto.slice(lugar)) < numerosALaDerecha) lugar--
  // Antes del punto, para que borrar quite un número y no el punto.
  return texto[lugar - 1] === '.' ? lugar - 1 : lugar
}

/**
 * Se escribe con números y se ve con puntos. Al tocarla queda todo seleccionado, para
 * que lo que se escriba reemplace el valor en vez de mezclarse con él.
 */
export function EntradaPesos({ valor, alCambiar, maximo = 1_000_000_000, ...resto }: Props) {
  const casilla = useRef<HTMLInputElement>(null)
  const recienTocada = useRef(false)
  const [cursor, setCursor] = useState<{ derecha: number } | null>(null)

  // Al poner los puntos el navegador manda el cursor al final.
  useLayoutEffect(() => {
    const c = casilla.current
    if (!c || !cursor || document.activeElement !== c) return
    const lugar = lugarDelCursor(c.value, cursor.derecha)
    c.setSelectionRange(lugar, lugar)
  }, [cursor])

  return (
    <input
      placeholder="$0"
      {...resto}
      ref={casilla}
      inputMode="numeric"
      value={valor ? pesos(valor) : ''}
      onFocus={(e) => {
        recienTocada.current = true
        e.target.select()
      }}
      // El toque que da el foco quita la selección al soltar.
      onClick={(e) => {
        if (recienTocada.current) e.currentTarget.select()
        recienTocada.current = false
      }}
      onChange={(e) => {
        recienTocada.current = false
        setCursor({ derecha: cuantosNumeros(e.target.value.slice(e.target.selectionEnd ?? e.target.value.length)) })
        alCambiar(Math.min(leerPesos(e.target.value), maximo))
      }}
    />
  )
}
