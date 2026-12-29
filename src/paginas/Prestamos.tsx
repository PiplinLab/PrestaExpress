import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { cuandoPaga, type EstadoCredito } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta } from '../dominio/fechas'
import { coincide } from '../ui/buscar'
import { Estado, Titulo, Vacio } from '../ui/piezas'

const COLUMNAS = ['Código', 'Cliente', 'Debe', 'Atraso', 'Cuota', 'Cuándo paga', 'Va en', 'Prestado', 'Último pago', 'Estado']
const NUMEROS = new Set(['Prestado', 'Cuota', 'Atraso', 'Debe'])

/** El Listado del Excel. En rojo, los que llevan 3 días o más sin pagar. */
export function Prestamos() {
  const { fichas, zonas } = useAlmacen()
  const [params] = useSearchParams()
  const [busqueda, setBusqueda] = useState('')
  const [zona, setZona] = useState('')
  const [estado, setEstado] = useState<EstadoCredito | 'activos' | 'llamar' | ''>(params.get('ver') === 'llamar' ? 'llamar' : 'activos')

  const visibles = fichas.filter(
    (f) =>
      (!zona || f.zona.id === zona) &&
      (!estado || (estado === 'activos' ? f.saldo > 0 : estado === 'llamar' ? f.llamar : f.estado === estado)) &&
      coincide(busqueda, f.cliente.nombre, f.codigo, f.cliente.cedula),
  )
  const suma = (k: 'capital' | 'saldo') => visibles.reduce((s, f) => s + f[k], 0)

  return (
    <>
      <Titulo detalle={`${visibles.length} préstamos. Deben ${pesos(suma('saldo'))}`}>Préstamos</Titulo>
      <div className="mb-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
        <input type="search" className="campo" aria-label="Buscar préstamo" placeholder="Nombre, cédula o código" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        <select className="campo" aria-label="Ruta" value={zona} onChange={(e) => setZona(e.target.value)}>
          <option value="">Todas las rutas</option>
          {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
        </select>
        <select className="campo" aria-label="Cuáles" value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)}>
          <option value="activos">Los que deben</option>
          <option value="llamar">Para llamar, 3 días o más</option>
          <option value="al_dia">Al día</option>
          <option value="atrasado">Atrasados</option>
          <option value="vencido">Vencidos</option>
          <option value="pagado">Ya pagados</option>
          <option value="">Todos</option>
        </select>
      </div>

      {visibles.length === 0 ? (
        <Vacio>{fichas.length === 0 ? 'Todavía no hay préstamos.' : 'No aparece ninguno. Cambia la búsqueda o elige «Todos».'}</Vacio>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-left whitespace-nowrap">
            <thead className="titulos">
              <tr>{COLUMNAS.map((t) => <th key={t} scope="col" className={`px-3 py-2 ${NUMEROS.has(t) ? 'text-right' : ''}`}>{t}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {visibles.map((f) => (
                <tr key={f.id} className={f.llamar ? 'bg-mal-fondo' : 'hover:bg-fondo'}>
                  <td className="px-3 py-2.5 font-bold">{f.codigo}</td>
                  <td className="px-3 py-2.5">
                    <Link to={`/prestamos/${f.id}`} className="text-lg font-bold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                    <span className="block text-suave">{f.zona.nombre}{f.enRecuperacion && ', en recuperación'}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-lg font-bold">{pesos(f.saldo)}</td>
                  <td className={`px-3 py-2.5 text-right ${f.diasAtraso > 0 ? 'font-bold text-mal' : ''}`}>{f.diasAtraso === 1 ? '1 día' : `${f.diasAtraso} días`}</td>
                  <td className="px-3 py-2.5 text-right">{pesos(f.valorCuota)}</td>
                  <td className="px-3 py-2.5">{cuandoPaga(f)}</td>
                  <td className="px-3 py-2.5">{f.tipo === 'solo_interes' ? 'Solo interés' : `${f.cuotasPagas} de ${f.cuotas}`}</td>
                  <td className="px-3 py-2.5 text-right">{pesos(f.capital)}</td>
                  <td className="px-3 py-2.5">{f.ultimoPago ? fechaCorta(f.ultimoPago) : 'Ninguno'}</td>
                  <td className="px-3 py-2.5"><Estado valor={f.estado} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
