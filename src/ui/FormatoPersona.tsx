import type { DatosPersona } from '../datos/tipos'
import type { CampoFormato } from '../dominio/formato'

const ANCHOS: Record<number, string> = {
  3: 'md:col-span-3', 4: 'md:col-span-4', 5: 'md:col-span-5', 7: 'md:col-span-7', 8: 'md:col-span-8', 12: 'md:col-span-12',
}
const REGLAS = {
  cedula: { inputMode: 'numeric', pattern: '[0-9]{5,10}', title: 'Solo números, entre 5 y 10 dígitos' },
  telefono: { type: 'tel', pattern: '[0-9 ]{7,14}', title: 'Solo números' },
  texto: {},
} as const

type Props = {
  titulo: string
  campos: CampoFormato[]
  datos: DatosPersona
  alCambiar: (datos: DatosPersona) => void
}

/** Un bloque del formato de papel: la etiqueta y su raya, en el mismo orden. */
export function FormatoPersona({ titulo, campos, datos, alCambiar }: Props) {
  return (
    <fieldset className="mt-7">
      <legend className="mb-2 w-full border-b-2 border-tinta pb-1 text-lg font-bold">{titulo}</legend>
      <div className="grid gap-x-5 gap-y-1 md:grid-cols-12">
        {campos.map((c) => {
          const poner = (valor: string) => alCambiar({ ...datos, [c.clave]: valor })
          const etiqueta = <>{c.etiqueta}{c.obligatorio && <span className="text-mal" aria-hidden> *</span>}</>
          if (c.tipo === 'opciones') {
            return (
              <div key={c.clave} role="radiogroup" aria-label={c.etiqueta} className={`flex min-h-12 flex-wrap items-center gap-x-5 ${ANCHOS[c.ancho]}`}>
                <span className="font-medium">{etiqueta}</span>
                {c.opciones?.map((o) => (
                  <label key={o} className="flex min-h-11 items-center gap-2">
                    <input type="radio" name={`${titulo}-${c.clave}`} className="size-5 accent-marca" required={c.obligatorio} checked={datos[c.clave] === o} onChange={() => poner(o)} />
                    {o}
                  </label>
                ))}
              </div>
            )
          }
          return (
            <label key={c.clave} className={`flex min-h-12 items-end gap-2 ${ANCHOS[c.ancho]}`}>
              <span className="pb-2 font-medium whitespace-nowrap">{etiqueta}</span>
              <input className="raya" autoComplete="off" required={c.obligatorio} value={datos[c.clave] ?? ''} onChange={(e) => poner(e.target.value)} {...REGLAS[c.tipo ?? 'texto']} />
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
