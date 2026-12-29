import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAlmacen } from '../datos/almacen'
import { traerResumen, type ResumenDia } from '../datos/operaciones'
import { textoDe } from '../datos/supabase'
import { pesos } from '../dominio/dinero'
import { fechaConDia, hoy } from '../dominio/fechas'
import { PERIODOS, tramoDe, vecino, type Periodo } from '../dominio/periodos'
import { Aviso, Cargando, Opciones, Titulo, Vacio } from '../ui/piezas'

type Sumas = Omit<ResumenDia, 'zona_id' | 'fecha'>
const NADA: Sumas = {
  cobrado: 0, capital: 0, interes: 0, pagos: 0, renovado_capital: 0, renovado_interes: 0, prestamos: 0, prestado: 0, entregado: 0, esperado: 0, esperado_interes: 0,
}
export const sumar = (filas: ResumenDia[]): Sumas =>
  filas.reduce((s, f) => Object.fromEntries(Object.keys(NADA).map((k) => [k, s[k as keyof Sumas] + f[k as keyof Sumas]])) as Sumas, NADA)

/** Archivo que Excel abre directo: separado por punto y coma, con las tildes bien. */
function descargar(nombre: string, filas: (string | number)[][]) {
  const texto = filas.map((f) => f.map((x) => (typeof x === 'number' ? x : `"${x.replace(/"/g, '""')}"`)).join(';')).join('\r\n')
  const enlace = document.createElement('a')
  enlace.href = URL.createObjectURL(new Blob(['\uFEFF', texto], { type: 'text/csv;charset=utf-8' }))
  enlace.download = `${nombre}.csv`
  enlace.click()
  URL.revokeObjectURL(enlace.href)
}

/** Lo que hoy sale del Balance Compañía: por ruta, cuánto se cobró y qué parte es interés y qué parte capital. */
export function Cuentas() {
  const { zonas, fichas } = useAlmacen()
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [tramo, setTramo] = useState(() => tramoDe('mes', hoy()))
  const [filas, setFilas] = useState<ResumenDia[] | null>(null)
  const [falla, setFalla] = useState('')
  const [ruta, setRuta] = useState('')

  // Las fichas cambian después de cada pago.
  useEffect(() => {
    let vigente = true
    setFalla('')
    traerResumen(tramo.desde, tramo.hasta).then((f) => vigente && setFilas(f), (e) => vigente && setFalla(textoDe(e)))
    return () => {
      vigente = false
    }
  }, [tramo, fichas])

  const cambiarTramo = (t: typeof tramo) => {
    setFilas(null)
    setTramo(t)
  }
  const activas = zonas.filter((z) => z.activa || filas?.some((f) => f.zona_id === z.id))
  const porRuta = activas.map((z) => ({ id: z.id, nombre: z.nombre, ...sumar(filas?.filter((f) => f.zona_id === z.id) ?? []) }))
  const todo = sumar(filas ?? [])
  const elegida = activas.find((z) => z.id === ruta)
  const deLaRuta = (filas ?? []).filter((f) => !elegida || f.zona_id === elegida.id)
  const porDia = [...new Set(deLaRuta.map((f) => f.fecha))].sort().map((fecha) => ({ fecha, ...sumar(deLaRuta.filter((f) => f.fecha === fecha)) }))

  const bajar = () =>
    descargar(`Cuentas ${tramo.nombre}`, [
      ['Ruta', 'Se cobró', 'De interés', 'De capital', 'Toca cobrar', 'Interés que toca', 'Préstamos nuevos', 'Prestado', 'Entregado'],
      ...[...porRuta, { nombre: 'Total', ...todo }].map((r) => [r.nombre, r.cobrado, r.interes, r.capital, r.esperado, r.esperado_interes, r.prestamos, r.prestado, r.entregado]),
    ])

  return (
    <>
      <Titulo detalle="Cuánto se cobró en cada ruta, cuánto es interés y cuánto es capital.">Cuentas</Titulo>
      <div className="no-imprimir mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Opciones nombre="Periodo" opciones={Object.entries(PERIODOS) as [Periodo, string][]} valor={periodo}
          alElegir={(p) => { setPeriodo(p); cambiarTramo(tramoDe(p, tramo.desde <= hoy() && hoy() <= tramo.hasta ? hoy() : tramo.desde)) }} />
        <div className="flex items-center gap-1">
          <button className="boton-borde px-2" aria-label="Anterior" onClick={() => cambiarTramo(vecino(periodo, tramo, -1))}><ChevronLeft aria-hidden /></button>
          <p aria-live="polite" className="min-w-52 px-2 text-center text-xl font-extrabold first-letter:uppercase">{tramo.nombre}</p>
          <button className="boton-borde px-2" aria-label="Siguiente" onClick={() => cambiarTramo(vecino(periodo, tramo, 1))}><ChevronRight aria-hidden /></button>
        </div>
      </div>

      {falla && <Aviso>{falla}</Aviso>}
      {!filas && !falla && <Cargando />}
      {filas && (
        <>
          <section className="panel mb-6 grid gap-px overflow-hidden bg-linea md:grid-cols-3" aria-label="Totales">
            <Cifra nombre="Se cobró" valor={todo.cobrado} detalle={`Toca cobrar ${pesos(todo.esperado)}`} />
            <Cifra nombre="De eso, interés" valor={todo.interes} detalle={`Toca de interés ${pesos(todo.esperado_interes)}`} fuerte />
            <Cifra nombre="De eso, capital" valor={todo.capital} detalle={todo.renovado_capital + todo.renovado_interes > 0 ? `Aparte, ${pesos(todo.renovado_capital + todo.renovado_interes)} cancelados renovando` : 'Plata que había prestado y volvió'} />
          </section>

          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Por ruta</h2>
            <button className="boton-borde no-imprimir" onClick={bajar}><Download size={20} aria-hidden /> Bajar para Excel</button>
          </div>
          <Tabla titulos={['Ruta', 'Se cobró', 'Interés', 'Capital', 'Toca cobrar', 'Interés que toca', 'Prestado']}
            filas={porRuta.map((r) => ({
              clave: r.id, celdas: [r.nombre, r.cobrado, r.interes, r.capital, r.esperado, r.esperado_interes, r.prestado],
            }))}
            total={['Total', todo.cobrado, todo.interes, todo.capital, todo.esperado, todo.esperado_interes, todo.prestado]} />

          {periodo !== 'dia' && (
            <>
              <div className="mt-8 mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">Día por día</h2>
                <select className="campo no-imprimir w-auto" aria-label="Ruta" value={ruta} onChange={(e) => setRuta(e.target.value)}>
                  <option value="">Todas las rutas</option>
                  {activas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                </select>
              </div>
              {porDia.length === 0 ? <Vacio>No hay movimientos en estas fechas.</Vacio> : (
                <Tabla titulos={['Día', 'Se cobró', 'Interés', 'Capital', 'Toca cobrar', 'Interés que toca', 'Prestado']}
                  filas={porDia.map((d) => ({ clave: d.fecha, celdas: [fechaConDia(d.fecha), d.cobrado, d.interes, d.capital, d.esperado, d.esperado_interes, d.prestado] }))} />
              )}
            </>
          )}
          <EnLaCalle />
        </>
      )}
    </>
  )
}

const Cifra = ({ nombre, valor, detalle, fuerte }: { nombre: string; valor: number; detalle: string; fuerte?: boolean }) => (
  <div className={`p-5 ${fuerte ? 'bg-tinta text-white' : 'bg-white'}`}>
    <p className="text-lg font-bold">{nombre}</p>
    <p className="text-4xl font-extrabold">{pesos(valor)}</p>
    <p className={`mt-1 ${fuerte ? 'text-white' : 'text-suave'}`}>{detalle}</p>
  </div>
)

type Celda = string | number
/** Tabla con la primera columna fija al deslizar en el celular. Los números van a la derecha. */
function Tabla({ titulos, filas, total }: { titulos: string[]; filas: { clave: string; celdas: Celda[] }[]; total?: Celda[] }) {
  const fila = (celdas: Celda[], fondo: string) => celdas.map((c, i) => i === 0
    ? <th key={i} scope="row" className={`sticky left-0 px-3 py-2.5 text-left font-bold ${fondo}`}>{c}</th>
    : <td key={i} className={`px-3 py-2.5 text-right ${i === 1 || i === 2 ? 'font-bold' : ''}`}>{typeof c === 'number' ? pesos(c) : c}</td>)
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full whitespace-nowrap">
        <thead className="titulos"><tr>{titulos.map((t, i) => <th key={t} scope="col" className={`px-3 py-2 ${i === 0 ? 'sticky left-0 bg-tinta text-left' : 'text-right'}`}>{t}</th>)}</tr></thead>
        <tbody className="divide-y divide-linea">{filas.map((f) => <tr key={f.clave}>{fila(f.celdas, 'bg-white')}</tr>)}</tbody>
        {total && <tfoot className="border-t-2 border-tinta bg-accion-fondo text-lg"><tr>{fila(total, 'bg-accion-fondo')}</tr></tfoot>}
      </table>
    </div>
  )
}

/** Cómo está cada ruta hoy: capital, cartera y la diferencia, que es el interés por cobrar. */
function EnLaCalle() {
  const { zonas, fichas } = useAlmacen()
  const cuenta = (fs: typeof fichas): Celda[] => {
    const deben = fs.filter((f) => f.saldo > 0 && !f.enRecuperacion)
    const capital = deben.reduce((s, f) => s + f.saldoCapital, 0)
    const cartera = deben.reduce((s, f) => s + f.saldo, 0)
    return [String(deben.length), capital, cartera - capital, cartera, deben.reduce((s, f) => s + f.atrasado, 0)]
  }
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-xl font-bold">Plata en la calle hoy</h2>
      <Tabla titulos={['Ruta', 'Préstamos', 'Capital', 'Interés por cobrar', 'Cartera', 'Atrasado']}
        filas={zonas.filter((z) => z.activa).map((z) => ({ clave: z.id, celdas: [z.nombre, ...cuenta(fichas.filter((f) => f.zonaId === z.id))] }))}
        total={['Total', ...cuenta(fichas)]} />
    </section>
  )
}
