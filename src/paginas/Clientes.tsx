import { useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { pesos } from '../dominio/dinero'
import { coincide } from '../ui/buscar'
import { Estado, Titulo, Vacio } from '../ui/piezas'

export function Clientes() {
  const { clientes, fichas, zonas } = useAlmacen()
  const [busqueda, setBusqueda] = useState('')
  const visibles = clientes.filter((c) => coincide(busqueda, c.nombre, c.codigo, c.documento, c.telefono, c.ocupacion))

  return (
    <>
      <Titulo detalle={`${visibles.length} de ${clientes.length}`}>Clientes</Titulo>
      <input type="search" className="campo mb-4" aria-label="Buscar cliente" placeholder="Nombre, cédula, código, teléfono u ocupación" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
      {visibles.length === 0 && <Vacio>Ningún cliente coincide con la búsqueda.</Vacio>}
      <ul className="grid gap-3 md:grid-cols-2">
        {visibles.map((c) => (
          <li key={c.id} className="panel p-4">
            <p className="text-lg font-semibold">{c.nombre}</p>
            <p className="text-suave">C.C. {c.documento}, código {c.codigo}</p>
            <p className="mt-2">{c.ocupacion}, {zonas.find((z) => z.id === c.zonaId)?.nombre}</p>
            <p>{c.direccion}, {c.telefono}</p>
            {fichas.filter((f) => f.clienteId === c.id).map((f) => (
              <Link key={f.id} to={`/prestamos/${f.id}`} className="mt-3 flex min-h-11 items-center justify-between gap-3 border-t border-linea pt-3 underline-offset-4 hover:underline">
                Debe {pesos(f.situacion.saldo)}
                <Estado valor={f.situacion.estado} />
              </Link>
            ))}
          </li>
        ))}
      </ul>
    </>
  )
}
