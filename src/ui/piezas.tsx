import { LoaderCircle, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { EstadoCredito } from '../dominio/credito'
import { leerPesos, pesos, type Pesos } from '../dominio/dinero'

export function Titulo({ children, detalle, accion }: { children: ReactNode; detalle?: ReactNode; accion?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{children}</h1>
        {detalle && <p className="mt-1 text-suave">{detalle}</p>}
      </div>
      {accion}
    </header>
  )
}

const estados: Record<EstadoCredito, { texto: string; clase: string }> = {
  al_dia: { texto: 'Al día', clase: 'bg-bien-fondo text-bien' },
  atrasado: { texto: 'Atrasado', clase: 'bg-ojo-fondo text-ojo' },
  vencido: { texto: 'Vencido', clase: 'bg-mal-fondo text-mal' },
  pagado: { texto: 'Pagado', clase: 'bg-fondo text-suave' },
}

export function Estado({ valor }: { valor: EstadoCredito }) {
  const { texto, clase } = estados[valor]
  return <span className={`inline-block rounded-md px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${clase}`}>{texto}</span>
}

export function Dato({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-suave">{nombre}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  )
}

export function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-sm text-suave">{ayuda}</span>}
    </label>
  )
}

/** Casilla de dinero: se escribe con números y se ve con puntos. */
export function CampoPesos({ etiqueta, valor, alCambiar }: { etiqueta: string; valor: Pesos; alCambiar: (v: Pesos) => void }) {
  return (
    <Campo etiqueta={etiqueta}>
      <input className="campo text-right text-lg font-semibold" inputMode="numeric" value={pesos(valor)} onChange={(e) => alCambiar(Math.min(leerPesos(e.target.value), 1_000_000_000))} />
    </Campo>
  )
}

export const Vacio = ({ children }: { children: ReactNode }) => (
  <p className="panel p-8 text-center text-suave">{children}</p>
)

export const Aviso = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-4 flex gap-3 rounded-lg bg-mal-fondo p-4 font-medium text-mal">
    <TriangleAlert className="shrink-0" aria-hidden />
    <span>{children}</span>
  </p>
)

export const Cargando = () => (
  <p role="status" className="flex min-h-60 items-center justify-center gap-3 text-suave">
    <LoaderCircle className="animate-spin" aria-hidden /> Cargando
  </p>
)

export const ErrorDeCarga = ({ mensaje, reintentar }: { mensaje: string; reintentar: () => void }) => (
  <div className="mx-auto max-w-lg p-6">
    <Aviso>{mensaje}</Aviso>
    <button className="boton-principal mt-4" onClick={reintentar}>Reintentar</button>
  </div>
)

type PropsMotivo = {
  boton: ReactNode
  /** Lo que se va a hacer, para confirmarlo con el motivo escrito. */
  confirmar: string
  ocupado: boolean
  alConfirmar: (motivo: string) => void
}

/** Botón para acciones que quedan en el historial: abre una casilla y pide el motivo. */
export function ConMotivo({ boton, confirmar, ocupado, alConfirmar }: PropsMotivo) {
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) return <button type="button" className="boton-borde" onClick={() => setAbierto(true)}>{boton}</button>
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        alConfirmar(motivo.trim())
      }}
    >
      <label className="min-w-52 flex-1">
        <span className="mb-1 block text-sm text-suave">Motivo</span>
        <input className="campo" autoFocus required minLength={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </label>
      <button className="boton-principal" disabled={ocupado || motivo.trim().length < 3}>{confirmar}</button>
      <button type="button" className="boton-borde" onClick={() => setAbierto(false)}>Cancelar</button>
    </form>
  )
}
