import { Link } from 'react-router'
import { Titulo } from '../ui/piezas'

export function NoExiste() {
  return (
    <>
      <Titulo detalle="Puede que el enlace esté incompleto o que el registro ya no exista.">No encontramos esta página</Titulo>
      <Link to="/" className="boton-principal">Ir al inicio</Link>
    </>
  )
}
