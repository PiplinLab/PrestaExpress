import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useAlmacen, type Ficha } from '../datos/almacen'
import type { PagoNuevo } from '../datos/local'
import type { Medio, ResultadoVisita } from '../datos/tipos'
import { pesos } from '../dominio/dinero'
import { hoy, sumarDias, type Fecha } from '../dominio/fechas'
import { EntradaPesos } from './EntradaPesos'

export const RESULTADOS: Record<ResultadoVisita, string> = { no_pago: 'No pagó', no_estaba: 'No estaba', promesa: 'Prometió pagar' }
export const MEDIOS_PAGO: Record<Medio, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia' }

type Props = {
  ficha: Ficha
  /** Se fijan desde afuera al anotar muchos seguidos. */
  fecha: Fecha
  medio: Medio
  enfocar?: boolean
  alGuardar?: (p: PagoNuevo) => void
  children?: ReactNode
}

/**
 * Las casillas del valor, ya llenas con lo que toca. En solo interés son dos, porque
 * hay que saber cuánto es interés y cuánto abona al préstamo.
 */
export function FormularioPago({ ficha: f, fecha, medio, enfocar, alGuardar, children }: Props) {
  const { cobrar } = useAlmacen()
  const soloInteres = f.tipo === 'solo_interes'
  const [valor, setValor] = useState(soloInteres ? Math.min(f.saldoInteres, f.porCobrar || f.valorCuota) : Math.min(f.saldo, f.porCobrar || f.valorCuota))
  const [aCapital, setACapital] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const forma = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (enfocar) forma.current?.querySelector('input')?.focus()
  }, [enfocar])

  const total = valor + (soloInteres ? aCapital : 0)
  const aviso = soloInteres
    ? aCapital > f.saldoCapital ? `Del préstamo solo debe ${pesos(f.saldoCapital)}.` : ''
    : valor > f.saldo ? `Solo debe ${pesos(f.saldo)}. Escribe un valor menor.` : ''

  return (
    <form
      ref={forma}
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const pago: PagoNuevo = { tipo: 'pago', valor: total, medio, ...(soloInteres && { aCapital }) }
        setOcupado(true)
        const envio = cobrar({ id: crypto.randomUUID(), creditoId: f.id, nombre: f.cliente.nombre, fecha, ...pago })
        toast.success(`${f.cliente.nombre} pagó ${pesos(total)}`)
        alGuardar?.(pago)
        // Al guardarlo, las listas cambian y este formulario se cierra o empieza de nuevo.
        void envio.finally(() => setOcupado(false))
      }}
    >
      <label>
        <span className="mb-1 block font-bold">{soloInteres ? 'Interés' : 'Cuánto pagó'}</span>
        <EntradaPesos className="campo w-40 text-right text-xl font-bold" valor={valor} alCambiar={setValor} />
      </label>
      {soloInteres && (
        <label>
          <span className="mb-1 block font-bold">Abono al préstamo</span>
          <EntradaPesos className="campo w-40 text-right text-xl font-bold" valor={aCapital} alCambiar={setACapital} />
        </label>
      )}
      {children}
      <button className="boton-principal" disabled={ocupado || total === 0 || aviso !== ''}><Check size={20} aria-hidden /> Guardar pago</button>
      {aviso && <p role="alert" className="w-full font-bold text-mal">{aviso}</p>}
    </form>
  )
}

export function SelectorMedio({ valor, alCambiar }: { valor: Medio; alCambiar: (m: Medio) => void }) {
  return (
    <label>
      <span className="mb-1 block font-bold">Cómo pagó</span>
      <select className="campo w-44" value={valor} onChange={(e) => alCambiar(e.target.value as Medio)}>
        {Object.entries(MEDIOS_PAGO).map(([m, nombre]) => <option key={m} value={m}>{nombre}</option>)}
      </select>
    </label>
  )
}

export const CasillaFecha = ({ valor, alCambiar }: { valor: Fecha; alCambiar: (f: Fecha) => void }) => (
  <label>
    <span className="mb-1 block font-bold">Qué día pagó</span>
    <input type="date" className="campo w-44" required min={sumarDias(hoy(), -7)} max={hoy()} value={valor} onChange={(e) => e.target.value && alCambiar(e.target.value)} />
  </label>
)

/** `completo` deja cambiar la fecha; en la ruta siempre es hoy. */
export function RegistrarPago({ ficha: f, completo = false }: { ficha: Ficha; completo?: boolean }) {
  const { cobrar } = useAlmacen()
  const [medio, setMedio] = useState<Medio>('efectivo')
  const [fecha, setFecha] = useState(hoy)
  const [sinPago, setSinPago] = useState(false)

  return (
    <div className="space-y-2">
      <FormularioPago ficha={f} fecha={fecha} medio={medio}>
        <SelectorMedio valor={medio} alCambiar={setMedio} />
        {completo && <CasillaFecha valor={fecha} alCambiar={setFecha} />}
      </FormularioPago>
      {!completo && !f.visitaHoy && !sinPago && (
        <button type="button" className="boton-borde" onClick={() => setSinPago(true)}><X size={20} aria-hidden /> No pagó hoy</button>
      )}
      {sinPago && (
        <div role="group" aria-label="Qué pasó" className="flex flex-wrap gap-2">
          {Object.entries(RESULTADOS).map(([resultado, nombre]) => (
            <button key={resultado} type="button" className="boton-borde"
              onClick={() => void cobrar({ id: crypto.randomUUID(), creditoId: f.id, nombre: f.cliente.nombre, tipo: 'visita', fecha: hoy(), resultado: resultado as ResultadoVisita })}>
              {nombre}
            </button>
          ))}
          <button type="button" className="boton" onClick={() => setSinPago(false)}>Cancelar</button>
        </div>
      )}
    </div>
  )
}
