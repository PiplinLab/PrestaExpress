import { useId, useState, type KeyboardEvent, type Ref } from 'react'
import type { Ficha } from '../datos/almacen'
import { pesos } from '../dominio/dinero'
import { coincide } from './buscar'

/** Con el código exacto sale ese préstamo de primero; con el nombre o la cédula, los que se parezcan. */
export function hallar(fichas: Ficha[], busqueda: string, cuantos = 6): Ficha[] {
  const texto = busqueda.trim()
  if (!texto) return []
  const exacta = fichas.filter((f) => String(f.codigo) === texto)
  const parecidas = fichas.filter((f) => !exacta.includes(f) && coincide(texto, f.cliente.nombre, f.codigo, f.cliente.cedula))
  return [...exacta, ...parecidas].slice(0, cuantos)
}

type Props = { etiqueta: string; fichas: Ficha[]; alElegir: (f: Ficha) => void; casilla?: Ref<HTMLInputElement>; enfocar?: boolean }

/** Busca un préstamo escribiendo el código o el nombre. Se elige con Enter, las flechas o tocándolo. */
export function Buscador({ etiqueta, fichas, alElegir, casilla, enfocar }: Props) {
  const id = useId()
  const [texto, setTexto] = useState('')
  const [marcada, setMarcada] = useState(0)
  const halladas = hallar(fichas, texto)
  const elegir = (f: Ficha) => {
    setTexto('')
    setMarcada(0)
    alElegir(f)
  }
  const tecla = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setMarcada((m) => Math.min(m + 1, halladas.length - 1))
    else if (e.key === 'ArrowUp') setMarcada((m) => Math.max(m - 1, 0))
    else if (e.key === 'Enter') { if (halladas[marcada]) elegir(halladas[marcada]) }
    else return
    e.preventDefault()
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-lg font-bold">{etiqueta}</label>
      <input ref={casilla} id={id} className="campo" autoFocus={enfocar} autoComplete="off" placeholder="Código, nombre o cédula" role="combobox"
        aria-expanded={halladas.length > 0} aria-controls={`${id}-lista`} aria-activedescendant={halladas.length ? `${id}-${marcada}` : undefined}
        value={texto} onKeyDown={tecla} onChange={(e) => { setTexto(e.target.value); setMarcada(0) }} />
      {texto.trim() && (
        <ul id={`${id}-lista`} role="listbox" aria-label={etiqueta} className="mt-1 overflow-hidden rounded-md border-2 border-tinta bg-white">
          {halladas.length === 0 && <li className="p-3 text-suave">No aparece nadie con «{texto.trim()}».</li>}
          {halladas.map((f, i) => (
            <li key={f.id} id={`${id}-${i}`} role="option" aria-selected={i === marcada} onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(f)}
              className={`flex min-h-13 cursor-pointer flex-wrap items-center justify-between gap-x-4 px-3 py-2 ${i === marcada ? 'bg-accion-fondo' : 'hover:bg-fondo'}`}>
              <span><strong>{f.codigo}</strong> {f.cliente.nombre} <span className="text-suave">{f.zona.nombre}</span></span>
              <span className="font-bold">Debe {pesos(f.saldo)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
