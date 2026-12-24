import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { esOficina } from '../dominio/roles'
import { pedir, supabase, textoDe } from './supabase'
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

const Contexto = createContext<{ estado: EstadoSesion; revisar: () => void } | null>(null)

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)
  const [estado, setEstado] = useState<EstadoSesion>({ paso: 'cargando' })
  const [intento, setIntento] = useState(0)

  useEffect(() => supabase.auth.onAuthStateChange((_, s) => setSesion(s)).data.subscription.unsubscribe, [])

  // Renovar el pase cada hora no debe volver a revisar nada: solo importa quién es.
  const persona = sesion?.user.id
  useEffect(() => {
    if (sesion === undefined) return
    if (sesion === null) return setEstado({ paso: 'fuera' })
    let vigente = true
    averiguar(sesion).then(
      (e) => vigente && setEstado(e),
      (e) => vigente && setEstado({ paso: 'error', mensaje: textoDe(e) }),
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

export const salir = () => supabase.auth.signOut({ scope: 'local' })
