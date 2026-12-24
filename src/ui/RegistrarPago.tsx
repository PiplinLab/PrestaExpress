import { Check, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Ficha } from '../datos/almacen'
import { registrarPago, registrarVisita } from '../datos/operaciones'
import type { Medio, ResultadoVisita } from '../datos/tipos'
import { leerPesos, pesos } from '../dominio/dinero'
import { hoy, sumarDias } from '../dominio/fechas'
import { useAccion } from './useAccion'

export const RESULTADOS: Record<ResultadoVisita, string> = { no_pago: 'No pagó', no_estaba: 'No estaba', promesa: 'Prometió pagar' }

/** `completo` deja cambiar la fecha; en la ruta siempre es hoy. */
export function RegistrarPago({ ficha: f, completo = false }: { ficha: Ficha; completo?: boolean }) {
  const { ocupado, error, hacer } = useAccion()
  const [valor, setValor] = useState(Math.min(f.saldo, f.porCobrar || f.valorCuota))
  const [medio, setMedio] = useState<Medio>('efectivo')
  const [fecha, setFecha] = useState(hoy)
  const [sinPago, setSinPago] = useState(false)
  // Se conserva si el envío falla: así reintentar no cobra dos veces.
  const id = useRef(crypto.randomUUID())
  const sePasa = valor > f.saldo

  const pagar = async () => {
    if (await hacer(() => registrarPago({ id: id.current, creditoId: f.id, valor, fecha, medio }))) id.current = crypto.randomUUID()
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void pagar()
      }}
    >
      <label>
        <span className="mb-1 block text-sm text-suave">Valor recibido</span>
        <input className="campo w-32 text-right text-lg font-semibold" inputMode="numeric" value={pesos(valor)} onChange={(e) => setValor(leerPesos(e.target.value))} />
      </label>
      <label>
        <span className="mb-1 block text-sm text-suave">Medio</span>
        <select className="campo w-36" value={medio} onChange={(e) => setMedio(e.target.value as Medio)}>
          <option value="efectivo">Efectivo</option>
          <option value="transferencia">Transferencia</option>
        </select>
      </label>
      {completo && (
        <label>
          <span className="mb-1 block text-sm text-suave">Fecha del pago</span>
          <input type="date" className="campo w-40" required min={sumarDias(hoy(), -7)} max={hoy()} value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
      )}
      <button className="boton-principal" disabled={ocupado || valor === 0 || sePasa}>
        <Check size={18} aria-hidden /> Registrar pago
      </button>
      {!completo && !f.visitaHoy && !sinPago && (
        <button type="button" className="boton-borde" disabled={ocupado} onClick={() => setSinPago(true)}>
          <X size={18} aria-hidden /> Sin pago
        </button>
      )}
      {sinPago && (
        <div role="group" aria-label="Qué pasó" className="flex w-full flex-wrap gap-2">
          {Object.entries(RESULTADOS).map(([resultado, nombre]) => (
            <button key={resultado} type="button" className="boton-borde" disabled={ocupado}
              onClick={() => hacer(() => registrarVisita({ id: id.current, creditoId: f.id, fecha: hoy(), resultado: resultado as ResultadoVisita }))}>
              {nombre}
            </button>
          ))}
          <button type="button" className="boton" onClick={() => setSinPago(false)}>Cancelar</button>
        </div>
      )}
      {sePasa && <p role="alert" className="w-full text-sm font-medium text-mal">El saldo es {pesos(f.saldo)}. Escribe un valor menor.</p>}
      {error && <p role="alert" className="w-full text-sm font-medium text-mal">{error}</p>}
    </form>
  )
}
