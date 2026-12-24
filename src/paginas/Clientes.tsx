import { useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import { pesos } from '../dominio/dinero'
import { coincide } from '../ui/buscar'
import { Estado, Titulo, Vacio } from '../ui/piezas'

export function Clientes() {
  const { fichas } = useAlmacen()
  const [busqueda, setBusqueda] = useState('')
  const porCliente = new Map<string, Ficha[]>()
  for (const f of fichas) porCliente.set(f.cliente.id, [...(porCliente.get(f.cliente.id) ?? []), f])
  const clientes = [...porCliente.values()].sort((a, b) => a[0]!.cliente.nombre.localeCompare(b[0]!.cliente.nombre))
  const visibles = clientes.filter((suyos) => {
    const c = suyos[0]!.cliente
    return coincide(busqueda, c.nombre, c.cedula, c.telefono, c.ocupacion, ...suyos.map((f) => f.codigo))
  })

  return (
    <>
      <Titulo detalle={`${visibles.length} de ${clientes.length}`}>Clientes</Titulo>
      <input type="search" className="campo mb-4" aria-label="Buscar cliente" placeholder="Nombre, cédula, código, teléfono u ocupación" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
      {visibles.length === 0 && <Vacio>{clientes.length === 0 ? 'Aquí aparecen los clientes cuando se les entrega un crédito.' : 'Ningún cliente coincide con la búsqueda.'}</Vacio>}
      <ul className="grid gap-3 md:grid-cols-2">
        {visibles.map((suyos) => {
          const c = suyos[0]!.cliente
          return (
            <li key={c.id} className="panel p-4">
              <p className="text-lg font-semibold">{c.nombre}</p>
              <p className="text-suave">C.C. {c.cedula}</p>
              <p className="mt-2">{[c.ocupacion, suyos[0]!.zona.nombre].filter(Boolean).join(', ')}</p>
              <p>{[c.direccion, c.telefono].filter(Boolean).join(', ')}</p>
              {suyos.map((f) => (
                <Link key={f.id} to={`/prestamos/${f.id}`} className="mt-3 flex min-h-11 items-center justify-between gap-3 border-t border-linea pt-3 underline-offset-4 hover:underline">
                  Código {f.codigo}, debe {pesos(f.saldo)}
                  <Estado valor={f.estado} />
                </Link>
              ))}
            </li>
          )
        })}
      </ul>
    </>
  )
}
