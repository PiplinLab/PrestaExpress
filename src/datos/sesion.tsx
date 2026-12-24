import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { esOficina } from '../dominio/roles'
import { guardarUsuario, leerCobros, olvidar, usuarioGuardado } from './local'
import { aFalla, LUGAR_SESION, pedir, supabase } from './supabase'
import type { Usuario } from './tipos'

export type EstadoSesion =
  | { paso: 'cargando' }
  | { paso: 'error'; mensaje: string }
  | { paso: 'fuera' }
  /** Entró con su clave, pero gerencia no le ha dado acceso o se lo quitó. */
  | { paso: 'sin_acceso' }
  /** Falta el código. `factor` es nulo si todavía no ha configurado la aplicación. */
  | { paso: 'codigo'; factor: string | null }
  | { paso: 'dentro'; usuario: Usuario }

async function averiguar(sesion: Session): Promise<EstadoSesion> {
  const [usuario] = await pedir(
    supabase.from('usuarios').select('id, nombre, rol').eq('id', sesion.user.id).eq('activo', true).returns<Usuario[]>(),
  )
  if (!usuario) return { paso: 'sin_acceso' }
  const nivel = await pedir(supabase.auth.mfa.getAuthenticatorAssuranceLevel())
  if (nivel.currentLevel !== 'aal2' && (esOficina(usuario.rol) || nivel.nextLevel === 'aal2')) {
    const { totp } = await pedir(supabase.auth.mfa.listFactors())
    return { paso: 'codigo', factor: totp[0]?.id ?? null }
  }
  return { paso: 'dentro', usuario }
}

/** Quien ya había entrado en esta tablet y puede seguir cobrando sin internet. */
function entradaSinRed(): EstadoSesion | null {
  const usuario = usuarioGuardado()
  return usuario && localStorage.getItem(LUGAR_SESION) ? { paso: 'dentro', usuario } : null
}

const Contexto = createContext<{ estado: EstadoSesion; revisar: () => void } | null>(null)

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)
  const [estado, setEstado] = useState<EstadoSesion>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    // Sin red, la librería tarda medio minuto en rendirse antes de avisar.
    const espera = setTimeout(() => setEstado((e) => (e.paso === 'cargando' ? (entradaSinRed() ?? e) : e)), navigator.onLine ? 5000 : 0)
    const { subscription } = supabase.auth.onAuthStateChange((_, s) => setSesion(s)).data
    return () => {
      clearTimeout(espera)
      subscription.unsubscribe()
    }
  }, [])

  // Renovar el pase cada hora no debe volver a revisar nada: solo importa quién es.
  const persona = sesion?.user.id
  useEffect(() => {
    if (sesion === undefined) return
    if (sesion === null) {
      // Con la sesión todavía guardada, es que no se pudo renovar por falta de red.
      const sinRed = entradaSinRed()
      if (!sinRed) olvidar()
      return setEstado(sinRed ?? { paso: 'fuera' })
    }
    let vigente = true
    averiguar(sesion).then(
      (e) => {
        if (!vigente) return
        if (e.paso === 'dentro' && !esOficina(e.usuario.rol)) guardarUsuario(e.usuario)
        else olvidar()
        setEstado(e)
      },
      (e) => {
        if (!vigente) return
        const falla = aFalla(e)
        const sinRed = falla.tipo === 'red' && usuarioGuardado()?.id === sesion.user.id ? entradaSinRed() : null
        setEstado(sinRed ?? { paso: 'error', mensaje: falla.message })
      },
    )
    return () => {
      vigente = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persona, sesion === undefined, intento])

  const revisar = useCallback(() => setIntento((n) => n + 1), [])
  return <Contexto value={{ estado, revisar }}>{children}</Contexto>
}

export function useSesion() {
  const s = useContext(Contexto)
  if (!s) throw new Error('useSesion necesita ProveedorSesion')
  return s
}

/** Quien está usando la plataforma. Solo dentro de las pantallas que piden sesión. */
export function useUsuario() {
  const { estado } = useSesion()
  if (estado.paso !== 'dentro') throw new Error('Esta pantalla necesita una sesión')
  return estado.usuario
}

/** Devuelve falso si hay cobros sin enviar: saliendo se podrían olvidar. */
export async function salir(usuario?: string): Promise<boolean> {
  if (usuario && leerCobros(usuario).some((c) => c.estado !== 'enviado')) return false
  await supabase.auth.signOut({ scope: 'local' })
  return true
}
