import { useState } from 'react'
import { useAlmacen } from '../datos/almacen'
import { textoDe } from '../datos/supabase'

/** Ejecuta un cambio en la base, avisa si falla y deja las listas al día. */
export function useAccion() {
  const { recargar } = useAlmacen()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  const hacer = async (accion: () => Promise<unknown>): Promise<boolean> => {
    setOcupado(true)
    setError('')
    try {
      await accion()
      await recargar()
      return true
    } catch (e) {
      setError(textoDe(e))
      return false
    } finally {
      setOcupado(false)
    }
  }
  return { ocupado, error, hacer }
}
