import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { useAlmacen, type Ficha } from '../datos/almacen'
import type { Medio, ResultadoVisita } from '../datos/tipos'
import { leerPesos, pesos } from '../dominio/dinero'
import { hoy, sumarDias } from '../dominio/fechas'

export const RESULTADOS: Record<ResultadoVisita, string> = { no_pago: 'No pagó', no_estaba: 'No estaba', promesa: 'Prometió pagar' }

/** `completo` deja cambiar la fecha; en la ruta siempre es hoy. */
export function RegistrarPago({ ficha: f, completo = false }: { ficha: Ficha; completo?: boolean }) {
  const { cobrar } = useAlmacen()
  const [ocupado, setOcupado] = useState(false)
  const [valor, setValor] = useState(Math.min(f.saldo, f.porCobrar || f.valorCuota))
  const [medio, setMedio] = useState<Medio>('efectivo')
  const [fecha, setFecha] = useState(hoy)
  const [sinPago, setSinPago] = useState(false)
  const sePasa = valor > f.saldo

  // Al guardarlo, las listas cambian y este formulario se cierra o empieza de nuevo.
  const deEste = () => ({ id: crypto.randomUUID(), creditoId: f.id, nombre: f.cliente.nombre })
  const guardar = async (cobro: Parameters<typeof cobrar>[0]) => {
    setOcupado(true)
    await cobrar(cobro)
    setOcupado(false)
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void guardar({ ...deEste(), tipo: 'pago', valor, fecha, medio })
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
              onClick={() => guardar({ ...deEste(), tipo: 'visita', fecha: hoy(), resultado: resultado as ResultadoVisita })}>
              {nombre}
            </button>
          ))}
          <button type="button" className="boton" onClick={() => setSinPago(false)}>Cancelar</button>
        </div>
      )}
      {sePasa && <p role="alert" className="w-full text-sm font-medium text-mal">El saldo es {pesos(f.saldo)}. Escribe un valor menor.</p>}
    </form>
  )
}
