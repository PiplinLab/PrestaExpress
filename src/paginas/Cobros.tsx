import { Phone } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import { pesos } from '../dominio/dinero'
import { fechaLarga, hoy } from '../dominio/fechas'
import { Titulo, Vacio } from '../ui/piezas'
import { RegistrarPago, RESULTADOS } from '../ui/RegistrarPago'

const visitado = (f: Ficha) => f.pagadoHoy > 0 || f.visitaHoy !== null

export function Cobros() {
  const { fichas, zonas: todas } = useAlmacen()
  const [params, setParams] = useSearchParams()
  const zonas = todas.filter((z) => z.activa)
  const zona = zonas.find((z) => z.id === params.get('zona')) ?? zonas[0]
  if (!zona) return <Vacio>No tienes zonas asignadas. Pídele a gerencia que te asigne una.</Vacio>

  const ruta = fichas.filter((f) => f.zonaId === zona.id && !f.enRecuperacion && (f.porCobrar > 0 || visitado(f)))
  const pendientes = ruta.filter((f) => !visitado(f))
  const visitados = ruta.filter(visitado)
  const recaudado = visitados.reduce((s, f) => s + f.pagadoHoy, 0)

  return (
    <>
      <Titulo detalle={<span className="inline-block first-letter:uppercase">{fechaLarga(hoy())}</span>}>Cobros de hoy</Titulo>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label="Zona" className="flex flex-wrap overflow-hidden rounded-lg border border-linea bg-white">
          {zonas.map((z) => (
            <button
              key={z.id}
              aria-pressed={z.id === zona.id}
              onClick={() => setParams({ zona: z.id }, { replace: true })}
              className={`min-h-11 px-4 font-semibold ${z.id === zona.id ? 'bg-marca text-white' : 'hover:bg-fondo'}`}
            >
              {z.nombre}
            </button>
          ))}
        </div>
        <p>
          <strong className="text-lg">{pesos(recaudado)}</strong>{' '}
          <span className="text-suave">recaudado, {pendientes.length} por visitar</span>
        </p>
      </div>

      {ruta.length === 0 && <Vacio>No hay cobros para hoy en {zona.nombre}.</Vacio>}
      <ul className="space-y-3">
        {pendientes.map((f) => <Pendiente key={f.id} ficha={f} />)}
      </ul>

      {visitados.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-bold">Ya visitados</h2>
          <ul className="panel divide-y divide-linea">
            {visitados.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span>
                  <Link to={`/prestamos/${f.id}`} className="block font-semibold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                  <span className={f.pagadoHoy > 0 ? 'text-bien' : 'text-mal'}>
                    {f.pagadoHoy > 0 ? `Pagó ${pesos(f.pagadoHoy)}` : RESULTADOS[f.visitaHoy!]}
                  </span>
                </span>
                {/* Si volvió y pagó más tarde, se registra aquí mismo. */}
                {f.pagadoHoy === 0 && <RegistrarPago ficha={f} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function Pendiente({ ficha: f }: { ficha: Ficha }) {
  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-56 flex-1">
          <Link to={`/prestamos/${f.id}`} className="text-lg font-semibold underline-offset-4 hover:underline">
            {f.cliente.nombre}
          </Link>
          <p className="text-suave">{f.cliente.direccion}</p>
          {f.cliente.telefono && (
            <a href={`tel:${f.cliente.telefono.replace(/\s/g, '')}`} className="mt-1 inline-flex min-h-9 items-center gap-2 font-medium text-marca-2">
              <Phone size={16} aria-hidden /> {f.cliente.telefono}
            </a>
          )}
          {f.atrasado > 0 && (
            <p className="text-sm font-medium text-mal">
              Debe {pesos(f.atrasado)} de {f.diasAtraso} {f.diasAtraso === 1 ? 'día' : 'días'} de atraso
            </p>
          )}
        </div>
        <RegistrarPago ficha={f} />
      </div>
    </li>
  )
}
