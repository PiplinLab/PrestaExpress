import { CircleCheck, Printer, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useAlmacen } from '../datos/almacen'
import type { Solicitud as Datos } from '../datos/tipos'
import { crearPlan, diariaDeMensual, FRECUENCIAS, soloInteres, tasaEfectivaAnual, type Frecuencia } from '../dominio/credito'
import { leerPesos, pesos } from '../dominio/dinero'
import { fechaCorta, hoy } from '../dominio/fechas'
import { CORTO, LARGO } from '../dominio/formato'
import { superaTope, TOPES, type Modalidad } from '../dominio/usura'
import { Firma } from '../ui/Firma'
import { FormatoPersona } from '../ui/FormatoPersona'
import { Campo, Dato } from '../ui/piezas'

const PLAZOS = [30, 45, 60]
const porcentaje = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 2 })

const vacia: Omit<Datos, 'id' | 'fecha'> = {
  clase: 'nuevo', renuevaId: '', zonaId: '', deudor: {}, codeudor: {}, tipo: 'cuotas', capital: 0,
  tasaDiaria: diariaDeMensual(0.01), plazoDias: 45, frecuencia: 'diario', modalidad: 'consumo',
  firmaDeudor: '', firmaCodeudor: '', autorizaDatos: false,
}

/** Calcula lo que el cliente va a pagar, según el tipo de crédito. */
function calcular(s: typeof vacia) {
  if (s.capital <= 0) return null
  if (s.tipo === 'solo_interes') {
    const { cuota, tasaEA } = soloInteres(s.capital, s.tasaDiaria, s.frecuencia)
    return { cuota, tasaEA, cantidad: null, total: null }
  }
  const plan = crearPlan(s, hoy())
  return { cuota: plan.valorCuota, tasaEA: tasaEfectivaAnual(s.capital, plan, hoy()), cantidad: plan.cuotas.length, total: plan.total }
}

export function Solicitud() {
  const { zonas, fichas, enviarSolicitud } = useAlmacen()
  const [s, setS] = useState(vacia)
  const [mensual, setMensual] = useState('1')
  const [enviada, setEnviada] = useState<Datos | null>(null)
  const poner = (cambio: Partial<typeof vacia>) => setS((x) => ({ ...x, ...cambio }))

  const renueva = s.clase === 'renovacion'
  const formato = renueva ? CORTO : LARGO
  const anterior = fichas.find((f) => f.id === s.renuevaId)
  const saldo = renueva ? (anterior?.situacion.saldo ?? 0) : 0
  const calculo = calcular(s)
  const pasada = calculo !== null && superaTope(calculo.tasaEA, s.modalidad)
  const noAlcanza = renueva && anterior !== undefined && s.capital > 0 && s.capital <= saldo
  const mismaCedula = !!s.deudor.cedula && s.deudor.cedula === s.codeudor.cedula
  const faltaFirma = !s.firmaDeudor || !s.firmaCodeudor

  const elegirCredito = (id: string) => {
    const f = fichas.find((x) => x.id === id)
    if (!f) return poner({ renuevaId: '', deudor: {}, zonaId: '' })
    const { nombre, documento, telefono, direccion, ocupacion, zonaId } = f.cliente
    poner({ renuevaId: id, zonaId, deudor: { nombre, cedula: documento, telefono, direccion, ocupacion } })
  }
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    setEnviada(enviarSolicitud(s))
    window.scrollTo(0, 0)
  }
  const otra = () => {
    setS(vacia)
    setMensual('1')
    setEnviada(null)
    window.scrollTo(0, 0)
  }

  return (
    <>
      {enviada && (
        <section role="status" className="no-imprimir mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-bien-fondo p-4 text-bien">
          <CircleCheck aria-hidden />
          <p className="flex-1 font-semibold">Solicitud registrada. Queda pendiente de aprobación.</p>
          <button className="boton-borde text-tinta" onClick={() => window.print()}><Printer size={18} aria-hidden /> Imprimir</button>
          <button className="boton-principal" onClick={otra}>Hacer otra</button>
        </section>
      )}

      <form onSubmit={enviar} className="panel p-5 md:p-8">
        <fieldset disabled={enviada !== null} className="min-w-0">
          <header className="flex flex-wrap items-start justify-between gap-5">
            <div>
              <p className="text-3xl leading-none font-black tracking-tight italic">PRESTA<br /><span className="ml-6">EXPRESS</span></p>
              <p className="mt-2 text-suave">Servicio rápido y seguro</p>
            </div>
            <div className="w-full sm:w-72">
              <h1 className="text-2xl font-bold tracking-tight">Solicitud de crédito</h1>
              <input
                aria-label="Valor solicitado" placeholder="$" inputMode="numeric" required
                className="campo mt-2 h-14 border-2 border-tinta text-2xl font-bold"
                value={s.capital ? pesos(s.capital) : ''} onChange={(e) => poner({ capital: Math.min(leerPesos(e.target.value), 100_000_000) })}
              />
              <div role="radiogroup" aria-label="Clase de solicitud" className="mt-2 flex gap-6">
                {([['nuevo', 'Nuevo'], ['renovacion', 'Renovación']] as const).map(([clase, nombre]) => (
                  <label key={clase} className="flex min-h-11 items-center gap-2 font-semibold">
                    <input type="radio" name="clase" className="size-5 accent-marca" checked={s.clase === clase}
                      onChange={() => poner({ clase, renuevaId: '', zonaId: '', deudor: {}, codeudor: {} })} />
                    {nombre}
                  </label>
                ))}
              </div>
            </div>
          </header>

          <div className="mt-4 grid gap-4 rounded-lg border-2 border-tinta p-4 md:grid-cols-2">
            {renueva ? (
              <Campo etiqueta="Crédito que se renueva">
                <select className="campo" required value={s.renuevaId} onChange={(e) => elegirCredito(e.target.value)}>
                  <option value="">Elige el crédito</option>
                  {fichas.filter((f) => f.situacion.saldo > 0 && f.situacion.saldo < f.condiciones.capital).map((f) => (
                    <option key={f.id} value={f.id}>{f.cliente.codigo}, {f.cliente.nombre}</option>
                  ))}
                </select>
              </Campo>
            ) : (
              <Campo etiqueta="Ruta">
                <select className="campo" required value={s.zonaId} onChange={(e) => poner({ zonaId: e.target.value })}>
                  <option value="">Elige la ruta</option>
                  {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                </select>
              </Campo>
            )}
            <dl><Dato nombre="Fecha de radicación">{fechaCorta(enviada?.fecha ?? hoy())}</Dato></dl>
          </div>
          <p className="mt-3 text-sm text-suave">Llene con exactitud los datos. Los campos con <span className="text-mal">*</span> son obligatorios. La solicitud no tiene ningún costo.</p>

          <FormatoPersona titulo="Datos del solicitante" campos={formato.deudor} datos={s.deudor} alCambiar={(deudor) => poner({ deudor })} />
          <FormatoPersona titulo="Datos del codeudor" campos={formato.codeudor} datos={s.codeudor} alCambiar={(codeudor) => poner({ codeudor })} />
          {mismaCedula && <Aviso>El codeudor no puede ser el mismo solicitante.</Aviso>}

          <fieldset className="mt-7">
            <legend className="mb-4 w-full border-b-2 border-tinta pb-1 text-lg font-bold">Condiciones del crédito</legend>
            <div className="grid gap-4 md:grid-cols-3">
              <Campo etiqueta="Tipo de crédito">
                <select className="campo" value={s.tipo} onChange={(e) => poner({ tipo: e.target.value as Datos['tipo'] })}>
                  <option value="cuotas">Cuotas de capital e interés</option>
                  <option value="solo_interes">Solo interés</option>
                </select>
              </Campo>
              <Campo etiqueta="Forma de pago">
                <select className="campo" value={s.frecuencia} onChange={(e) => poner({ frecuencia: e.target.value as Frecuencia })}>
                  {Object.entries(FRECUENCIAS).map(([k, f]) => <option key={k} value={k}>{f.nombre}</option>)}
                </select>
              </Campo>
              {s.tipo === 'cuotas' && (
                <Campo etiqueta="Plazo">
                  <select className="campo" value={s.plazoDias} onChange={(e) => poner({ plazoDias: Number(e.target.value) })}>
                    {PLAZOS.map((d) => <option key={d} value={d}>{d} días</option>)}
                  </select>
                </Campo>
              )}
              <Campo etiqueta="Interés mensual (%)" ayuda="Con todos los cargos incluidos.">
                <input className="campo" type="number" min="0" max="100" step="0.01" required value={mensual}
                  onChange={(e) => {
                    setMensual(e.target.value)
                    poner({ tasaDiaria: diariaDeMensual(Math.min(100, Math.max(0, Number(e.target.value))) / 100) })
                  }} />
              </Campo>
              <Campo etiqueta="Modalidad">
                <select className="campo" value={s.modalidad} onChange={(e) => poner({ modalidad: e.target.value as Modalidad })}>
                  {Object.entries(TOPES.modalidades).map(([k, m]) => <option key={k} value={k}>{m.nombre}</option>)}
                </select>
              </Campo>
            </div>
            {calculo && (
              <dl aria-live="polite" className="mt-4 grid grid-cols-2 gap-5 rounded-lg bg-fondo p-5 md:grid-cols-4">
                <Dato nombre={s.tipo === 'cuotas' ? 'Cuota' : 'Interés de cada pago'}><span className="text-2xl">{pesos(calculo.cuota)}</span></Dato>
                {calculo.cantidad !== null && <Dato nombre="Número de cuotas">{calculo.cantidad}</Dato>}
                {calculo.total !== null && <Dato nombre="Total a pagar">{pesos(calculo.total)}</Dato>}
                {calculo.total === null && <Dato nombre="Capital">Baja cuando abone</Dato>}
                <Dato nombre="Tasa efectiva anual">{porcentaje.format(calculo.tasaEA)}, tope {porcentaje.format(TOPES.modalidades[s.modalidad].tope)}</Dato>
                {renueva && anterior && (
                  <>
                    <Dato nombre="Saldo anterior">{pesos(saldo)}</Dato>
                    <Dato nombre="Valor renovado">{pesos(s.capital)}</Dato>
                    <Dato nombre="Valor que se entrega"><span className="text-2xl">{pesos(Math.max(0, s.capital - saldo))}</span></Dato>
                  </>
                )}
              </dl>
            )}
            {pasada && <Aviso>Esta tasa supera el tope de usura de la modalidad. Baja el interés para continuar.</Aviso>}
            {noAlcanza && <Aviso>El valor debe ser mayor que el saldo anterior de {pesos(saldo)}.</Aviso>}
          </fieldset>

          <section className="mt-7">
            <h2 className="mb-4 border-b-2 border-tinta pb-1 text-lg font-bold">Firmas</h2>
            <p>El codeudor responde por la deuda junto con el solicitante.</p>
            <label className="my-4 flex gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-marca" checked={s.autorizaDatos} onChange={(e) => poner({ autorizaDatos: e.target.checked })} required />
              <span>Autorizamos el tratamiento de nuestros datos personales para estudiar y administrar este crédito. (Texto provisional, por revisar con un abogado.)</span>
            </label>
            <div className="grid gap-8 lg:grid-cols-2">
              {([['Firma del solicitante', s.deudor, 'firmaDeudor'], ['Firma del codeudor', s.codeudor, 'firmaCodeudor']] as const).map(([titulo, persona, clave]) => (
                <div key={clave}>
                  <h3 className="mb-2 font-medium">{titulo}</h3>
                  {enviada
                    ? <img src={enviada[clave]} alt={titulo} className="h-40 w-full border-b border-tinta object-contain" />
                    : <Firma nombre={titulo} alCambiar={(png) => poner({ [clave]: png })} />}
                  <p className="mt-2">C.C. {persona.cedula || 'sin llenar'}</p>
                </div>
              ))}
            </div>
            <p className="no-imprimir mt-4 text-sm text-suave">La huella se agrega cuando esté definido el lector.</p>
          </section>

          {!enviada && (
            <div className="no-imprimir mt-8 flex flex-wrap items-center justify-end gap-4 border-t border-linea pt-5">
              {faltaFirma && <p className="text-suave">Faltan firmas.</p>}
              <button className="boton-principal" disabled={!calculo || pasada || noAlcanza || mismaCedula || faltaFirma}>Registrar solicitud</button>
            </div>
          )}
        </fieldset>
      </form>
    </>
  )
}

const Aviso = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-4 flex gap-3 rounded-lg bg-mal-fondo p-4 font-medium text-mal">
    <TriangleAlert className="shrink-0" aria-hidden />
    {children}
  </p>
)
