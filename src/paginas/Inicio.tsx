import { FilePlus2, NotebookPen, Phone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { traerResumen } from '../datos/operaciones'
import { useUsuario } from '../datos/sesion'
import { pesos } from '../dominio/dinero'
import { fechaLarga, hoy, nombreDelMes } from '../dominio/fechas'
import { tramoDe } from '../dominio/periodos'
import { esOficina } from '../dominio/roles'
import { Titulo, Vacio } from '../ui/piezas'
import { sumar } from './Cuentas'

export function Inicio() {
  const { fichas: todas, zonas, solicitudes } = useAlmacen()
  const { nombre, rol } = useUsuario()
  const oficina = esOficina(rol)
  // Los que están en recuperación se cuentan aparte del balance.
  const fichas = todas.filter((f) => !f.enRecuperacion)
  const enRecuperacion = todas.filter((f) => f.enRecuperacion && f.saldo > 0)
  const activos = fichas.filter((f) => f.saldo > 0)
  const paraLlamar = activos.filter((f) => f.llamar).sort((a, b) => b.diasAtraso - a.diasAtraso)
  const porAprobar = solicitudes.filter((s) => s.estado === 'pendiente').length
  const porEntregar = solicitudes.filter((s) => s.estado === 'aprobada').length

  const rutas = zonas.filter((z) => z.activa).map((zona) => {
    const suyos = fichas.filter((f) => f.zona.id === zona.id)
    const cobrado = suyos.reduce((s, f) => s + f.pagadoHoy, 0)
    return { zona, cobrado, meta: cobrado + suyos.reduce((s, f) => s + f.porCobrar, 0), faltan: suyos.filter((f) => f.porCobrar > 0 && !f.pagadoHoy).length }
  })
  const cobrado = rutas.reduce((s, r) => s + r.cobrado, 0)
  const meta = rutas.reduce((s, r) => s + r.meta, 0)

  return (
    <>
      <Titulo
        detalle={<span className="inline-block first-letter:uppercase">{fechaLarga(hoy())}</span>}
        accion={
          <span className="flex flex-wrap gap-2">
            {oficina && <Link to="/anotar" className="boton-principal text-lg"><NotebookPen size={22} aria-hidden /> Anotar pagos</Link>}
            <Link to="/solicitud" className={`${oficina ? 'boton-borde' : 'boton-principal'} text-lg`}><FilePlus2 size={22} aria-hidden /> Préstamo nuevo</Link>
          </span>
        }
      >
        Hola, {nombre.split(' ')[0]}
      </Titulo>

      {(porAprobar > 0 || porEntregar > 0) && oficina && (
        <Link to="/solicitudes" className="mb-5 block rounded-md border-l-8 border-sol bg-accion-fondo p-4 text-lg font-bold underline-offset-4 hover:underline">
          {[porAprobar > 0 && `${porAprobar} ${porAprobar === 1 ? 'solicitud' : 'solicitudes'} por aprobar`, porEntregar > 0 && `${porEntregar} ${porEntregar === 1 ? 'préstamo' : 'préstamos'} por entregar`].filter(Boolean).join(' y ')}
        </Link>
      )}

      <section className="panel p-5 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div>
            <h2 className="text-lg font-bold">Cobrado hoy</h2>
            <p className="text-5xl font-extrabold">{pesos(cobrado)}</p>
          </div>
          <p className="text-lg">Faltan <strong>{pesos(meta - cobrado)}</strong>, contando lo atrasado</p>
        </div>
        <Avance hecho={cobrado} meta={meta} />
      </section>

      {oficina && <EsteMes />}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 text-xl font-bold">Las rutas hoy</h2>
          <ul className="panel divide-y divide-linea">
            {rutas.length === 0 && <li className="p-8 text-center text-suave">No tienes rutas asignadas.</li>}
            {rutas.map((r) => (
              <li key={r.zona.id}>
                <Link to={`/cobros?zona=${r.zona.id}`} className="block p-4 hover:bg-fondo">
                  <span className="flex justify-between gap-3 text-lg font-bold">
                    {r.zona.nombre}
                    <span>{pesos(r.cobrado)} <span className="font-normal text-suave">de {pesos(r.meta)}</span></span>
                  </span>
                  <Avance hecho={r.cobrado} meta={r.meta} />
                  <span className="mt-1 block text-suave">{r.faltan === 0 ? 'No falta nadie' : r.faltan === 1 ? 'Falta 1 persona' : `Faltan ${r.faltan} personas`}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-suave">
            Hay {activos.length} préstamos y deben {pesos(activos.reduce((s, f) => s + f.saldo, 0))}.
            {enRecuperacion.length > 0 && ` Aparte, ${pesos(enRecuperacion.reduce((s, f) => s + f.saldo, 0))} en recuperación.`}
          </p>
        </section>
        <section>
          <h2 className="mb-2 text-xl font-bold">Para llamar{paraLlamar.length > 0 && `: ${paraLlamar.length}`}</h2>
          {paraLlamar.length === 0 ? (
            <Vacio>Nadie lleva 3 días sin pagar.</Vacio>
          ) : (
            <ul className="panel divide-y divide-linea border-l-8 border-l-mal">
              {paraLlamar.slice(0, 8).map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-3 pl-4">
                  <span>
                    <Link to={`/prestamos/${f.id}`} className="block text-lg font-bold underline-offset-4 hover:underline">{f.cliente.nombre}</Link>
                    <span className="font-bold text-mal">{pesos(f.atrasado)}, hace {f.diasAtraso} días</span>
                  </span>
                  {f.cliente.telefono && <a className="boton-borde" href={`tel:${f.cliente.telefono.replace(/\s/g, '')}`}><Phone size={18} aria-hidden /> {f.cliente.telefono}</a>}
                </li>
              ))}
              {paraLlamar.length > 8 && <li className="p-3 pl-4"><Link to="/prestamos?ver=llamar" className="font-bold text-accion underline">Ver todos en Préstamos</Link></li>}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

/** Lo que el dueño pregunta primero: cuánto interés ha dejado el mes. */
function EsteMes() {
  const { fichas } = useAlmacen()
  const [mes, setMes] = useState<ReturnType<typeof sumar> | null>(null)
  useEffect(() => {
    let vigente = true
    const { desde, hasta } = tramoDe('mes', hoy())
    // Si falla, la pantalla de Cuentas muestra el motivo.
    traerResumen(desde, hasta).then((f) => vigente && setMes(sumar(f)), () => {})
    return () => {
      vigente = false
    }
  }, [fichas])
  return (
    <Link to="/cuentas" className="mt-4 grid gap-x-8 gap-y-2 rounded-md bg-tinta p-5 text-white hover:bg-marca-2 sm:grid-cols-3">
      {([['En ' + nombreDelMes(hoy()).split(' ')[0] + ' se ha cobrado', 'cobrado'], ['De interés', 'interes'], ['De capital', 'capital']] as const).map(([titulo, k]) => (
        <span key={k}>
          <span className="block font-bold">{titulo}</span>
          <span className={`text-3xl font-extrabold ${k === 'interes' ? 'text-sol' : ''}`}>{mes ? pesos(mes[k]) : '...'}</span>
        </span>
      ))}
    </Link>
  )
}

function Avance({ hecho, meta }: { hecho: number; meta: number }) {
  const parte = meta > 0 ? Math.min(1, hecho / meta) : 0
  return (
    <span className="mt-3 block h-3 overflow-hidden rounded-sm bg-linea">
      <span className="block h-full bg-bien" style={{ width: `${parte * 100}%` }} />
    </span>
  )
}
