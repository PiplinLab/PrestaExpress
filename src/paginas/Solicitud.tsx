import { ArrowLeft, ArrowRight, Check, CircleCheck, Minus, Plus, Printer } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import { BORRADOR } from '../datos/local'
import { crearSolicitud, datosDeCedula, type SolicitudNueva } from '../datos/operaciones'
import { useUsuario } from '../datos/sesion'
import type { DatosPersona, Persona } from '../datos/tipos'
import { cuotasDelPlazo, diariaDeMensual, FRECUENCIAS, primerPagoSugerido, proximasFechas, type Frecuencia } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { diaDeLaSemana, fechaConDia, hoy } from '../dominio/fechas'
import { CORTO, enPasos, LARGO } from '../dominio/formato'
import { Buscador } from '../ui/Buscador'
import { EntradaPesos } from '../ui/EntradaPesos'
import { Firma } from '../ui/Firma'
import { EnPalabras, Papel } from '../ui/Papel'
import { PasoPersona } from '../ui/PasoPersona'
import { Aviso, Opciones, Titulo } from '../ui/piezas'
import { useAccion } from '../ui/useAccion'

const deFicha = ({ nombre, cedula, telefono, direccion, ocupacion }: Persona): DatosPersona => ({ nombre, cedula, telefono, direccion, ocupacion })

type Clase = 'nuevo' | 'renovacion' | 'acuerdo'
type Hoja = Omit<SolicitudNueva, 'codeudor' | 'plazoDias' | 'tipo' | 'tasaDiaria' | 'primerPago' | 'numCuotas'> & {
  clase: Clase
  tipo: 'cuotas' | 'solo_interes'
  codeudor: DatosPersona
  sinCodeudor: boolean
  /** Lo que la persona escribe: 20, 12.5. */
  mensual: string
  plazoDias: number
  /** Semanal: el día de la semana. Quincenal y mensual: el día del mes. */
  dia: number
  /** Vacíos mientras nadie los cambie: se usan los sugeridos. */
  primerPago: string
  numCuotas: number | null
  autorizaDatos: boolean
}

const vacia = (): Hoja => ({
  id: crypto.randomUUID(), clase: 'nuevo', renuevaId: '', zonaId: '', deudor: {}, codeudor: {}, sinCodeudor: false,
  tipo: 'cuotas', capital: 0, mensual: '', plazoDias: 30, frecuencia: 'quincenal', dia: 1, diaPago: null, primerPago: '', numCuotas: null,
  modalidad: 'consumo', firmaDeudor: '', firmaCodeudor: '', autorizaDatos: false,
})

/** Si la tablet recarga la página a mitad de camino, lo escrito sigue ahí. Se borra al cerrar o al terminar. */
type Borrador = { usuario: string; paso: number; hoja: Hoja }
function leerBorrador(usuario: string): Borrador | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(BORRADOR) ?? 'null') as Borrador | null
    return b?.usuario === usuario ? b : null
  } catch {
    return null
  }
}

const DIAS_SEMANA = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [0, 'Domingo']] as const
const PLAZOS = [[30, '1 mes'], [45, 'Mes y medio'], [60, '2 meses'], [90, '3 meses'], [120, '4 meses'], [180, '6 meses']] as const
const MENSUALES = ['5', '10', '15', '20', '30']

export function Solicitud() {
  const { zonas, fichas } = useAlmacen()
  const { id: usuario } = useUsuario()
  const { ocupado, error, hacer } = useAccion()
  const [guardado] = useState(() => leerBorrador(usuario))
  const activas = zonas.filter((z) => z.activa)
  const empezar = (): Hoja => ({ ...vacia(), zonaId: activas.length === 1 ? activas[0]!.id : '' })
  const [s, setS] = useState<Hoja>(() => guardado?.hoja ?? empezar())
  const [paso, setPaso] = useState(guardado?.paso ?? 0)
  const [enviada, setEnviada] = useState(false)
  const poner = (cambio: Partial<Hoja>) => setS((x) => ({ ...x, ...cambio }))

  useEffect(() => {
    if (enviada) sessionStorage.removeItem(BORRADOR)
    else sessionStorage.setItem(BORRADOR, JSON.stringify({ usuario, paso, hoja: s } satisfies Borrador))
  }, [usuario, paso, s, enviada])

  const nuevo = s.clase === 'nuevo'
  const acuerdo = s.clase === 'acuerdo'
  const anterior = fichas.find((f) => f.id === s.renuevaId)
  const saldo = nuevo ? 0 : (anterior?.saldo ?? 0)
  const tipo = acuerdo ? ('acuerdo' as const) : s.tipo
  const conDia = s.frecuencia === 'quincenal' || s.frecuencia === 'mensual'
  const primerPago = s.primerPago || primerPagoSugerido(s.frecuencia, s.dia, hoy())
  const condiciones = {
    tipo, frecuencia: s.frecuencia, modalidad: s.modalidad, primerPago,
    // El acuerdo reparte lo que ya se debe, sin interés nuevo.
    capital: acuerdo ? saldo : s.capital,
    tasaDiaria: acuerdo ? 0 : diariaDeMensual(Math.min(100, Number(s.mensual.replace(',', '.')) || 0) / 100),
    plazoDias: tipo === 'solo_interes' ? null : s.plazoDias,
    diaPago: conDia ? s.dia : null,
    numCuotas: tipo === 'solo_interes' ? null : (s.numCuotas ?? cuotasDelPlazo(s.plazoDias, s.frecuencia)),
  }

  const formato = nuevo ? LARGO : CORTO
  const cliente = enPasos(formato.deudor)
  const fiador = enPasos(formato.codeudor)
  const mismaCedula = !s.sinCodeudor && !!s.deudor.cedula && s.deudor.cedula === s.codeudor.cedula
  const debeMucho = s.clase === 'renovacion' && anterior !== undefined && saldo >= anterior.capital
  const noAlcanza = s.clase === 'renovacion' && anterior !== undefined && s.capital > 0 && s.capital <= saldo
  const faltaEnPrestamo = !s.zonaId || condiciones.capital <= 0 || (!acuerdo && s.mensual === '') || debeMucho || noAlcanza || (!nuevo && !anterior)
  const faltanOpciones = (campos: typeof formato.deudor, datos: DatosPersona) => campos.some((c) => c.tipo === 'opciones' && c.obligatorio && !datos[c.clave])

  const persona = (quien: 'deudor' | 'codeudor') => ({
    datos: s[quien], de: quien,
    alCambiar: (clave: string, valor: string) => poner({ [quien]: { ...s[quien], [clave]: valor } }),
  })
  const elegirCredito = (f: Ficha) => {
    poner({
      renuevaId: f.id, zonaId: f.zonaId, sinCodeudor: false, deudor: deFicha(f.cliente), codeudor: f.codeudor ? deFicha(f.codeudor) : {},
      capital: s.clase === 'renovacion' ? f.capital : 0,
      ...(s.clase === 'renovacion' && { tipo: f.tipo === 'solo_interes' ? 'solo_interes' : 'cuotas', mensual: f.tasaDiaria > 0 ? String(Math.round(f.tasaDiaria * 300_000) / 100) : '' }),
      frecuencia: f.frecuencia, dia: f.diaPago ?? (f.primerPago && f.frecuencia === 'semanal' ? diaDeLaSemana(f.primerPago) : 1), primerPago: '', numCuotas: null,
    })
  }

  const PASOS = [
    { titulo: 'El préstamo', listo: !faltaEnPrestamo, ver: () => <ElPrestamo {...{ s, poner, activas, anterior, saldo, elegirCredito, debeMucho, noAlcanza, fichas, empezar }} /> },
    { titulo: 'Cuándo paga', listo: true, ver: () => <CuandoPaga {...{ s, poner, condiciones }} /> },
    ...(nuevo ? [
      { titulo: 'El cliente', listo: true, ver: () => <><Autollenado {...{ s, poner, fichas }} quien="deudor" /><PasoPersona campos={cliente.quien} {...persona('deudor')} /></> },
      { titulo: 'Su trabajo', listo: !faltanOpciones(cliente.trabajo, s.deudor), ver: () => <PasoPersona campos={cliente.trabajo} {...persona('deudor')} /> },
      { titulo: 'Quién lo conoce', listo: true, ver: () => <PasoPersona campos={cliente.referencias} {...persona('deudor')} /> },
    ] : [
      { titulo: 'El cliente', listo: true, ver: () => <><Autollenado {...{ s, poner, fichas }} quien="deudor" /><p className="mb-4 text-lg">Pregúntale si algo cambió y corrígelo aquí.</p><PasoPersona campos={formato.deudor} {...persona('deudor')} /></> },
    ]),
    {
      titulo: 'El fiador',
      listo: s.sinCodeudor || (!mismaCedula && !faltanOpciones(fiador.trabajo, s.codeudor)),
      ver: () => (
        <>
          {/* Si el préstamo anterior tenía fiador, la renovación también lo necesita. */}
          {!anterior?.codeudor && (
            <div className="mb-5">
              <Opciones nombre="¿Tiene fiador?" valor={s.sinCodeudor ? 'no' : 'si'} alElegir={(v) => poner({ sinCodeudor: v === 'no', firmaCodeudor: '' })} opciones={[['si', 'Tiene fiador'], ['no', 'No tiene fiador']] as const} />
              {s.sinCodeudor && <p className="mt-3 text-lg">Queda pendiente de que gerencia lo acepte sin fiador.</p>}
            </div>
          )}
          {!s.sinCodeudor && <><Autollenado {...{ s, poner, fichas }} quien="codeudor" /><PasoPersona campos={nuevo ? [...fiador.quien, ...fiador.trabajo, ...fiador.referencias] : formato.codeudor} {...persona('codeudor')} /></>}
          {mismaCedula && <Aviso>El fiador no puede ser el mismo cliente.</Aviso>}
        </>
      ),
    },
    {
      titulo: 'Firmar',
      listo: s.autorizaDatos && !!s.firmaDeudor && (s.sinCodeudor || !!s.firmaCodeudor),
      ver: () => (
        <>
          <div className="rounded-md border-l-8 border-sol bg-accion-fondo p-4 text-lg">
            <p className="mb-1 text-xl font-extrabold">{s.deudor.nombre}, {pesos(condiciones.capital)}</p>
            <EnPalabras {...condiciones} />
            {s.clase === 'renovacion' && <p className="mt-2">Debe {pesos(saldo)} del préstamo anterior, así que se le entregan <strong>{pesos(s.capital - saldo)}</strong>.</p>}
          </div>
          <label className="my-5 flex gap-3 text-lg">
            <input type="checkbox" className="mt-1 size-6 shrink-0 accent-accion" checked={s.autorizaDatos} onChange={(e) => poner({ autorizaDatos: e.target.checked })} />
            <span>Autorizamos el uso de nuestros datos personales para estudiar y manejar este crédito. <span className="text-suave">(Texto por revisar con un abogado.)</span></span>
          </label>
          <div className="grid gap-6 lg:grid-cols-2">
            <RecuadroFirma titulo="Firma del cliente" de={s.deudor} png={s.firmaDeudor} alFirmar={(firmaDeudor) => poner({ firmaDeudor })} />
            {!s.sinCodeudor && <RecuadroFirma titulo="Firma del fiador" de={s.codeudor} png={s.firmaCodeudor} alFirmar={(firmaCodeudor) => poner({ firmaCodeudor })} />}
          </div>
        </>
      ),
    },
  ]
  const actual = PASOS[paso] ?? PASOS[0]!
  const ultimo = paso === PASOS.length - 1

  const ir = (n: number) => {
    setPaso(n)
    window.scrollTo(0, 0)
  }
  const seguir = async (e: FormEvent) => {
    e.preventDefault()
    if (!actual.listo) return
    if (!ultimo) return ir(paso + 1)
    if (!(await hacer(() => crearSolicitud({ ...s, ...condiciones, renuevaId: nuevo ? '' : s.renuevaId, codeudor: s.sinCodeudor ? null : s.codeudor })))) return
    setEnviada(true)
    window.scrollTo(0, 0)
  }
  const otra = () => {
    setS(empezar())
    setEnviada(false)
    ir(0)
  }

  if (enviada)
    return (
      <>
        <section role="status" className="no-imprimir mb-5 flex flex-wrap items-center gap-3 rounded-md bg-bien-fondo p-4 text-bien">
          <CircleCheck size={28} aria-hidden />
          <p className="flex-1 text-xl font-extrabold">Solicitud guardada. Falta que gerencia la apruebe.</p>
          <button className="boton-borde" onClick={() => window.print()}><Printer size={20} aria-hidden /> Imprimir</button>
          <button className="boton-principal" onClick={otra}>Hacer otra</button>
          <Link className="boton-borde" to="/solicitudes">Ver solicitudes</Link>
        </section>
        <Papel hoja={{
          ...condiciones, fecha: hoy(), renuevaId: nuevo ? null : s.renuevaId, ruta: zonas.find((z) => z.id === s.zonaId)?.nombre ?? '',
          datos: { cliente: s.deudor, ...(!s.sinCodeudor && { codeudor: s.codeudor }) }, firmas: [s.firmaDeudor, ...(s.sinCodeudor ? [] : [s.firmaCodeudor])],
        }} />
      </>
    )

  return (
    <>
      <Titulo accion={paso > 0 && <button className="boton-borde" onClick={otra}>Empezar de nuevo</button>}>
        {nuevo ? 'Préstamo nuevo' : acuerdo ? 'Acuerdo de pago' : 'Renovar préstamo'}
      </Titulo>
      <ol className="mb-5 flex gap-1.5" aria-label="Pasos">
        {PASOS.map((p, i) => (
          <li key={p.titulo} className="min-w-0 flex-1" aria-current={i === paso ? 'step' : undefined}>
            <button disabled={i >= paso} onClick={() => ir(i)}
              className={`flex min-h-12 w-full items-center gap-2 border-t-8 pt-1.5 text-left leading-tight font-bold ${i < paso ? 'border-bien text-bien' : i === paso ? 'border-accion text-tinta' : 'border-linea text-suave'}`}>
              {i < paso && <Check size={18} className="shrink-0" aria-hidden />}
              <span className={i === paso ? '' : 'max-lg:sr-only'}>{i + 1}. {p.titulo}</span>
            </button>
          </li>
        ))}
      </ol>
      <form key={paso} onSubmit={seguir} className="panel p-4 md:p-7">
        <fieldset disabled={ocupado} className="min-w-0">
          <h2 className="mb-4 text-2xl font-extrabold">{actual.titulo}</h2>
          {actual.ver()}
          {error && <Aviso>{error} Lo que llenaste sigue aquí.</Aviso>}
          <div className="mt-8 flex flex-wrap justify-between gap-3 border-t border-linea pt-5">
            {paso > 0 ? <button type="button" className="boton-borde text-lg" onClick={() => ir(paso - 1)}><ArrowLeft size={20} aria-hidden /> Atrás</button> : <span />}
            <button className="boton-principal min-w-44 text-lg" disabled={!actual.listo}>
              {ultimo ? (ocupado ? 'Guardando' : 'Guardar solicitud') : <>Seguir <ArrowRight size={20} aria-hidden /></>}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  )
}

function RecuadroFirma({ titulo, de, png, alFirmar }: { titulo: string; de: DatosPersona; png: string; alFirmar: (png: string) => void }) {
  // Si vuelve a este paso con la firma ya hecha, se le muestra en vez de pedirla otra vez.
  const [inicial] = useState(png)
  return (
    <div>
      <h3 className="text-lg font-bold">{titulo}</h3>
      <p className="mb-2">{de.nombre}, C.C. {de.cedula}</p>
      {inicial && png === inicial
        ? <><img src={png} alt={titulo} className="h-52 w-full rounded-md border-2 border-linea object-contain" /><button type="button" className="boton-borde mt-3" onClick={() => alFirmar('')}>Firmar otra vez</button></>
        : <Firma nombre={titulo} alCambiar={alFirmar} />}
    </div>
  )
}

type Llenar = { s: Hoja; poner: (c: Partial<Hoja>) => void; fichas: Ficha[]; quien: 'deudor' | 'codeudor' }

/** Al terminar de escribir una cédula conocida, trae lo que esa persona ya había llenado. Nunca pisa lo escrito. */
function Autollenado({ s, poner, fichas, quien }: Llenar) {
  const [traido, setTraido] = useState('')
  const ultima = useRef({ s, poner, fichas })
  useEffect(() => {
    ultima.current = { s, poner, fichas }
  })
  const cedula = s[quien].cedula ?? ''
  useEffect(() => {
    setTraido('')
    if (cedula.length < 5) return
    let vigente = true
    const espera = setTimeout(async () => {
      const conocidos = ultima.current.fichas.flatMap((f) => [f.cliente, f.codeudor])
      const ficha = conocidos.find((p) => p?.cedula === cedula)
      // Sin internet basta con lo que ya está en las listas.
      const antes = await datosDeCedula(cedula).catch(() => null)
      if (!vigente || (!ficha && !antes)) return
      const actual = ultima.current.s[quien]
      const escrito = Object.fromEntries(Object.entries(actual).filter(([, v]) => v))
      const lleno = { ...antes, ...(ficha && Object.fromEntries(Object.entries(deFicha(ficha)).filter(([, v]) => v))), ...escrito }
      if (Object.keys(lleno).every((k) => lleno[k] === actual[k])) return
      ultima.current.poner({ [quien]: lleno })
      setTraido(lleno.nombre ?? '')
    }, 400)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [cedula, quien])

  const deuda = fichas.filter((f) => f.id !== s.renuevaId && f.saldo > 0 && f.cliente.cedula === cedula)
  return (
    <div aria-live="polite" className="space-y-3 pb-1">
      {traido && <p className="rounded-md bg-bien-fondo p-3 text-lg font-bold text-bien">Ya conocemos a {traido}. Llenamos lo que teníamos; revisa que siga igual.</p>}
      {deuda.map((f) => <p key={f.id} className="rounded-md bg-ojo-fondo p-3 text-lg font-bold text-ojo">Ya debe {pesos(f.saldo)} del préstamo {f.codigo}.</p>)}
    </div>
  )
}

const pregunta = (texto: string, hijos: ReactNode, ayuda?: string) => (
  <div>
    <p className="mb-1.5 text-lg font-bold">{texto}</p>
    {hijos}
    {ayuda && <p className="mt-1 text-suave">{ayuda}</p>}
  </div>
)

type PropsPrestamo = {
  s: Hoja; poner: (c: Partial<Hoja>) => void; activas: { id: string; nombre: string }[]; anterior?: Ficha; saldo: number
  elegirCredito: (f: Ficha) => void; debeMucho: boolean; noAlcanza: boolean; fichas: Ficha[]; empezar: () => Hoja
}

function ElPrestamo({ s, poner, activas, anterior, saldo, elegirCredito, debeMucho, noAlcanza, fichas, empezar }: PropsPrestamo) {
  const nuevo = s.clase === 'nuevo'
  const acuerdo = s.clase === 'acuerdo'

  return (
    <div className="space-y-6">
      {pregunta('¿Qué vas a hacer?', <Opciones nombre="Qué vas a hacer" valor={s.clase}
        opciones={[['nuevo', 'Préstamo nuevo'], ['renovacion', 'Renovar'], ['acuerdo', 'Acuerdo de pago']] as const}
        alElegir={(clase) => clase !== s.clase && poner({ ...empezar(), id: s.id, clase })} />,
        acuerdo ? 'Reparte lo que ya debe en cuotas, sin cobrarle más interés.' : undefined)}

      {!nuevo && (anterior ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border-2 border-tinta p-4">
          <p className="text-lg"><strong className="text-xl">{anterior.codigo}. {anterior.cliente.nombre}</strong><br />Se le prestaron {pesos(anterior.capital)} y debe <strong>{pesos(saldo)}</strong></p>
          <button type="button" className="boton-borde" onClick={() => poner({ ...empezar(), id: s.id, clase: s.clase })}>Cambiar</button>
        </div>
      ) : <Buscador etiqueta="¿De quién es el préstamo?" fichas={fichas.filter((f) => f.saldo > 0)} alElegir={elegirCredito} enfocar />)}
      {debeMucho && <Aviso>Todavía no se puede renovar. Debe {pesos(saldo)} y se le prestaron {pesos(anterior!.capital)}: tiene que deber menos de lo que se le prestó.</Aviso>}

      {(nuevo || (anterior && !debeMucho)) && (
        <>
          {nuevo && activas.length > 1 && pregunta('¿De qué ruta?', <Opciones nombre="Ruta" valor={s.zonaId} opciones={activas.map((z) => [z.id, z.nombre] as const)} alElegir={(zonaId) => poner({ zonaId })} />)}
          {!acuerdo && (
            <label className="block max-w-xs">
              <span className="mb-1.5 block text-lg font-bold">¿Cuánto se le presta?</span>
              <EntradaPesos className="campo h-16 text-3xl font-extrabold" valor={s.capital} alCambiar={(capital) => poner({ capital })} />
            </label>
          )}
          {noAlcanza && <Aviso>Tiene que ser más de los {pesos(saldo)} que debe.</Aviso>}
          {s.clase === 'renovacion' && s.capital > saldo && <p className="text-xl">Se le entregan <strong>{pesos(s.capital - saldo)}</strong></p>}

          {!acuerdo && pregunta('¿Cómo va a pagar?', <Opciones nombre="Cómo va a pagar" valor={s.tipo} alElegir={(tipo) => poner({ tipo, numCuotas: null, ...(tipo === 'solo_interes' && { frecuencia: 'mensual', primerPago: '' }) })}
            opciones={[['cuotas', 'En cuotas'], ['solo_interes', 'Solo el interés']] as const} />,
            s.tipo === 'cuotas' ? 'Cada cuota lleva una parte de lo prestado y una parte de interés.' : 'Paga el interés y sigue debiendo lo mismo, hasta que abone.')}

          {!acuerdo && pregunta('¿Interés de cada mes?', (
            <div className="flex flex-wrap items-center gap-2">
              <Opciones nombre="Interés de cada mes" valor={s.mensual} opciones={MENSUALES.map((m) => [m, `${m} %`] as const)} alElegir={(mensual) => poner({ mensual })} />
              <label className="flex items-center gap-2 text-lg font-bold"><span>Otro</span>
                <input className="campo w-24 text-right" aria-label="Otro interés, en %" inputMode="decimal" value={s.mensual} onChange={(e) => /^\d{0,3}([.,]\d{0,2})?$/.test(e.target.value) && poner({ mensual: e.target.value })} /> %
              </label>
            </div>
          ))}

          {s.tipo === 'cuotas' || acuerdo ? pregunta('¿Cuánto tiempo?', (
            <div className="flex flex-wrap items-center gap-2">
              <Opciones nombre="Cuánto tiempo" valor={s.plazoDias} opciones={PLAZOS} alElegir={(plazoDias) => poner({ plazoDias, numCuotas: null })} />
              <label className="flex items-center gap-2 text-lg font-bold"><span>Otro</span>
                <input className="campo w-24 text-right" aria-label="Otro tiempo, en días" inputMode="numeric" value={s.plazoDias || ''}
                  onChange={(e) => poner({ plazoDias: Math.min(720, Number(e.target.value.replace(/\D/g, ''))) || 1, numCuotas: null })} /> días
              </label>
            </div>
          )) : null}
        </>
      )}
    </div>
  )
}

function CuandoPaga({ s, poner, condiciones: c }: { s: Hoja; poner: (c: Partial<Hoja>) => void; condiciones: Parameters<typeof EnPalabras>[0] & { numCuotas: number | null } }) {
  const cuotas = c.numCuotas
  const fechas = proximasFechas(s.frecuencia, s.dia, hoy())
  return (
    <div className="space-y-6">
      {pregunta('¿Cada cuánto paga?', <Opciones nombre="Cada cuánto paga" valor={s.frecuencia}
        opciones={Object.entries(FRECUENCIAS).map(([k, f]) => [k as Frecuencia, f.nombre] as const)}
        alElegir={(frecuencia) => poner({ frecuencia, dia: frecuencia === 'semanal' ? 6 : 1, primerPago: '', numCuotas: null })} />)}

      {s.frecuencia === 'semanal' && pregunta('¿Qué día?', <Opciones nombre="Qué día" valor={s.dia} opciones={DIAS_SEMANA} alElegir={(dia) => poner({ dia, primerPago: '' })} />)}
      {s.frecuencia === 'quincenal' && pregunta('¿Qué días?', (
        <select className="campo w-auto min-w-48" aria-label="Qué días" value={s.dia} onChange={(e) => poner({ dia: Number(e.target.value), primerPago: '' })}>
          {Array.from({ length: 15 }, (_, i) => <option key={i} value={i + 1}>El {i + 1} y el {i + 16}</option>)}
        </select>
      ))}
      {s.frecuencia === 'mensual' && pregunta('¿Qué día del mes?', (
        <select className="campo w-auto min-w-32" aria-label="Qué día del mes" value={s.dia} onChange={(e) => poner({ dia: Number(e.target.value), primerPago: '' })}>
          {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>El {i + 1}</option>)}
        </select>
      ))}
      {pregunta('¿Cuándo es el primer pago?', <Opciones nombre="Primer pago" valor={c.primerPago} opciones={fechas.map((f) => [f, fechaConDia(f)] as const)} alElegir={(primerPago) => poner({ primerPago })} />)}

      {cuotas !== null && pregunta('¿En cuántas cuotas?', (
        <div className="flex items-center gap-2">
          <button type="button" className="boton-borde px-3" aria-label="Una cuota menos" disabled={cuotas <= 1} onClick={() => poner({ numCuotas: cuotas - 1 })}><Minus aria-hidden /></button>
          <input className="campo w-20 text-center text-2xl font-extrabold" aria-label="Número de cuotas" inputMode="numeric" value={cuotas}
            onChange={(e) => poner({ numCuotas: Math.min(400, Number(e.target.value.replace(/\D/g, ''))) || 1 })} />
          <button type="button" className="boton-borde px-3" aria-label="Una cuota más" onClick={() => poner({ numCuotas: Math.min(400, cuotas + 1) })}><Plus aria-hidden /></button>
        </div>
      ))}

      <div aria-live="polite" className="rounded-md bg-tinta p-5 text-xl leading-relaxed text-white [&_strong]:text-sol">
        <EnPalabras {...c} />
      </div>
    </div>
  )
}
