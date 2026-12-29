import { Route, Routes } from 'react-router'
import { ProveedorAlmacen } from './datos/almacen'
import { useSesion } from './datos/sesion'
import { esOficina } from './dominio/roles'
import { Ajustes } from './paginas/Ajustes'
import { Anotar } from './paginas/Anotar'
import { Clientes } from './paginas/Clientes'
import { Cobros } from './paginas/Cobros'
import { Cuadre } from './paginas/Cuadre'
import { Cuenta } from './paginas/Cuenta'
import { Cuentas } from './paginas/Cuentas'
import { DetallePrestamo } from './paginas/DetallePrestamo'
import { Entrar } from './paginas/Entrar'
import { Inicio } from './paginas/Inicio'
import { NoExiste } from './paginas/NoExiste'
import { Prestamos } from './paginas/Prestamos'
import { Solicitud } from './paginas/Solicitud'
import { Solicitudes } from './paginas/Solicitudes'
import { Marco } from './ui/Marco'

export function App() {
  const { estado } = useSesion()
  if (estado.paso !== 'dentro') return <Entrar />
  const { id, rol } = estado.usuario
  return (
    // La clave por usuario borra de la pantalla los datos del anterior.
    <ProveedorAlmacen key={id}>
      <Routes>
        <Route element={<Marco />}>
          <Route index element={<Inicio />} />
          <Route path="cobros" element={<Cobros />} />
          <Route path="prestamos" element={<Prestamos />} />
          <Route path="prestamos/:id" element={<DetallePrestamo />} />
          <Route path="clientes" element={<Clientes />} />
          <Route path="solicitudes" element={<Solicitudes />} />
          <Route path="solicitud" element={<Solicitud />} />
          <Route path="cuenta" element={<Cuenta />} />
          {esOficina(rol) && (
            <>
              <Route path="anotar" element={<Anotar />} />
              <Route path="cuentas" element={<Cuentas />} />
              <Route path="cuadre" element={<Cuadre />} />
            </>
          )}
          {rol === 'gerencia' && <Route path="ajustes" element={<Ajustes />} />}
          <Route path="*" element={<NoExiste />} />
        </Route>
      </Routes>
    </ProveedorAlmacen>
  )
}
