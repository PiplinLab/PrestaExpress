import { useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { FRECUENCIAS, type EstadoCredito } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta } from '../dominio/fechas'
import { coincide } from '../ui/buscar'
import { Estado, Titulo, Vacio } from '../ui/piezas'

export function Prestamos() {
  const { fichas, zonas } = useAlmacen()
  const [busqueda, setBusqueda] = useState('')
  const [zona, setZona] = useState('')
  const [estado, setEstado] = useState<EstadoCredito | ''>('')

  const visibles = fichas.filter(
    (f) =>
      (!zona || f.zona.id === zona) &&
      (!estado || f.estado === estado) &&
      coincide(busqueda, f.cliente.nombre, f.codigo, f.cliente.cedula),
  )

  return (
    <>
      <Titulo detalle={`${visibles.length} de ${fichas.length}`}>Préstamos</Titulo>
      <div className="mb-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
        <input type="search" className="campo" aria-label="Buscar préstamo" placeholder="Nombre, cédula o código" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        <select className="campo" aria-label="Zona" value={zona} onChange={(e) => setZona(e.target.value)}>
          <option value="">Todas las zonas</option>
          {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
        </select>
        <select className="campo" aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value as EstadoCredito | '')}>
          <option value="">Todos los estados</option>
          <option value="al_dia">Al día</option>
          <option value="atrasado">Atrasado</option>
          <option value="vencido">Vencido</option>
          <option value="pagado">Pagado</option>
        </select>
      </div>

      {visibles.length === 0 ? (
        <Vacio>{fichas.length === 0 ? 'Todavía no hay préstamos.' : 'Ningún préstamo coincide con los filtros.'}</Vacio>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-left whitespace-nowrap">
            <thead className="border-b border-linea text-sm text-suave">
              <tr>
                {['Cliente', 'Zona', 'Prestado', 'Cuota', 'Saldo', 'Termina', 'Estado'].map((t) => (
                  <th key={t} scope="col" className={`px-4 py-3 font-medium ${['Prestado', 'Cuota', 'Saldo'].includes(t) ? 'text-right' : ''}`}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {visibles.map((f) => (
                <tr key={f.id} className="hover:bg-fondo">
                  <td className="px-4 py-3">
                    <Link to={`/prestamos/${f.id}`} className="font-semibold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                    <span className="block text-sm text-suave">Código {f.codigo}</span>
                  </td>
                  <td className="px-4 py-3">{f.zona.nombre}</td>
                  <td className="px-4 py-3 text-right">{pesos(f.capital)}</td>
                  <td className="px-4 py-3 text-right">
                    {pesos(f.valorCuota)}
                    <span className="block text-sm text-suave">{FRECUENCIAS[f.frecuencia].nombre}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">{pesos(f.saldo)}</td>
                  <td className="px-4 py-3">{f.termina ? fechaCorta(f.termina) : 'Sin plazo'}</td>
                  <td className="px-4 py-3"><Estado valor={f.estado} />{f.enRecuperacion && <span className="block text-sm text-suave">En recuperación</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
