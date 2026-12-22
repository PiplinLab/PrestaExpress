import type { ReactNode } from 'react'
import type { EstadoCredito } from '../dominio/credito'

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
  en_mora: { texto: 'En mora', clase: 'bg-ojo-fondo text-ojo' },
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

export const Vacio = ({ children }: { children: ReactNode }) => (
  <p className="panel p-8 text-center text-suave">{children}</p>
)
