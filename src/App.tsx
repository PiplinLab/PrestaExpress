import { Route, Routes } from 'react-router'
import { Clientes } from './paginas/Clientes'
import { Cobros } from './paginas/Cobros'
import { DetallePrestamo } from './paginas/DetallePrestamo'
import { Inicio } from './paginas/Inicio'
import { NoExiste } from './paginas/NoExiste'
import { Prestamos } from './paginas/Prestamos'
import { Solicitud } from './paginas/Solicitud'
import { Marco } from './ui/Marco'

export function App() {
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="cobros" element={<Cobros />} />
        <Route path="prestamos" element={<Prestamos />} />
        <Route path="prestamos/:id" element={<DetallePrestamo />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="solicitud" element={<Solicitud />} />
        <Route path="*" element={<NoExiste />} />
      </Route>
    </Routes>
  )
}
