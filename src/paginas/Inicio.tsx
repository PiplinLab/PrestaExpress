import { FilePlus2 } from 'lucide-react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { pesos } from '../dominio/dinero'
import { fechaLarga, hoy } from '../dominio/fechas'
import { Estado, Titulo, Vacio } from '../ui/piezas'

export function Inicio() {
  const { fichas: todas, zonas } = useAlmacen()
  // La cartera en recuperación se cuenta aparte del balance.
  const fichas = todas.filter((f) => !f.enRecuperacion)
  const enRecuperacion = todas.filter((f) => f.enRecuperacion && f.saldo > 0)
  const activos = fichas.filter((f) => f.saldo > 0)
  const atrasados = activos
    .filter((f) => f.atrasado > 0)
    .sort((a, b) => b.diasAtraso - a.diasAtraso)

  const resumen = zonas.map((zona) => {
    const suyos = fichas.filter((f) => f.zona.id === zona.id)
    const recaudado = suyos.reduce((s, f) => s + f.pagadoHoy, 0)
    return {
      zona,
      recaudado,
      meta: recaudado + suyos.reduce((s, f) => s + f.porCobrar, 0),
      cartera: suyos.reduce((s, f) => s + f.saldo, 0),
      clientes: suyos.filter((f) => f.saldo > 0).length,
    }
  })
  const suma = (k: 'recaudado' | 'meta' | 'cartera') => resumen.reduce((s, r) => s + r[k], 0)
  const recaudado = suma('recaudado')
  const meta = suma('meta')

  return (
    <>
      <Titulo
        detalle={<span className="inline-block first-letter:uppercase">{fechaLarga(hoy())}</span>}
        accion={<Link to="/solicitud" className="boton-principal"><FilePlus2 size={18} aria-hidden /> Nueva solicitud</Link>}
      >
        Resumen del día
      </Titulo>

      <section className="panel grid gap-6 p-5 md:grid-cols-[2fr_1fr_1fr] md:p-6">
        <div>
          <p className="text-suave">Recaudado hoy</p>
          <p className="mt-1 text-4xl font-bold tracking-tight">{pesos(recaudado)}</p>
          <Avance hecho={recaudado} meta={meta} />
          <p className="mt-2 text-sm text-suave">de {pesos(meta)} por cobrar, con lo atrasado incluido</p>
        </div>
        <div className="md:border-l md:border-linea md:pl-6">
          <p className="text-suave">Saldo en la calle</p>
          <p className="mt-1 text-2xl font-bold">{pesos(suma('cartera'))}</p>
          <p className="mt-1 text-sm text-suave">{activos.length} préstamos activos</p>
          {enRecuperacion.length > 0 && <p className="mt-1 text-sm text-suave">Aparte, {pesos(enRecuperacion.reduce((s, f) => s + f.saldo, 0))} en recuperación</p>}
        </div>
        <div className="md:border-l md:border-linea md:pl-6">
          <p className="text-suave">Atrasado</p>
          <p className="mt-1 text-2xl font-bold">{pesos(atrasados.reduce((s, f) => s + f.atrasado, 0))}</p>
          <p className="mt-1 text-sm text-suave">{atrasados.length} préstamos</p>
        </div>
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-bold">Recaudo por zona</h2>
          <ul className="panel divide-y divide-linea">
            {resumen.length === 0 && <li className="p-8 text-center text-suave">No tienes zonas asignadas.</li>}
            {resumen.map((r) => (
              <li key={r.zona.id}>
                <Link to={`/cobros?zona=${r.zona.id}`} className="block p-4 hover:bg-fondo">
                  <span className="flex justify-between gap-3 font-semibold">
                    {r.zona.nombre}
                    <span>{pesos(r.recaudado)}</span>
                  </span>
                  <Avance hecho={r.recaudado} meta={r.meta} />
                  <span className="mt-2 flex justify-between gap-3 text-sm text-suave">
                    {r.clientes} préstamos activos
                    <span>de {pesos(r.meta)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-bold">Los más atrasados</h2>
          {atrasados.length === 0 ? (
            <Vacio>Nadie está atrasado hoy.</Vacio>
          ) : (
            <ul className="panel divide-y divide-linea">
              {atrasados.slice(0, 5).map((f) => (
                <li key={f.id}>
                  <Link to={`/prestamos/${f.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-fondo">
                    <span>
                      <span className="block font-semibold">{f.cliente.nombre}</span>
                      <span className="text-sm text-suave">
                        {f.zona.nombre}, {f.diasAtraso} {f.diasAtraso === 1 ? 'día' : 'días'} de atraso{f.llamar && ', para llamar'}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold">{pesos(f.atrasado)}</span>
                      <Estado valor={f.estado} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

function Avance({ hecho, meta }: { hecho: number; meta: number }) {
  const parte = meta > 0 ? Math.min(1, hecho / meta) : 0
  return (
    <span className="mt-3 block h-2 overflow-hidden rounded-full bg-linea">
      <span className="block h-full rounded-full bg-bien" style={{ width: `${parte * 100}%` }} />
    </span>
  )
}
