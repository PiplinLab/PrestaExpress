import { Check, Phone, Undo2, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAlmacen, type FichaCredito } from '../datos/almacen'
import { visitaDeHoy } from '../datos/consultas'
import { leerPesos, pesos } from '../dominio/dinero'
import { fechaLarga, hoy } from '../dominio/fechas'
import { Titulo, Vacio } from '../ui/piezas'

export function Cobros() {
  const { fichas, zonas } = useAlmacen()
  const [params, setParams] = useSearchParams()
  const zona = zonas.find((z) => z.id === params.get('zona')) ?? zonas[0]!

  const ruta = fichas.filter((f) => f.zona.id === zona.id && (f.situacion.porCobrarHoy > 0 || visitaDeHoy(f)))
  const pendientes = ruta.filter((f) => !visitaDeHoy(f))
  const visitados = ruta.filter(visitaDeHoy)
  const recaudado = visitados.reduce((s, f) => s + visitaDeHoy(f)!.valor, 0)

  return (
    <>
      <Titulo detalle={<span className="inline-block first-letter:uppercase">{fechaLarga(hoy())}</span>}>Cobros de hoy</Titulo>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label="Zona" className="flex overflow-hidden rounded-lg border border-linea bg-white">
          {zonas.map((z) => (
            <button
              key={z.id}
              aria-pressed={z.id === zona.id}
              onClick={() => setParams({ zona: z.id }, { replace: true })}
              className={`min-h-11 px-4 font-semibold ${z.id === zona.id ? 'bg-marca text-white' : 'hover:bg-fondo'}`}
            >
              {z.nombre}
            </button>
          ))}
        </div>
        <p>
          <strong className="text-lg">{pesos(recaudado)}</strong>{' '}
          <span className="text-suave">recaudado, {pendientes.length} por visitar</span>
        </p>
      </div>

      {ruta.length === 0 && <Vacio>No hay cobros para hoy en {zona.nombre}.</Vacio>}
      <ul className="space-y-3">
        {pendientes.map((f) => <Pendiente key={f.id} ficha={f} />)}
      </ul>

      {visitados.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-bold">Ya visitados</h2>
          <ul className="panel divide-y divide-linea">
            {visitados.map((f) => <Visitado key={f.id} ficha={f} />)}
          </ul>
        </section>
      )}
    </>
  )
}

function Pendiente({ ficha: f }: { ficha: FichaCredito }) {
  const { registrarVisita } = useAlmacen()
  const { porCobrarHoy, atrasado, saldo } = f.situacion
  const [valor, setValor] = useState(porCobrarHoy)
  const sePasa = valor > saldo

  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-56 flex-1">
          <Link to={`/prestamos/${f.id}`} className="text-lg font-semibold underline-offset-4 hover:underline">
            {f.cliente.nombre}
          </Link>
          <p className="text-suave">{f.cliente.direccion}</p>
          <a href={`tel:${f.cliente.telefono.replace(/\s/g, '')}`} className="mt-1 inline-flex min-h-9 items-center gap-2 font-medium text-marca-2">
            <Phone size={16} aria-hidden /> {f.cliente.telefono}
          </a>
          {atrasado > 0 && (
            <p className="mt-1 text-sm font-medium text-ojo">Incluye {pesos(atrasado)} de cuotas atrasadas</p>
          )}
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            registrarVisita(f.id, valor)
          }}
        >
          <label>
            <span className="mb-1 block text-sm text-suave">Valor recibido</span>
            <input
              className="campo w-36 text-right text-lg font-semibold"
              inputMode="numeric"
              value={pesos(valor)}
              onChange={(e) => setValor(leerPesos(e.target.value))}
            />
          </label>
          <button className="boton-principal" disabled={valor === 0 || sePasa}>
            <Check size={18} aria-hidden /> Registrar pago
          </button>
          <button type="button" className="boton-borde" onClick={() => registrarVisita(f.id, 0)}>
            <X size={18} aria-hidden /> No pagó
          </button>
          {sePasa && <p role="alert" className="w-full text-sm font-medium text-mal">El saldo es {pesos(saldo)}. Escribe un valor menor.</p>}
        </form>
      </div>
    </li>
  )
}

function Visitado({ ficha: f }: { ficha: FichaCredito }) {
  const { anularVisita } = useAlmacen()
  const visita = visitaDeHoy(f)!
  return (
    <li className="flex items-center justify-between gap-3 p-4">
      <span>
        <span className="block font-semibold">{f.cliente.nombre}</span>
        <span className={visita.valor > 0 ? 'text-bien' : 'text-mal'}>
          {visita.valor > 0 ? `Pagó ${pesos(visita.valor)}` : 'No pagó'}
        </span>
      </span>
      <button className="boton-borde" onClick={() => anularVisita(f.id, visita.id)}>
        <Undo2 size={18} aria-hidden /> Anular
      </button>
    </li>
  )
}
