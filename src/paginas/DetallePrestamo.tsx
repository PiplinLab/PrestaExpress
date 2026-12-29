import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAlmacen, type Ficha } from '../datos/almacen'
import { anularPago, darDescuento, marcarRecuperacion } from '../datos/operaciones'
import { useUsuario } from '../datos/sesion'
import { pedir, supabase, textoDe } from '../datos/supabase'
import type { ResultadoVisita } from '../datos/tipos'
import { cuandoPaga, mensualDe } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaConDia, fechaCorta, hoy } from '../dominio/fechas'
import { Aviso, CampoPesos, Cargando, ConMotivo, Dato, Estado, Titulo, Vacio } from '../ui/piezas'
import { BotonRecibo } from '../ui/Recibo'
import { MEDIOS_PAGO, RegistrarPago, RESULTADOS } from '../ui/RegistrarPago'
import { useAccion } from '../ui/useAccion'
import { NoExiste } from './NoExiste'

type Cuota = { numero: number; vence: string; valor: number }
type Pago = {
  id: string; fecha: string; valor: number; capital: number; interes: number; medio: string; nota: string; registrado_en: string
  pago_anulaciones: { motivo: string } | null
  pago_validaciones: { validado_en: string } | null
}
type Visita = { id: string; fecha: string; resultado: ResultadoVisita; registrada_en: string }
type Historia = { cuotas: Cuota[]; pagos: Pago[]; visitas: Visita[] }

const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', descuento: 'Descuento', renovacion: 'Cancelado con la renovación',
}

async function traerHistoria(id: string): Promise<Historia> {
  const [cuotas, pagos, visitas] = await Promise.all([
    pedir(supabase.from('cuotas').select('numero, vence, valor').eq('credito_id', id).order('numero').returns<Cuota[]>()),
    pedir(supabase.from('pagos')
      .select('id, fecha, valor, capital, interes, medio, nota, registrado_en, pago_anulaciones(motivo), pago_validaciones(validado_en)')
      .eq('credito_id', id).order('registrado_en', { ascending: false }).returns<Pago[]>()),
    pedir(supabase.from('visitas').select('id, fecha, resultado, registrada_en').eq('credito_id', id).returns<Visita[]>()),
  ])
  return { cuotas, pagos, visitas }
}

export function DetallePrestamo() {
  const { id } = useParams()
  const f = useAlmacen().fichas.find((x) => x.id === id)
  const [historia, setHistoria] = useState<Historia | null>(null)
  const [falla, setFalla] = useState('')

  // La ficha cambia cada vez que las listas se actualizan, por ejemplo tras un pago.
  useEffect(() => {
    if (!f) return
    let vigente = true
    traerHistoria(f.id).then((h) => vigente && setHistoria(h), (e) => vigente && setFalla(textoDe(e)))
    return () => {
      vigente = false
    }
  }, [f])

  if (!f) return <NoExiste />

  return (
    <>
      <Link to="/prestamos" className="mb-3 inline-flex min-h-11 items-center gap-2 font-bold text-accion">
        <ArrowLeft size={18} aria-hidden /> Préstamos
      </Link>
      <Titulo detalle={`Código ${f.codigo}, ${f.zona.nombre}${f.enRecuperacion ? ', en recuperación' : ''}`} accion={<Estado valor={f.estado} />}>{f.cliente.nombre}</Titulo>

      <dl className="panel grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
        <Dato nombre="Debe"><span className="text-3xl">{pesos(f.saldo)}</span></Dato>
        <Dato nombre="Atrasado"><span className={`text-3xl ${f.atrasado > 0 ? 'text-mal' : ''}`}>{pesos(f.atrasado)}</span></Dato>
        <Dato nombre="Ha pagado"><span className="text-3xl">{pesos(f.pagado)}</span></Dato>
        <Dato nombre="Días atrasado"><span className="text-3xl">{f.diasAtraso}</span></Dato>
        <Dato nombre="Se le prestó">{pesos(f.capital)}{f.tasaDiaria > 0 && `, al ${mensualDe(f.tasaDiaria)} % al mes`}</Dato>
        {f.total !== null
          ? <Dato nombre="Total con el interés">{pesos(f.total)}</Dato>
          : <Dato nombre="Falta que abone">{pesos(f.saldoCapital)}</Dato>}
        <Dato nombre={f.tipo === 'solo_interes' ? 'Interés que paga' : 'Cuota'}>{pesos(f.valorCuota)}</Dato>
        <Dato nombre="Cuándo paga">{cuandoPaga(f)}</Dato>
        <Dato nombre="Próximo pago">{f.proximoPago ? fechaConDia(f.proximoPago) : 'Ninguno'}</Dato>
        <Dato nombre="Empezó y termina">{fechaCorta(f.desembolso)} {f.termina ? `a ${fechaCorta(f.termina)}` : 'hasta que abone todo'}</Dato>
        <Dato nombre="Teléfono">{f.cliente.telefono || 'Sin teléfono'}</Dato>
        <Dato nombre="Dirección">{f.cliente.direccion || 'Sin dirección'}</Dato>
        <Dato nombre="Fiador">{f.codeudor ? `${f.codeudor.nombre} ${f.codeudor.telefono}` : 'Sin fiador'}</Dato>
      </dl>

      {f.saldo > 0 && (
        <section className="panel mt-4 p-5">
          <h2 className="mb-3 text-xl font-bold">Anotar un pago</h2>
          <RegistrarPago key={f.pagado} ficha={f} completo />
        </section>
      )}
      {f.saldo > 0 && <Gerencia ficha={f} />}

      {falla && <Aviso>{falla}</Aviso>}
      {!historia && !falla && <Cargando />}
      {historia && (
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
          <Cuotas ficha={f} cuotas={historia.cuotas} />
          <Movimientos ficha={f} historia={historia} />
        </div>
      )}
    </>
  )
}

/** Lo que solo gerencia puede hacer con un crédito activo. */
function Gerencia({ ficha: f }: { ficha: Ficha }) {
  const { rol } = useUsuario()
  const { ocupado, error, hacer } = useAccion()
  const [descuento, setDescuento] = useState(0)
  if (rol !== 'gerencia') return null
  return (
    <details className="panel mt-4 p-5">
      <summary className="min-h-8 cursor-pointer font-bold">Descuento y recuperación</summary>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="w-44"><CampoPesos etiqueta="Valor del descuento" valor={descuento} alCambiar={setDescuento} /></div>
        {descuento > 0 && descuento <= f.saldo && (
          <ConMotivo boton="Dar descuento" confirmar={`Descontar ${pesos(descuento)}`} ocupado={ocupado} alConfirmar={(m) => hacer(() => darDescuento(f.id, descuento, m)).then((ok) => ok && setDescuento(0))} />
        )}
      </div>
      <button className="boton-borde mt-4" disabled={ocupado} onClick={() => hacer(() => marcarRecuperacion(f.id, !f.enRecuperacion))}>
        {f.enRecuperacion ? 'Sacar de recuperación' : 'Pasar a recuperación'}
      </button>
      {error && <Aviso>{error}</Aviso>}
    </details>
  )
}

function Cuotas({ ficha: f, cuotas }: { ficha: Ficha; cuotas: Cuota[] }) {
  if (cuotas.length === 0)
    return (
      <section>
        <h2 className="mb-3 text-xl font-bold">Solo interés</h2>
        <p className="panel p-5">{cuandoPaga(f)} paga {pesos(f.valorCuota)} de interés. Lo prestado no baja hasta que abone; cuando abona, el interés siguiente también baja.</p>
      </section>
    )
  let cubierto = f.pagado
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Tarjeta de cuotas</h2>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
        {cuotas.map((q) => {
          cubierto -= q.valor
          const pagada = cubierto >= 0
          const tarde = !pagada && q.vence < hoy()
          return (
            <li key={q.numero} className={`rounded-md border p-2 text-sm ${pagada ? 'border-transparent bg-bien-fondo text-bien' : tarde ? 'border-transparent bg-mal-fondo text-mal' : 'border-linea bg-white'}`}>
              <span className="flex justify-between"><strong>{q.numero}</strong>{pagada ? 'Pagada' : tarde ? 'Debe' : ''}</span>
              <span className="block">{pesos(q.valor)}</span>
              <span className="block opacity-85">{fechaCorta(q.vence).replace(/ de \d{4}$/, '')}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Movimientos({ ficha: f, historia: { pagos, visitas } }: { ficha: Ficha; historia: Historia }) {
  const { rol } = useUsuario()
  const { ocupado, error, hacer } = useAccion()
  const todo = [
    ...pagos.map((p) => ({ en: p.registrado_en, fecha: p.fecha, id: p.id, pago: p, visita: null })),
    ...visitas.map((v) => ({ en: v.registrada_en, fecha: v.fecha, id: v.id, pago: null, visita: v })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.en.localeCompare(a.en))

  // El recibo muestra el saldo de ahora, así que solo sale en el último pago.
  const ultimo = pagos.find((p) => !p.pago_anulaciones)

  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Pagos y visitas</h2>
      {error && <Aviso>{error}</Aviso>}
      {todo.length === 0 ? (
        <Vacio>Todavía no hay pagos ni visitas.</Vacio>
      ) : (
        <ul className="panel max-h-[34rem] divide-y divide-linea overflow-y-auto">
          {todo.map(({ id, fecha, pago: p, visita }) => {
            const anulado = p?.pago_anulaciones
            return (
              <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
                <span>
                  {fechaCorta(fecha)}
                  {p && (
                    <span className="block text-suave">
                      {!anulado && `${pesos(p.interes)} de interés y ${pesos(p.capital)} de capital. `}{MEDIOS[p.medio]}{p.nota && `: ${p.nota}`}
                      {anulado ? `. Anulado: ${anulado.motivo}` : ['efectivo', 'transferencia'].includes(p.medio) && !p.pago_validaciones && ', falta el visto bueno'}
                    </span>
                  )}
                </span>
                {visita && <span className="font-bold text-mal">{RESULTADOS[visita.resultado]}</span>}
                {p && <span className={anulado ? 'text-suave line-through' : 'font-bold'}>{pesos(p.valor)}</span>}
                {p && p === ultimo && p.medio in MEDIOS_PAGO && <BotonRecibo ficha={f} pago={{ ...p, antes: f.saldo + p.valor, despues: f.saldo }} />}
                {p && !anulado && rol === 'gerencia' && p.medio !== 'renovacion' && (
                  <ConMotivo boton="Anular" confirmar="Anular pago" ocupado={ocupado} alConfirmar={(m) => hacer(() => anularPago(p.id, m))} />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
