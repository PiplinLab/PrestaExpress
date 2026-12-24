import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { estadoDe, type EstadoCredito } from '../dominio/credito'
import { hoy } from '../dominio/fechas'
import { Cargando, ErrorDeCarga } from '../ui/piezas'
import { pedir, supabase, textoDe } from './supabase'
import type { Credito, Tablero, Zona } from './tipos'

/** Un crédito con lo que las pantallas necesitan a la mano. */
export type Ficha = Credito & { zona: Zona; estado: EstadoCredito }

type Almacen = Omit<Tablero, 'creditos'> & {
  fichas: Ficha[]
  recargar: () => Promise<void>
}

const Contexto = createContext<Almacen | null>(null)

/** Trae de la base todo lo que las listas muestran y lo mantiene al día. */
export function ProveedorAlmacen({ children }: { children: ReactNode }) {
  const [tablero, setTablero] = useState<Tablero | null>(null)
  const [falla, setFalla] = useState('')

  const recargar = useCallback(async () => {
    try {
      setTablero(await pedir(supabase.rpc('tablero').returns<Tablero>() as PromiseLike<{ data: Tablero | null; error: null }>))
      setFalla('')
    } catch (e) {
      setFalla(textoDe(e))
    }
  }, [])

  // Al volver a la pestaña puede ser otro día o haber pagos de otra persona.
  useEffect(() => {
    void recargar()
    const alVolver = () => document.visibilityState === 'visible' && void recargar()
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [recargar])

  const valor = useMemo(() => {
    if (!tablero) return null
    const { creditos, ...resto } = tablero
    const fichas = creditos.map((c): Ficha => ({
      ...c, zona: tablero.zonas.find((z) => z.id === c.zonaId)!, estado: estadoDe(c, hoy()),
    }))
    return { ...resto, fichas, recargar }
  }, [tablero, recargar])

  if (!valor) return falla ? <ErrorDeCarga mensaje={falla} reintentar={recargar} /> : <Cargando />
  return (
    <Contexto value={valor}>
      {falla && (
        <p role="alert" className="no-imprimir bg-mal-fondo px-4 py-2 text-center font-medium text-mal">
          {falla} Lo que ves puede no estar al día. <button className="underline" onClick={recargar}>Actualizar</button>
        </p>
      )}
      {children}
    </Contexto>
  )
}

export function useAlmacen() {
  const almacen = useContext(Contexto)
  if (!almacen) throw new Error('useAlmacen necesita ProveedorAlmacen')
  return almacen
}
