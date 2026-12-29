import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import type { PagoNuevo } from '../datos/local'
import type { Medio } from '../datos/tipos'
import { cuandoPaga } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta, hoy, type Fecha } from '../dominio/fechas'
import { Buscador } from '../ui/Buscador'
import { Estado, Titulo } from '../ui/piezas'
import { CasillaFecha, FormularioPago, MEDIOS_PAGO, SelectorMedio } from '../ui/RegistrarPago'

type Anotado = { n: number; ficha: Ficha; pago: PagoNuevo; fecha: Fecha }

/** Para digitar muchos pagos seguidos: código, Enter, valor, Enter. */
export function Anotar() {
  const { fichas } = useAlmacen()
  const [elegida, setElegida] = useState<Ficha | null>(null)
  const [medio, setMedio] = useState<Medio>('efectivo')
  const [fecha, setFecha] = useState<Fecha>(hoy)
  const [anotados, setAnotados] = useState<Anotado[]>([])
  const casilla = useRef<HTMLInputElement>(null)
  const f = elegida && fichas.find((x) => x.id === elegida.id)
  const total = anotados.reduce((s, a) => s + a.pago.valor, 0)

  const volver = () => {
    setElegida(null)
    // Espera a que la casilla aparezca otra vez.
    setTimeout(() => casilla.current?.focus())
  }

  return (
    <>
      <Titulo detalle="Escribe el código, oprime Enter, revisa el valor y oprime Enter otra vez.">Anotar pagos</Titulo>
      <div className="mb-4 flex flex-wrap gap-3">
        <CasillaFecha valor={fecha} alCambiar={setFecha} />
        <SelectorMedio valor={medio} alCambiar={setMedio} />
      </div>
      <section className="panel border-2 border-tinta p-4 md:p-5">
        {!f ? (
          <Buscador etiqueta="Código del cliente" fichas={fichas.filter((x) => x.saldo > 0)} alElegir={setElegida} casilla={casilla} enfocar />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-extrabold">{f.codigo}. {f.cliente.nombre}</h2>
                <p className="text-suave">{f.zona.nombre}. {cuandoPaga(f)}, {pesos(f.valorCuota)}. Debe {pesos(f.saldo)}</p>
              </div>
              <Estado valor={f.estado} />
            </div>
            <FormularioPago key={f.id} ficha={f} fecha={fecha} medio={medio} enfocar
              alGuardar={(pago) => {
                setAnotados((xs) => [{ n: xs.length + 1, ficha: f, pago, fecha }, ...xs])
                volver()
              }}>
              <button type="button" className="boton-borde order-last" onClick={volver}>Otro cliente</button>
            </FormularioPago>
          </>
        )}
      </section>

      {anotados.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-xl font-bold">Anotados ahora: {anotados.length} {anotados.length === 1 ? 'pago' : 'pagos'}, {pesos(total)}</h2>
          <ul className="panel divide-y divide-linea">
            {anotados.map((a) => (
              <li key={a.n} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <span>
                  <Link className="font-bold underline-offset-4 hover:underline" to={`/prestamos/${a.ficha.id}`}>{a.ficha.codigo}. {a.ficha.cliente.nombre}</Link>
                  <span className="block text-suave">{fechaCorta(a.fecha)}, {MEDIOS_PAGO[a.pago.medio].toLowerCase()}{a.pago.aCapital ? `, con abono al préstamo de ${pesos(a.pago.aCapital)}` : ''}</span>
                </span>
                <strong className="text-xl">{pesos(a.pago.valor)}</strong>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-suave">Si anotaste uno mal, ábrelo tocando el nombre. Gerencia lo puede anular.</p>
        </section>
      )}
    </>
  )
}
