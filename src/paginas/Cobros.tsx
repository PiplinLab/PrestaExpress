import { Phone } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import { cuandoPaga } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { diasEntre, fechaConDia, fechaLarga, hoy, sumarDias } from '../dominio/fechas'
import { Opciones, Titulo, Vacio } from '../ui/piezas'
import { BotonRecibo } from '../ui/Recibo'
import { RegistrarPago, RESULTADOS } from '../ui/RegistrarPago'

const visitado = (f: Ficha) => f.pagadoHoy > 0 || f.visitaHoy !== null
const DIAS_ADELANTE = 7

export function Cobros() {
  const { fichas, zonas: todas } = useAlmacen()
  const [params, setParams] = useSearchParams()
  const zonas = todas.filter((z) => z.activa)
  const zona = zonas.find((z) => z.id === params.get('zona')) ?? zonas[0]
  if (!zona) return <Vacio>No tienes rutas asignadas. Pídele a gerencia que te asigne una.</Vacio>

  const suyas = fichas.filter((f) => f.zonaId === zona.id && !f.enRecuperacion)
  const ruta = suyas.filter((f) => f.porCobrar > 0 || visitado(f))
  const pendientes = ruta.filter((f) => !visitado(f))
  const visitados = ruta.filter(visitado)
  const cobrado = visitados.reduce((s, f) => s + f.pagadoHoy, 0)
  const pronto = suyas
    .filter((f) => !ruta.includes(f) && f.proximoPago && f.proximoPago > hoy() && f.proximoPago <= sumarDias(hoy(), DIAS_ADELANTE))
    .sort((a, b) => a.proximoPago!.localeCompare(b.proximoPago!))

  return (
    <>
      <Titulo detalle={<span className="inline-block first-letter:uppercase">{fechaLarga(hoy())}</span>}>Cobrar hoy</Titulo>

      {zonas.length > 1 && <div className="mb-4"><Opciones nombre="Ruta" opciones={zonas.map((z) => [z.id, z.nombre] as const)} valor={zona.id} alElegir={(id) => setParams({ zona: id }, { replace: true })} /></div>}
      <p className="mb-5 text-lg">
        <strong className="text-2xl font-extrabold">{pesos(cobrado)}</strong> cobrados.{' '}
        {pendientes.length === 0 ? 'No falta nadie por visitar.' : `${pendientes.length === 1 ? 'Falta 1' : `Faltan ${pendientes.length}`} por visitar.`}
      </p>

      {ruta.length === 0 && <Vacio>Hoy no hay cobros en {zona.nombre}.</Vacio>}
      <ul className="space-y-3">
        {pendientes.map((f) => <Pendiente key={f.id} ficha={f} />)}
      </ul>

      {visitados.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-xl font-bold">Ya visitados</h2>
          <ul className="panel divide-y divide-linea">
            {visitados.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span>
                  <Link to={`/prestamos/${f.id}`} className="block text-lg font-bold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                  <span className={`font-bold ${f.pagadoHoy > 0 ? 'text-bien' : 'text-mal'}`}>
                    {f.pagadoHoy > 0 ? `Pagó ${pesos(f.pagadoHoy)}. ${f.saldo > 0 ? `Queda debiendo ${pesos(f.saldo)}` : 'Terminó de pagar'}` : RESULTADOS[f.visitaHoy!]}
                  </span>
                </span>
                {/* Si volvió y pagó más tarde, se registra aquí mismo. */}
                {f.pagadoHoy === 0
                  ? <RegistrarPago ficha={f} />
                  : <BotonRecibo ficha={f} pago={{ valor: f.pagadoHoy, fecha: hoy(), antes: f.saldo + f.pagadoHoy, despues: f.saldo }} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {pronto.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-xl font-bold">Pagan en los próximos días</h2>
          <ul className="panel divide-y divide-linea">
            {pronto.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2.5">
                <Link to={`/prestamos/${f.id}`} className="font-bold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                <span>{diasEntre(hoy(), f.proximoPago!) === 1 ? 'Mañana' : fechaConDia(f.proximoPago!)}, <strong>{pesos(Math.min(f.valorCuota, f.saldo))}</strong></span>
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
    <li className={`panel p-4 ${f.llamar ? 'border-l-8 border-l-mal' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-56 flex-1">
          <Link to={`/prestamos/${f.id}`} className="text-xl font-extrabold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
          <p>{f.cliente.direccion}</p>
          {f.cliente.telefono && (
            <a href={`tel:${f.cliente.telefono.replace(/\s/g, '')}`} className="inline-flex min-h-10 items-center gap-2 font-bold text-accion">
              <Phone size={18} aria-hidden /> {f.cliente.telefono}
            </a>
          )}
          <p className="text-suave">{cuandoPaga(f)}. {f.tipo === 'solo_interes' ? `Interés de ${pesos(f.valorCuota)}` : `Cuota de ${pesos(f.valorCuota)}, lleva ${f.cuotasPagas} de ${f.cuotas}`}</p>
          {f.atrasado > 0 && (
            <p className="font-bold text-mal">Debe {pesos(f.atrasado)} atrasados, hace {f.diasAtraso} {f.diasAtraso === 1 ? 'día' : 'días'}</p>
          )}
        </div>
        <RegistrarPago key={f.porCobrar} ficha={f} />
      </div>
    </li>
  )
}
