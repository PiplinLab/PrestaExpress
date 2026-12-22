import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { crearPlan, situacion, type Plan, type Situacion } from '../dominio/credito'
import type { Pesos } from '../dominio/dinero'
import { hoy } from '../dominio/fechas'
import * as ejemplo from './ejemplo'
import type { Cliente, Credito, Solicitud, Zona } from './tipos'

/** Un crédito con todo lo que las pantallas necesitan ya calculado. */
export type FichaCredito = Credito & { cliente: Cliente; zona: Zona; plan: Plan; situacion: Situacion }

type Almacen = {
  zonas: Zona[]
  clientes: Cliente[]
  fichas: FichaCredito[]
  solicitudes: Solicitud[]
  registrarVisita: (creditoId: string, valor: Pesos) => void
  anularVisita: (creditoId: string, visitaId: string) => void
  enviarSolicitud: (s: Omit<Solicitud, 'id' | 'fecha'>) => Solicitud
}

const Contexto = createContext<Almacen | null>(null)

/**
 * Almacén provisional en memoria: al recargar la página vuelve a los datos de
 * ejemplo. Las pantallas solo conocen `useAlmacen`, así que conectar la base
 * de datos es reemplazar este archivo.
 */
export function ProveedorAlmacen({ children }: { children: ReactNode }) {
  const [creditos, setCreditos] = useState(ejemplo.creditos)
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([])
  const { zonas, clientes } = ejemplo

  const fichas = useMemo(
    () =>
      creditos.map((c): FichaCredito => {
        const cliente = clientes.find((x) => x.id === c.clienteId)!
        const zona = zonas.find((z) => z.id === cliente.zonaId)!
        const plan = crearPlan(c.condiciones, c.desembolso)
        const pagado = c.visitas.reduce((s, v) => s + (v.anulada ? 0 : v.valor), 0)
        return { ...c, cliente, zona, plan, situacion: situacion(plan, pagado, hoy()) }
      }),
    [creditos, clientes, zonas],
  )

  const registrarVisita = useCallback((creditoId: string, valor: Pesos) => {
    const visita = { id: crypto.randomUUID(), fecha: hoy(), valor }
    setCreditos((xs) => xs.map((c) => (c.id === creditoId ? { ...c, visitas: [...c.visitas, visita] } : c)))
  }, [])

  const anularVisita = useCallback((creditoId: string, visitaId: string) => {
    setCreditos((xs) =>
      xs.map((c) => (c.id === creditoId ? { ...c, visitas: c.visitas.map((v) => (v.id === visitaId ? { ...v, anulada: true } : v)) } : c)),
    )
  }, [])

  const enviarSolicitud = useCallback((s: Omit<Solicitud, 'id' | 'fecha'>) => {
    const nueva: Solicitud = { ...s, id: crypto.randomUUID(), fecha: hoy() }
    setSolicitudes((xs) => [nueva, ...xs])
    return nueva
  }, [])

  const valor = useMemo(
    () => ({ zonas, clientes, fichas, solicitudes, registrarVisita, anularVisita, enviarSolicitud }),
    [zonas, clientes, fichas, solicitudes, registrarVisita, anularVisita, enviarSolicitud],
  )
  return <Contexto value={valor}>{children}</Contexto>
}

export function useAlmacen() {
  const almacen = useContext(Contexto)
  if (!almacen) throw new Error('useAlmacen necesita ProveedorAlmacen')
  return almacen
}
