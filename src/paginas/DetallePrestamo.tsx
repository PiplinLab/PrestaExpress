import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { FRECUENCIAS } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta, hoy } from '../dominio/fechas'
import { Dato, Estado, Titulo, Vacio } from '../ui/piezas'
import { NoExiste } from './NoExiste'

export function DetallePrestamo() {
  const { id } = useParams()
  const f = useAlmacen().fichas.find((x) => x.id === id)
  if (!f) return <NoExiste />
  const { plan, situacion: s, condiciones: c } = f

  return (
    <>
      <Link to="/prestamos" className="mb-3 inline-flex min-h-11 items-center gap-2 font-medium text-marca-2">
        <ArrowLeft size={18} aria-hidden /> Préstamos
      </Link>
      <Titulo detalle={`Código ${f.cliente.codigo}, ${f.zona.nombre}`} accion={<Estado valor={s.estado} />}>{f.cliente.nombre}</Titulo>

      <dl className="panel grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
        <Dato nombre="Saldo"><span className="text-2xl">{pesos(s.saldo)}</span></Dato>
        <Dato nombre="Atrasado"><span className={`text-2xl ${s.atrasado > 0 ? 'text-mal' : ''}`}>{pesos(s.atrasado)}</span></Dato>
        <Dato nombre="Pagado"><span className="text-2xl">{pesos(s.pagado)}</span></Dato>
        <Dato nombre="Cuotas pagadas"><span className="text-2xl">{s.cuotasPagadas} de {plan.cuotas.length}</span></Dato>
        <Dato nombre="Prestado">{pesos(c.capital)}</Dato>
        <Dato nombre="Total con intereses">{pesos(plan.total)}</Dato>
        <Dato nombre="Cuota">{pesos(plan.valorCuota)} {FRECUENCIAS[c.frecuencia].nombre.toLowerCase()}</Dato>
        <Dato nombre="Plazo">{fechaCorta(f.desembolso)} a {fechaCorta(plan.cuotas.at(-1)!.vence)}</Dato>
      </dl>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
        <section>
          <h2 className="mb-3 text-lg font-bold">Tarjeta de cuotas</h2>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
            {plan.cuotas.map((q) => {
              const pagada = q.numero <= s.cuotasPagadas
              const tarde = !pagada && q.vence < hoy()
              return (
                <li key={q.numero} className={`rounded-lg border p-2 text-sm ${pagada ? 'border-transparent bg-bien-fondo text-bien' : tarde ? 'border-transparent bg-mal-fondo text-mal' : 'border-linea bg-white'}`}>
                  <span className="flex justify-between"><strong>{q.numero}</strong>{pagada ? 'Pagada' : tarde ? 'Debe' : ''}</span>
                  <span className="block">{pesos(q.valor)}</span>
                  <span className="block opacity-85">{fechaCorta(q.vence).replace(/ de \d{4}$/, '')}</span>
                </li>
              )
            })}
          </ol>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-bold">Historial de visitas</h2>
          {f.visitas.length === 0 ? (
            <Vacio>Todavía no hay visitas.</Vacio>
          ) : (
            <ul className="panel max-h-[34rem] divide-y divide-linea overflow-y-auto">
              {f.visitas.toReversed().map((v) => (
                <li key={v.id} className={`flex justify-between gap-3 px-4 py-3 ${v.anulada ? 'text-suave line-through' : ''}`}>
                  <span>{fechaCorta(v.fecha)}</span>
                  <span className={v.anulada ? '' : v.valor > 0 ? 'font-semibold' : 'font-semibold text-mal'}>
                    {v.valor > 0 ? pesos(v.valor) : 'No pagó'}{v.anulada && ' (anulada)'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}
