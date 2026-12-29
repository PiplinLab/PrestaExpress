import { Check } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAlmacen } from '../datos/almacen'
import { cerrarCuadre, validarPagos } from '../datos/operaciones'
import { pedir, supabase, textoDe } from '../datos/supabase'
import { pesos, type Pesos } from '../dominio/dinero'
import { fechaCorta, type Fecha } from '../dominio/fechas'
import { Aviso, CampoPesos, Cargando, Dato, Titulo, Vacio } from '../ui/piezas'
import { useAccion } from '../ui/useAccion'

type Dia = { zona_id: string; fecha: Fecha; efectivo: Pesos; transferencia: Pesos; entregado: Pesos; sin_validar: number }
type Cerrado = { zona_id: string; fecha: Fecha; recaudo_efectivo: Pesos; recaudo_transferencia: Pesos; descuadre: Pesos }
type Pago = {
  id: string; valor: Pesos; medio: string; fecha: Fecha
  creditos: { codigo: number; persona: { nombre: string } }
  pago_validaciones: object | null
}

const clave = (d: { zona_id: string; fecha: Fecha }) => `${d.zona_id}/${d.fecha}`

export function Cuadre() {
  const { zonas, fichas } = useAlmacen()
  const [dias, setDias] = useState<Dia[] | null>(null)
  const [cerrados, setCerrados] = useState<Cerrado[]>([])
  const [falla, setFalla] = useState('')
  const [elegido, setElegido] = useState('')
  const nombreZona = (id: string) => zonas.find((z) => z.id === id)?.nombre

  // Las fichas cambian después de cada pago o validación.
  useEffect(() => {
    let vigente = true
    Promise.all([
      pedir(supabase.from('dias_abiertos').select('*').order('fecha').returns<Dia[]>()),
      pedir(supabase.from('cuadres').select('zona_id, fecha, recaudo_efectivo, recaudo_transferencia, descuadre').order('cerrado_en', { ascending: false }).limit(15).returns<Cerrado[]>()),
    ]).then(([d, c]) => {
      if (!vigente) return
      setDias(d)
      setCerrados(c)
    }, (e) => vigente && setFalla(textoDe(e)))
    return () => {
      vigente = false
    }
  }, [fichas])

  if (falla) return <Aviso>{falla}</Aviso>
  if (!dias) return <Cargando />
  const dia = dias.find((d) => clave(d) === elegido) ?? dias[0]

  return (
    <>
      <Titulo detalle="Confirma que el dinero llegó y cierra el día de cada ruta.">Cuadre</Titulo>
      {!dia ? <Vacio>No hay días por cerrar.</Vacio> : (
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_2fr]">
          <ul className="panel divide-y divide-linea overflow-hidden">
            {dias.map((d) => (
              <li key={clave(d)}>
                <button aria-pressed={d === dia} onClick={() => setElegido(clave(d))} className={`block w-full p-4 text-left ${d === dia ? 'bg-marca text-white' : 'hover:bg-fondo'}`}>
                  <span className="block font-bold">{nombreZona(d.zona_id)}, {fechaCorta(d.fecha)}</span>
                  <span className="text-sm opacity-85">{d.sin_validar > 0 ? `Faltan ${d.sin_validar} por dar visto bueno` : 'Listo para cerrar'}</span>
                </button>
              </li>
            ))}
          </ul>
          <DiaAbierto key={clave(dia)} dia={dia} zona={nombreZona(dia.zona_id) ?? ''} />
        </div>
      )}
      {cerrados.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-xl font-bold">Últimos cuadres cerrados</h2>
          <ul className="panel divide-y divide-linea">
            {cerrados.map((c) => (
              <li key={clave(c)} className="flex flex-wrap justify-between gap-3 p-4">
                <span>
                  <span className="block font-bold">{nombreZona(c.zona_id)}, {fechaCorta(c.fecha)}</span>
                  <span className="text-suave">{pesos(c.recaudo_efectivo)} en efectivo, {pesos(c.recaudo_transferencia)} por transferencia</span>
                </span>
                <Descuadre valor={c.descuadre} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

const Descuadre = ({ valor }: { valor: Pesos }) => (
  <span className={`font-bold ${valor === 0 ? 'text-bien' : 'text-mal'}`}>
    {valor === 0 ? 'Cuadró' : valor > 0 ? `Sobran ${pesos(valor)}` : `Faltan ${pesos(-valor)}`}
  </span>
)

function DiaAbierto({ dia, zona }: { dia: Dia; zona: string }) {
  const { ocupado, error, hacer } = useAccion()
  const [pagos, setPagos] = useState<Pago[] | null>(null)
  const [falla, setFalla] = useState('')
  const [d, setD] = useState({ efectivo: 0, monedas: 0, vales: 0 })
  const [seguro, setSeguro] = useState(false)
  const descuadre = d.efectivo + d.monedas + d.vales + dia.entregado - dia.efectivo

  const traer = useCallback(async () => {
    try {
      const filas = await pedir(supabase.from('pagos')
        .select('id, valor, medio, fecha, creditos!inner(codigo, zona_id, persona:personas!creditos_persona_id_fkey(nombre)), pago_validaciones(validado_en), pago_anulaciones(motivo)')
        .eq('creditos.zona_id', dia.zona_id).eq('fecha_caja', dia.fecha).in('medio', ['efectivo', 'transferencia'])
        .is('pago_anulaciones', null).order('registrado_en').returns<Pago[]>())
      setPagos(filas)
    } catch (e) {
      setFalla(textoDe(e))
    }
  }, [dia])
  useEffect(() => void traer(), [traer])

  const faltan = pagos?.filter((p) => !p.pago_validaciones) ?? []
  return (
    <section className="panel p-5">
      <h2 className="text-xl font-bold">{zona}, {fechaCorta(dia.fecha)}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-3">
        <Dato nombre="Cobrado en efectivo">{pesos(dia.efectivo)}</Dato>
        <Dato nombre="Por transferencia">{pesos(dia.transferencia)}</Dato>
        <Dato nombre="Entregado en préstamos">{pesos(dia.entregado)}</Dato>
      </dl>

      {falla && <Aviso>{falla}</Aviso>}
      {!pagos && !falla && <Cargando />}
      {pagos && pagos.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold">Pagos recibidos</h3>
            {faltan.length > 1 && <button className="boton-borde" disabled={ocupado} onClick={() => hacer(() => validarPagos(faltan.map((p) => p.id)))}>Dar visto bueno a los {faltan.length}</button>}
          </div>
          <ul className="mt-2 divide-y divide-linea border-y border-linea">
            {pagos.map((p) => (
              <li key={p.id} className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="block font-bold">{p.creditos.persona.nombre}</span>
                  <span className="text-suave">Código {p.creditos.codigo}, {p.medio}{p.fecha !== dia.fecha && `, pagó el ${fechaCorta(p.fecha)}`}</span>
                </span>
                <span className="flex items-center gap-3">
                  <strong>{pesos(p.valor)}</strong>
                  {p.pago_validaciones
                    ? <span className="flex min-w-24 items-center justify-end gap-1 text-bien"><Check size={18} aria-hidden /> Listo</span>
                    : <button className="boton-borde" disabled={ocupado} onClick={() => hacer(() => validarPagos([p.id]))}>Visto bueno</button>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <form className="mt-6" onSubmit={(e) => { e.preventDefault(); if (!seguro) return setSeguro(true); void hacer(() => cerrarCuadre(dia.zona_id, dia.fecha, d)) }}>
        <h3 className="mb-3 font-bold">Lo que entregó el cobrador</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <CampoPesos etiqueta="Billetes" valor={d.efectivo} alCambiar={(efectivo) => setD({ ...d, efectivo })} />
          <CampoPesos etiqueta="Monedas" valor={d.monedas} alCambiar={(monedas) => setD({ ...d, monedas })} />
          <CampoPesos etiqueta="Vales" valor={d.vales} alCambiar={(vales) => setD({ ...d, vales })} />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p>Con los préstamos entregados: <Descuadre valor={descuadre} /></p>
          <span className="flex gap-2">
            <button className="boton-principal" disabled={ocupado || !pagos || faltan.length > 0}>{seguro ? 'Sí, cerrar definitivamente' : 'Cerrar el día'}</button>
            {seguro && <button type="button" className="boton-borde" onClick={() => setSeguro(false)}>Todavía no</button>}
          </span>
        </div>
        <p className="mt-2 text-suave">{faltan.length > 0 ? 'Da visto bueno a todos los pagos para poder cerrar.' : 'Un día cerrado no se vuelve a abrir.'}</p>
        {error && <Aviso>{error}</Aviso>}
      </form>
    </section>
  )
}
