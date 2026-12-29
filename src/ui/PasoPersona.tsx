import type { DatosPersona } from '../datos/tipos'
import { pregunta, type CampoFormato } from '../dominio/formato'
import { Opciones } from './piezas'

const REGLAS = {
  cedula: { inputMode: 'numeric', pattern: '[0-9]{5,10}', title: 'Solo números, entre 5 y 10' },
  telefono: { type: 'tel', pattern: '[0-9 ]{7,14}', title: 'Solo números' },
  texto: { autoCapitalize: 'words' },
} as const

type Props = {
  campos: CampoFormato[]
  datos: DatosPersona
  alCambiar: (clave: string, valor: string) => void
  /** Cambia el nombre de las casillas para que el cliente y el fiador no se confundan. */
  de: string
}

/** Unas pocas preguntas en letra grande. Las que no son obligatorias lo dicen. */
export function PasoPersona({ campos, datos, alCambiar, de }: Props) {
  return (
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
      {campos.map((c) => {
        const titulo = <>{pregunta(c)}{!c.obligatorio && <span className="font-normal text-suave"> (si se sabe)</span>}</>
        if (c.tipo === 'opciones') {
          return (
            <div key={c.clave} className={c.clave === 'situacion' ? 'md:col-span-2' : ''}>
              <p className="mb-1 text-lg font-bold">{titulo}</p>
              <Opciones nombre={pregunta(c)} valor={datos[c.clave] ?? null} alElegir={(v) => alCambiar(c.clave, v)}
                opciones={c.opciones!.map((o) => [o, o === 'M' ? 'Hombre' : o === 'F' ? 'Mujer' : o] as const)} />
            </div>
          )
        }
        return (
          <label key={c.clave} className={c.clave.endsWith('_nombre') ? 'md:col-span-2 md:border-t md:border-linea md:pt-4' : ''}>
            <span className="mb-1 block text-lg font-bold">{titulo}</span>
            <input className="campo" name={`${de}-${c.clave}`} autoComplete="off" required={c.obligatorio} value={datos[c.clave] ?? ''}
              onChange={(e) => alCambiar(c.clave, c.tipo === 'cedula' ? e.target.value.replace(/\D/g, '') : e.target.value)} {...REGLAS[c.tipo ?? 'texto']} />
          </label>
        )
      })}
    </div>
  )
}
