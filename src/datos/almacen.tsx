import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { estadoDe, type EstadoCredito } from '../dominio/credito'
import { hoy, type Fecha } from '../dominio/fechas'
import { esOficina } from '../dominio/roles'
import { Cargando, ErrorDeCarga } from '../ui/piezas'
import { aplicarCobros, esDeCobros, escribirCobros, guardarCopia, leerCobros, leerCopia, ponerAlDia, type Cobro } from './local'
import { enviarCobro } from './operaciones'
import { useUsuario } from './sesion'
import { aFalla, exigirConexion, pedir, type Falla, supabase } from './supabase'
import type { Credito, Tablero, Zona } from './tipos'

/** Un crédito con lo que las pantallas necesitan a la mano. */
export type Ficha = Credito & { zona: Zona; estado: EstadoCredito }

type SinEstado<T> = T extends unknown ? Omit<T, 'estado' | 'motivo'> : never

type Almacen = Omit<Tablero, 'creditos'> & {
  fichas: Ficha[]
  /** Lo que sigue en la tablet: por enviar o rechazado. */
  cobros: Cobro[]
  sinRed: boolean
  /** Día en que se trajeron las listas. */
  fechaDatos: Fecha
  /** Envía lo que falte y trae las listas nuevas. */
  recargar: () => Promise<void>
  /** Registra un pago o una visita. Si no llega o la base no lo acepta, queda en `cobros`. */
  cobrar: (c: SinEstado<Cobro>) => Promise<void>
  reintentar: (id: string) => void
  descartar: (id: string) => void
}

const Contexto = createContext<Almacen | null>(null)
const CADA_MINUTO = 60_000

const traerTablero = async () => {
  await exigirConexion()
  return pedir(supabase.rpc('tablero').returns<Tablero>() as PromiseLike<{ data: Tablero | null; error: null }>)
}

/** Trae de la base todo lo que las listas muestran, lo mantiene al día y guarda los cobros sin señal. */
export function ProveedorAlmacen({ children }: { children: ReactNode }) {
  const { id: usuario, rol } = useUsuario()
  const enCalle = !esOficina(rol)
  const [datos, setDatos] = useState(() => {
    const copia = enCalle ? leerCopia(usuario) : null
    return copia && { fecha: copia.fecha, tablero: ponerAlDia(copia, hoy()) }
  })
  const [cobros, setCobros] = useState(() => leerCobros(usuario))
  const [falla, setFalla] = useState<Falla | null>(null)

  // La lista buena es la del almacenamiento: puede haber otra pestaña abierta.
  const cambiarCobros = useCallback((cambio: (c: Cobro[]) => Cobro[]) => {
    const nuevos = cambio(leerCobros(usuario))
    escribirCobros(usuario, nuevos)
    setCobros(nuevos)
  }, [usuario])

  const sincronizar = useCallback(async () => {
    try {
      for (const c of leerCobros(usuario).filter((x) => x.estado === 'espera')) {
        try {
          await enviarCobro(c)
          cambiarCobros((xs) => xs.map((x) => (x.id === c.id ? { ...x, estado: 'enviado' } : x)))
        } catch (e) {
          const f = aFalla(e)
          if (f.tipo !== 'rechazo') throw f
          cambiarCobros((xs) => xs.map((x) => (x.id === c.id ? { ...x, estado: 'rechazado', motivo: f.message } : x)))
        }
      }
      const yaEnLaBase = new Set(leerCobros(usuario).filter((x) => x.estado === 'enviado').map((x) => x.id))
      const tablero = await traerTablero()
      if (enCalle) guardarCopia(usuario, tablero)
      setDatos({ fecha: hoy(), tablero })
      cambiarCobros((xs) => xs.filter((x) => !yaEnLaBase.has(x.id)))
      setFalla(null)
    } catch (e) {
      setFalla(aFalla(e))
    }
  }, [usuario, enCalle, cambiarCobros])

  // De a una: dos a la vez podrían dejar las listas viejas encima de las nuevas.
  const turno = useRef(Promise.resolve())
  const recargar = useCallback(() => (turno.current = turno.current.then(sincronizar)), [sincronizar])

  const cobrar = useCallback((c: SinEstado<Cobro>) => {
    cambiarCobros((xs) => [...xs.filter((x) => x.id !== c.id), { ...c, estado: 'espera' }])
    return recargar()
  }, [cambiarCobros, recargar])

  const reintentar = useCallback((id: string) => {
    cambiarCobros((xs) => xs.map((x) => (x.id === id ? { ...x, estado: 'espera' } : x)))
    void recargar()
  }, [cambiarCobros, recargar])
  const descartar = useCallback((id: string) => cambiarCobros((xs) => xs.filter((x) => x.id !== id)), [cambiarCobros])

  // Al volver a la pestaña o a la señal puede ser otro día o haber pagos de otra persona.
  useEffect(() => {
    void recargar()
    const alVolver = () => document.visibilityState === 'visible' && void recargar()
    const cambioDeRed = () => void recargar()
    const otraPestana = (e: StorageEvent) => esDeCobros(e.key, usuario) && setCobros(leerCobros(usuario))
    const reloj = setInterval(() => leerCobros(usuario).some((c) => c.estado === 'espera') && void recargar(), CADA_MINUTO)
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', cambioDeRed)
    window.addEventListener('offline', cambioDeRed)
    window.addEventListener('storage', otraPestana)
    return () => {
      clearInterval(reloj)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', cambioDeRed)
      window.removeEventListener('offline', cambioDeRed)
      window.removeEventListener('storage', otraPestana)
    }
  }, [recargar, usuario])

  const sinRed = falla?.tipo === 'red'
  const valor = useMemo(() => {
    if (!datos) return null
    const { creditos, ...resto } = datos.tablero
    const fichas = aplicarCobros(creditos, cobros, hoy()).map((c): Ficha => ({
      ...c, zona: resto.zonas.find((z) => z.id === c.zonaId)!, estado: estadoDe(c, hoy()),
    }))
    return { ...resto, fichas, cobros, sinRed, fechaDatos: datos.fecha, recargar, cobrar, reintentar, descartar }
  }, [datos, cobros, sinRed, recargar, cobrar, reintentar, descartar])

  if (!valor) return falla ? <ErrorDeCarga mensaje={falla.message} reintentar={recargar} /> : <Cargando />
  return (
    <Contexto value={valor}>
      {falla && !(sinRed && enCalle) && (
        <p role="alert" className="no-imprimir bg-mal-fondo px-4 py-2 text-center font-medium text-mal">
          {falla.message} Lo que ves puede no estar al día. <button className="underline" onClick={recargar}>Actualizar</button>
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
