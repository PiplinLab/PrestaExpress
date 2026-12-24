import { CircleCheck, Printer } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAlmacen } from '../datos/almacen'
import { crearSolicitud, type SolicitudNueva } from '../datos/operaciones'
import type { DatosPersona, Persona, TipoCredito } from '../datos/tipos'
import { calcular, diariaDeMensual, FRECUENCIAS, type Frecuencia } from '../dominio/credito'
import { leerPesos, pesos } from '../dominio/dinero'
import { fechaCorta, hoy } from '../dominio/fechas'
import { CORTO, LARGO } from '../dominio/formato'
import { MODALIDADES, type Modalidad } from '../dominio/usura'
import { Firma } from '../ui/Firma'
import { FormatoPersona } from '../ui/FormatoPersona'
import { Aviso, Campo, Dato } from '../ui/piezas'
import { porcentaje } from '../ui/porcentaje'
import { useAccion } from '../ui/useAccion'

const deFicha = ({ nombre, cedula, telefono, direccion, ocupacion }: Persona): DatosPersona => ({ nombre, cedula, telefono, direccion, ocupacion })
const PLAZOS = [30, 45, 60]

type Hoja = Omit<SolicitudNueva, 'codeudor' | 'plazoDias'> & {
  clase: 'nuevo' | 'renovacion'
  codeudor: DatosPersona
  sinCodeudor: boolean
  plazoDias: number
  autorizaDatos: boolean
}

const vacia = (): Hoja => ({
  id: crypto.randomUUID(), clase: 'nuevo', renuevaId: '', zonaId: '', deudor: {}, codeudor: {}, sinCodeudor: false,
  tipo: 'cuotas', capital: 0, tasaDiaria: diariaDeMensual(0.01), plazoDias: 45, frecuencia: 'diario', modalidad: 'consumo',
  firmaDeudor: '', firmaCodeudor: '', autorizaDatos: false,
})

export function Solicitud() {
  const { zonas, fichas, topes } = useAlmacen()
  const { ocupado, error, hacer } = useAccion()
  const [s, setS] = useState(vacia)
  const [mensual, setMensual] = useState('1')
  const [enviada, setEnviada] = useState(false)
  const poner = (cambio: Partial<Hoja>) => setS((x) => ({ ...x, ...cambio }))

  const renueva = s.clase === 'renovacion'
  const formato = renueva ? CORTO : LARGO
  const anterior = fichas.find((f) => f.id === s.renuevaId)
  const saldo = renueva ? (anterior?.saldo ?? 0) : 0
  const acuerdo = s.tipo === 'acuerdo'
  // El acuerdo reparte lo que ya se debe, sin interés nuevo.
  const condiciones = {
    ...s,
    capital: acuerdo ? saldo : s.capital,
    tasaDiaria: acuerdo ? 0 : s.tasaDiaria,
    plazoDias: s.tipo === 'solo_interes' ? null : s.plazoDias,
  }
  const calculo = condiciones.capital > 0 ? calcular(condiciones) : null
  const tope = topes[s.modalidad]
  const pasada = calculo !== null && tope !== undefined && calculo.tasaEA > tope
  const noAlcanza = renueva && !acuerdo && anterior !== undefined && s.capital > 0 && s.capital <= saldo
  const debeMucho = !acuerdo && anterior !== undefined && saldo >= anterior.capital
  const mismaCedula = !s.sinCodeudor && !!s.deudor.cedula && s.deudor.cedula === s.codeudor.cedula
  const faltaFirma = !s.firmaDeudor || (!s.sinCodeudor && !s.firmaCodeudor)

  const elegirCredito = (id: string) => {
    const f = fichas.find((x) => x.id === id)
    if (!f) return poner({ renuevaId: '', deudor: {}, codeudor: {}, zonaId: '' })
    poner({ renuevaId: id, zonaId: f.zonaId, deudor: deFicha(f.cliente), codeudor: f.codeudor ? deFicha(f.codeudor) : {}, sinCodeudor: false })
  }
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!(await hacer(() => crearSolicitud({ ...condiciones, codeudor: s.sinCodeudor ? null : s.codeudor })))) return
    setEnviada(true)
    window.scrollTo(0, 0)
  }
  const otra = () => {
    setS(vacia())
    setMensual('1')
    setEnviada(false)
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
        <fieldset disabled={enviada || ocupado} className="min-w-0">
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
                disabled={acuerdo} value={condiciones.capital ? pesos(condiciones.capital) : ''} onChange={(e) => poner({ capital: Math.min(leerPesos(e.target.value), 100_000_000) })}
              />
              <div role="radiogroup" aria-label="Clase de solicitud" className="mt-2 flex gap-6">
                {([['nuevo', 'Nuevo'], ['renovacion', 'Renovación']] as const).map(([clase, nombre]) => (
                  <label key={clase} className="flex min-h-11 items-center gap-2 font-semibold">
                    <input type="radio" name="clase" className="size-5 accent-marca" checked={s.clase === clase}
                      onChange={() => poner({ clase, renuevaId: '', zonaId: '', deudor: {}, codeudor: {}, tipo: 'cuotas' })} />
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
                  {fichas.filter((f) => f.saldo > 0).map((f) => (
                    <option key={f.id} value={f.id}>{f.codigo}, {f.cliente.nombre}, debe {pesos(f.saldo)}</option>
                  ))}
                </select>
              </Campo>
            ) : (
              <Campo etiqueta="Ruta">
                <select className="campo" required value={s.zonaId} onChange={(e) => poner({ zonaId: e.target.value })}>
                  <option value="">Elige la ruta</option>
                  {zonas.filter((z) => z.activa).map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                </select>
              </Campo>
            )}
            <dl><Dato nombre="Fecha de radicación">{fechaCorta(hoy())}</Dato></dl>
          </div>
          <p className="mt-3 text-sm text-suave">Llene con exactitud los datos. Los campos con <span className="text-mal">*</span> son obligatorios. La solicitud no tiene ningún costo.</p>

          <FormatoPersona titulo="Datos del solicitante" campos={formato.deudor} datos={s.deudor} alCambiar={(deudor) => poner({ deudor })} />
          {!s.sinCodeudor && <FormatoPersona titulo="Datos del codeudor" campos={formato.codeudor} datos={s.codeudor} alCambiar={(codeudor) => poner({ codeudor })} />}
          {/* Si el crédito anterior tenía codeudor, la renovación también lo necesita. */}
          {!anterior?.codeudor && <label className="mt-4 flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0 accent-marca" checked={s.sinCodeudor} onChange={(e) => poner({ sinCodeudor: e.target.checked, firmaCodeudor: '' })} />
            Sin codeudor. Solo gerencia puede aceptarlo
          </label>}
          {mismaCedula && <Aviso>El codeudor no puede ser el mismo solicitante.</Aviso>}

          <fieldset className="mt-7">
            <legend className="mb-4 w-full border-b-2 border-tinta pb-1 text-lg font-bold">Condiciones del crédito</legend>
            <div className="grid gap-4 md:grid-cols-3">
              <Campo etiqueta="Tipo de crédito">
                <select className="campo" value={s.tipo} onChange={(e) => poner({ tipo: e.target.value as TipoCredito })}>
                  <option value="cuotas">Cuotas de capital e interés</option>
                  <option value="solo_interes">Solo interés</option>
                  {renueva && <option value="acuerdo">Acuerdo de pago, sin interés nuevo</option>}
                </select>
              </Campo>
              <Campo etiqueta="Forma de pago">
                <select className="campo" value={s.frecuencia} onChange={(e) => poner({ frecuencia: e.target.value as Frecuencia })}>
                  {Object.entries(FRECUENCIAS).map(([k, f]) => <option key={k} value={k}>{f.nombre}</option>)}
                </select>
              </Campo>
              {s.tipo !== 'solo_interes' && (
                <Campo etiqueta="Plazo">
                  <select className="campo" value={s.plazoDias} onChange={(e) => poner({ plazoDias: Number(e.target.value) })}>
                    {(acuerdo ? [...PLAZOS, 90, 120, 180, 360] : PLAZOS).map((d) => <option key={d} value={d}>{d} días</option>)}
                  </select>
                </Campo>
              )}
              {!acuerdo && <Campo etiqueta="Interés mensual (%)" ayuda="Con todos los cargos incluidos.">
                <input className="campo" type="number" min="0" max="100" step="0.01" required value={mensual}
                  onChange={(e) => {
                    setMensual(e.target.value)
                    poner({ tasaDiaria: diariaDeMensual(Math.min(100, Math.max(0, Number(e.target.value))) / 100) })
                  }} />
              </Campo>}
              <Campo etiqueta="Modalidad">
                <select className="campo" value={s.modalidad} onChange={(e) => poner({ modalidad: e.target.value as Modalidad })}>
                  {Object.entries(MODALIDADES).map(([k, nombre]) => <option key={k} value={k}>{nombre}</option>)}
                </select>
              </Campo>
            </div>
            {calculo && (
              <dl aria-live="polite" className="mt-4 grid grid-cols-2 gap-5 rounded-lg bg-fondo p-5 md:grid-cols-4">
                <Dato nombre={s.tipo === 'solo_interes' ? 'Interés de cada pago' : 'Cuota'}><span className="text-2xl">{pesos(calculo.cuota)}</span></Dato>
                {calculo.cantidad !== null && <Dato nombre="Número de cuotas">{calculo.cantidad}</Dato>}
                {calculo.total !== null && <Dato nombre="Total a pagar">{pesos(calculo.total)}</Dato>}
                {calculo.total === null && <Dato nombre="Capital">Baja cuando abone</Dato>}
                <Dato nombre="Tasa efectiva anual">{porcentaje(calculo.tasaEA)}{tope !== undefined && `, tope ${porcentaje(tope)}`}</Dato>
                {anterior && !acuerdo && (
                  <>
                    <Dato nombre="Saldo anterior">{pesos(saldo)}</Dato>
                    <Dato nombre="Valor renovado">{pesos(s.capital)}</Dato>
                    <Dato nombre="Valor que se entrega"><span className="text-2xl">{pesos(Math.max(0, s.capital - saldo))}</span></Dato>
                  </>
                )}
              </dl>
            )}
            {pasada && <Aviso>Esta tasa supera el tope de usura de la modalidad. Baja el interés para continuar.</Aviso>}
            {tope === undefined && <Aviso>Falta el tope de usura de este mes. Puedes registrar la solicitud, pero no se podrá aprobar hasta que gerencia lo ponga en Ajustes.</Aviso>}
            {debeMucho && <Aviso>Solo se renueva cuando el saldo es menor al monto prestado. Puedes hacer un acuerdo de pago.</Aviso>}
            {noAlcanza && <Aviso>El valor debe ser mayor que el saldo anterior de {pesos(saldo)}.</Aviso>}
          </fieldset>

          <section className="mt-7">
            <h2 className="mb-4 border-b-2 border-tinta pb-1 text-lg font-bold">Firmas</h2>
            {!s.sinCodeudor && <p>El codeudor responde por la deuda junto con el solicitante.</p>}
            <label className="my-4 flex gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-marca" checked={s.autorizaDatos} onChange={(e) => poner({ autorizaDatos: e.target.checked })} required />
              <span>Autorizamos el tratamiento de nuestros datos personales para estudiar y administrar este crédito. (Texto provisional, por revisar con un abogado.)</span>
            </label>
            <div className="grid gap-8 lg:grid-cols-2">
              {([['Firma del solicitante', s.deudor, 'firmaDeudor'], ['Firma del codeudor', s.codeudor, 'firmaCodeudor']] as const).filter((x) => x[2] === 'firmaDeudor' || !s.sinCodeudor).map(([titulo, persona, clave]) => (
                <div key={clave}>
                  <h3 className="mb-2 font-medium">{titulo}</h3>
                  {enviada
                    ? <img src={s[clave]} alt={titulo} className="h-40 w-full border-b border-tinta object-contain" />
                    : <Firma nombre={titulo} alCambiar={(png) => poner({ [clave]: png })} />}
                  <p className="mt-2">C.C. {persona.cedula || 'sin llenar'}</p>
                </div>
              ))}
            </div>
            <p className="no-imprimir mt-4 text-sm text-suave">La huella se agrega cuando esté definido el lector.</p>
          </section>

          {error && <Aviso>{error} Lo que llenaste sigue aquí.</Aviso>}
          {!enviada && (
            <div className="no-imprimir mt-8 flex flex-wrap items-center justify-end gap-4 border-t border-linea pt-5">
              {faltaFirma && <p className="text-suave">Faltan firmas.</p>}
              <button className="boton-principal" disabled={!calculo || pasada || noAlcanza || debeMucho || mismaCedula || faltaFirma}>{ocupado ? 'Guardando' : 'Registrar solicitud'}</button>
            </div>
          )}
        </fieldset>
      </form>
    </>
  )
}
