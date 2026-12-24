import { useState, type FormEvent } from 'react'
import { useUsuario } from '../datos/sesion'
import { pedir, supabase, textoDe } from '../datos/supabase'
import { ROLES } from '../dominio/roles'
import { Aviso, Campo, Titulo } from '../ui/piezas'

const MINIMO = 10

export function Cuenta() {
  const usuario = useUsuario()
  const [clave, setClave] = useState('')
  const [estado, setEstado] = useState<'' | 'guardando' | 'lista'>('')
  const [error, setError] = useState('')

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    setEstado('guardando')
    setError('')
    try {
      const { error } = await supabase.auth.updateUser({ password: clave })
      if (error?.code === 'weak_password') throw new Error('debil')
      if (error?.code === 'same_password') throw new Error('igual')
      await pedir(Promise.resolve({ data: null, error }))
      setClave('')
      setEstado('lista')
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      setError(m === 'debil' ? 'Esa clave es muy fácil. Usa una más larga.' : m === 'igual' ? 'Esa ya es tu clave.' : textoDe(e))
      setEstado('')
    }
  }

  return (
    <>
      <Titulo detalle={ROLES[usuario.rol]}>{usuario.nombre}</Titulo>
      <form onSubmit={guardar} className="panel max-w-md space-y-4 p-5">
        <h2 className="text-lg font-bold">Cambiar la clave</h2>
        <Campo etiqueta="Clave nueva" ayuda={`Mínimo ${MINIMO} caracteres. Una frase corta funciona bien.`}>
          <input type="password" className="campo" autoComplete="new-password" required minLength={MINIMO} value={clave} onChange={(e) => { setClave(e.target.value); setEstado('') }} />
        </Campo>
        {error && <Aviso>{error}</Aviso>}
        {estado === 'lista' && <p role="status" className="font-medium text-bien">Clave cambiada.</p>}
        <button className="boton-principal" disabled={estado === 'guardando'}>Guardar</button>
      </form>
    </>
  )
}
