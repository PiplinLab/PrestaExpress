import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAlmacen } from '../datos/almacen'
import { TASA_EJEMPLO } from '../datos/ejemplo'
import type { DatosSolicitud, Solicitud as TipoSolicitud } from '../datos/tipos'
import { crearPlan, FRECUENCIAS, tasaEfectivaAnual, type Condiciones, type Frecuencia } from '../dominio/credito'
import { leerPesos, pesos } from '../dominio/dinero'
import { fechaCorta, hoy } from '../dominio/fechas'
import { superaTope, TOPES, type Modalidad } from '../dominio/usura'
import { Firma } from '../ui/Firma'
import { Campo, Dato, Titulo } from '../ui/piezas'

const PASOS = ['Cliente', 'Crédito', 'Firma'] as const
const PLAZOS = [30, 45, 60]
const porcentaje = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 2 })

const vacia: DatosSolicitud = {
  nombre: '', documento: '', telefono: '', direccion: '', ocupacion: '', negocio: '',
  ingresos: 0, referenciaNombre: '', referenciaTelefono: '', zonaId: '',
}

/** Los campos son provisionales: se ajustan al formato de papel cuando lleguen las fotos. */
export function Solicitud() {
  const { zonas, enviarSolicitud } = useAlmacen()
  const [paso, setPaso] = useState(0)
  const [datos, setDatos] = useState(vacia)
  const [cond, setCond] = useState<Condiciones>({ capital: 500_000, tasaDiaria: TASA_EJEMPLO, plazoDias: 45, frecuencia: 'diario' })
  const [modalidad, setModalidad] = useState<Modalidad>('consumo')
  const [firma, setFirma] = useState('')
  const [autorizaDatos, setAutorizaDatos] = useState(false)
  const [enviada, setEnviada] = useState<TipoSolicitud | null>(null)

  const plan = cond.capital > 0 ? crearPlan(cond, hoy()) : null
  const tasaEA = plan ? tasaEfectivaAnual(cond.capital, plan, hoy()) : 0
  const pasada = superaTope(tasaEA, modalidad)

  const irA = (n: number) => {
    setPaso(n)
    window.scrollTo(0, 0)
  }
  const continuar = (e: FormEvent) => {
    e.preventDefault()
    if (paso < PASOS.length - 1) return irA(paso + 1)
    setEnviada(enviarSolicitud({ datos, condiciones: cond, modalidad, firma, autorizaDatos }))
    window.scrollTo(0, 0)
  }
  const otra = () => {
    setDatos(vacia)
    setFirma('')
    setAutorizaDatos(false)
    setEnviada(null)
    irA(0)
  }

  if (enviada) {
    return (
      <section className="panel mx-auto max-w-xl p-6">
        <CircleCheck size={36} className="text-bien" aria-hidden />
        <h1 className="mt-3 text-2xl font-bold">Solicitud registrada</h1>
        <p className="mt-1 text-suave">{enviada.datos.nombre} pidió {pesos(enviada.condiciones.capital)} el {fechaCorta(enviada.fecha)}.</p>
        <img src={enviada.firma} alt={`Firma de ${enviada.datos.nombre}`} className="my-5 h-32 w-full rounded-lg border border-linea object-contain" />
        <button className="boton-principal" onClick={otra}>Hacer otra solicitud</button>
      </section>
    )
  }

  const texto = (k: Exclude<keyof DatosSolicitud, 'ingresos'>) => ({
    className: 'campo',
    required: true,
    value: datos[k],
    onChange: (e: { target: { value: string } }) => setDatos({ ...datos, [k]: e.target.value }),
  })

  return (
    <>
      <Titulo detalle="El formato final va a seguir la solicitud de papel.">Solicitud de crédito</Titulo>
      <ol className="mb-6 flex gap-2">
        {PASOS.map((nombre, i) => (
          <li key={nombre} aria-current={i === paso ? 'step' : undefined} className={`flex-1 border-t-4 pt-2 font-semibold ${i <= paso ? 'border-marca' : 'border-linea text-suave'}`}>
            {i + 1}. {nombre}
          </li>
        ))}
      </ol>

      <form onSubmit={continuar} className="panel p-5 md:p-6">
        {paso === 0 && (
          <div className="grid gap-5 md:grid-cols-2">
            <Campo etiqueta="Nombre completo"><input {...texto('nombre')} autoComplete="off" /></Campo>
            <Campo etiqueta="Cédula"><input {...texto('documento')} inputMode="numeric" pattern="[0-9]{5,10}" title="Solo números, entre 5 y 10 dígitos" autoComplete="off" /></Campo>
            <Campo etiqueta="Celular"><input {...texto('telefono')} type="tel" pattern="[0-9 ]{7,14}" title="Solo números" autoComplete="off" /></Campo>
            <Campo etiqueta="Dirección de la casa"><input {...texto('direccion')} autoComplete="off" /></Campo>
            <Campo etiqueta="Ocupación"><input {...texto('ocupacion')} /></Campo>
            <Campo etiqueta="Dirección del trabajo o negocio"><input {...texto('negocio')} autoComplete="off" /></Campo>
            <Campo etiqueta="Ingresos al mes"><input className="campo" inputMode="numeric" value={datos.ingresos ? pesos(datos.ingresos) : ''} onChange={(e) => setDatos({ ...datos, ingresos: leerPesos(e.target.value) })} required /></Campo>
            <Campo etiqueta="Zona">
              <select {...texto('zonaId')}>
                <option value="">Elige una zona</option>
                {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Nombre de la referencia"><input {...texto('referenciaNombre')} autoComplete="off" /></Campo>
            <Campo etiqueta="Celular de la referencia"><input {...texto('referenciaTelefono')} type="tel" pattern="[0-9 ]{7,14}" title="Solo números" autoComplete="off" /></Campo>
          </div>
        )}

        {paso === 1 && (
          <div className="grid gap-8 lg:grid-cols-2">
            <div className="space-y-5">
              <Campo etiqueta="Valor del préstamo">
                <input className="campo text-xl font-semibold" inputMode="numeric" value={cond.capital ? pesos(cond.capital) : ''} onChange={(e) => setCond({ ...cond, capital: Math.min(leerPesos(e.target.value), 100_000_000) })} required />
              </Campo>
              <Campo etiqueta="Forma de pago">
                <select className="campo" value={cond.frecuencia} onChange={(e) => setCond({ ...cond, frecuencia: e.target.value as Frecuencia })}>
                  {Object.entries(FRECUENCIAS).map(([k, f]) => <option key={k} value={k}>{f.nombre}</option>)}
                </select>
              </Campo>
              <Campo etiqueta="Plazo">
                <select className="campo" value={cond.plazoDias} onChange={(e) => setCond({ ...cond, plazoDias: Number(e.target.value) })}>
                  {PLAZOS.map((d) => <option key={d} value={d}>{d} días</option>)}
                </select>
              </Campo>
              <Campo etiqueta="Cargo por día (%)" ayuda="Todo lo que se le cobra al cliente, con administración incluida.">
                <input className="campo" type="number" min="0" max="5" step="0.001" value={Number((cond.tasaDiaria * 100).toFixed(4))} onChange={(e) => setCond({ ...cond, tasaDiaria: Math.min(5, Math.max(0, Number(e.target.value))) / 100 })} required />
              </Campo>
              <Campo etiqueta="Modalidad del crédito">
                <select className="campo" value={modalidad} onChange={(e) => setModalidad(e.target.value as Modalidad)}>
                  {Object.entries(TOPES.modalidades).map(([k, m]) => <option key={k} value={k}>{m.nombre}</option>)}
                </select>
              </Campo>
            </div>
            {plan && (
              <div aria-live="polite">
                <dl className="grid grid-cols-2 gap-5 rounded-lg bg-fondo p-5">
                  <div className="col-span-2">
                    <Dato nombre={`Cuota (${FRECUENCIAS[cond.frecuencia].nombre.toLowerCase()})`}><span className="text-4xl font-bold tracking-tight">{pesos(plan.valorCuota)}</span></Dato>
                  </div>
                  <Dato nombre="Número de cuotas">{plan.cuotas.length}</Dato>
                  <Dato nombre="Última cuota">{fechaCorta(plan.cuotas.at(-1)!.vence)}</Dato>
                  <Dato nombre="Cargos">{pesos(plan.interes)}</Dato>
                  <Dato nombre="Total a pagar">{pesos(plan.total)}</Dato>
                  <Dato nombre="Tasa efectiva anual">{porcentaje.format(tasaEA)}</Dato>
                  <Dato nombre="Tope de usura">{porcentaje.format(TOPES.modalidades[modalidad].tope)}</Dato>
                </dl>
                {pasada && (
                  <p role="alert" className="mt-4 flex gap-3 rounded-lg bg-mal-fondo p-4 font-medium text-mal">
                    <TriangleAlert className="shrink-0" aria-hidden />
                    Esta tasa supera el tope de usura de la modalidad. Baja el cargo por día para continuar.
                  </p>
                )}
                <p className="mt-3 text-sm text-suave">Tope vigente del {fechaCorta(TOPES.desde)} al {fechaCorta(TOPES.hasta)}.</p>
              </div>
            )}
          </div>
        )}

        {paso === 2 && plan && (
          <div className="space-y-6">
            <p className="text-lg">
              <strong>{datos.nombre}</strong>, C.C. {datos.documento}, solicita <strong>{pesos(cond.capital)}</strong> y pagará{' '}
              {plan.cuotas.length} {plan.cuotas.length === 1 ? 'cuota' : 'cuotas'} de <strong>{pesos(plan.valorCuota)}</strong>, para un total de <strong>{pesos(plan.total)}</strong>.
            </p>
            <label className="flex gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-marca" checked={autorizaDatos} onChange={(e) => setAutorizaDatos(e.target.checked)} required />
              <span>Autorizo el tratamiento de mis datos personales para estudiar y administrar este crédito. (Texto provisional, por revisar con un abogado.)</span>
            </label>
            <div>
              <h2 className="mb-2 font-medium">Firma del cliente</h2>
              <Firma alCambiar={setFirma} />
            </div>
          </div>
        )}

        <div className="mt-8 flex justify-between gap-3 border-t border-linea pt-5">
          {paso > 0 ? <button type="button" className="boton-borde" onClick={() => irA(paso - 1)}>Atrás</button> : <span />}
          <button className="boton-principal" disabled={(paso === 1 && (!plan || pasada)) || (paso === 2 && !firma)}>
            {paso === 2 ? 'Registrar solicitud' : 'Continuar'}
          </button>
        </div>
      </form>
    </>
  )
}
