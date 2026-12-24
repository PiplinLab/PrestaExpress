import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAlmacen } from '../datos/almacen'
import { darAcceso } from '../datos/operaciones'
import { pedir, supabase, textoDe } from '../datos/supabase'
import type { Rol } from '../datos/tipos'
import { hoy, type Fecha } from '../dominio/fechas'
import { esOficina, ROLES } from '../dominio/roles'
import { MODALIDADES, type Modalidad } from '../dominio/usura'
import { Aviso, Campo, Titulo } from '../ui/piezas'
import { porcentaje } from '../ui/porcentaje'
import { useAccion } from '../ui/useAccion'

export function Ajustes() {
  return (
    <>
      <Titulo>Ajustes</Titulo>
      <div className="space-y-6">
        <Topes />
        <Zonas />
        <Accesos />
      </div>
    </>
  )
}

/** Consulta propia de esta pantalla, que se repite después de cada cambio. */
function useConsulta<T>(consulta: () => Promise<T>) {
  const [datos, setDatos] = useState<T | null>(null)
  const [falla, setFalla] = useState('')
  const traer = useCallback(() => consulta().then(setDatos, (e) => setFalla(textoDe(e))), [consulta])
  useEffect(() => void traer(), [traer])
  return { datos, falla, traer }
}

const MESES = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const nombreMes = (mes: string) => MESES.format(Date.parse(`${mes}-01T00:00:00Z`))
const ultimoDia = (mes: string): Fecha => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a!, m!, 0)).toISOString().slice(0, 10)
}
const siguiente = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a!, m!, 1)).toISOString().slice(0, 7)
}

type Tope = { modalidad: Modalidad; desde: Fecha; hasta: Fecha; tope: number; fuente: string }
const traerTopes = () => pedir(supabase.from('topes_tasa').select('*').gte('hasta', `${hoy().slice(0, 7)}-01`).order('desde').returns<Tope[]>())

function Topes() {
  const { datos: topes, falla, traer } = useConsulta(traerTopes)
  const { ocupado, error, hacer } = useAccion()
  const actual = hoy().slice(0, 7)
  const falta = [actual, siguiente(actual)].find((mes) => topes && !topes.some((t) => t.desde <= `${mes}-01` && t.hasta >= ultimoDia(mes)))

  const guardar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const filas = Object.keys(MODALIDADES).map((modalidad) => ({
      modalidad, desde: `${falta}-01`, hasta: ultimoDia(falta!), fuente: String(f.get('fuente')).trim(),
      tope: Number((Number(f.get(modalidad)) / 100).toFixed(4)),
    }))
    void hacer(() => pedir(supabase.from('topes_tasa').insert(filas))).then((ok) => void (ok && traer()))
  }

  return (
    <section className="panel p-5">
      <h2 className="text-lg font-bold">Topes de usura</h2>
      <p className="mt-1 text-suave">La Superintendencia Financiera los cambia cada mes. Sin el tope del mes no se puede aprobar ni entregar créditos.</p>
      {falla && <Aviso>{falla}</Aviso>}
      {topes && topes.length > 0 && (
        <ul className="mt-4 divide-y divide-linea border-y border-linea">
          {topes.map((t) => (
            <li key={t.modalidad + t.desde} className="flex flex-wrap justify-between gap-x-4 py-2">
              <span>{MODALIDADES[t.modalidad]} <span className="text-suave">{nombreMes(t.desde.slice(0, 7))}</span></span>
              <strong>{porcentaje(t.tope)}</strong>
            </li>
          ))}
        </ul>
      )}
      {falta && (
        <form key={falta} onSubmit={guardar} className="mt-5">
          <h3 className="mb-3 font-bold">Registrar {nombreMes(falta)}</h3>
          <div className="grid gap-3 md:grid-cols-4">
            {Object.entries(MODALIDADES).map(([k, nombre]) => (
              <Campo key={k} etiqueta={`${nombre} (%)`}>
                <input name={k} type="number" min="1" max="300" step="0.01" required className="campo" />
              </Campo>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-60 flex-1"><Campo etiqueta="Número de la resolución"><input name="fuente" required className="campo" placeholder="Resolución ... de ..." /></Campo></div>
            <button className="boton-principal" disabled={ocupado}>Guardar topes</button>
          </div>
        </form>
      )}
      {error && <Aviso>{error}</Aviso>}
    </section>
  )
}

function Zonas() {
  const { zonas } = useAlmacen()
  const { ocupado, error, hacer } = useAccion()
  const [nombre, setNombre] = useState('')
  const crear = (e: FormEvent) => {
    e.preventDefault()
    void hacer(() => pedir(supabase.from('zonas').insert({ nombre: nombre.trim() }))).then((ok) => ok && setNombre(''))
  }
  return (
    <section className="panel p-5">
      <h2 className="text-lg font-bold">Zonas</h2>
      <ul className="mt-3 divide-y divide-linea border-y border-linea">
        {zonas.map((z) => (
          <li key={z.id} className="flex min-h-14 items-center justify-between gap-3 py-1">
            <span className={z.activa ? '' : 'text-suave'}>{z.nombre}{!z.activa && ', apagada'}</span>
            <button className="boton-borde" disabled={ocupado} onClick={() => hacer(() => pedir(supabase.from('zonas').update({ activa: !z.activa }).eq('id', z.id)))}>
              {z.activa ? 'Apagar' : 'Encender'}
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={crear} className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-52 flex-1 md:max-w-sm"><Campo etiqueta="Zona nueva"><input className="campo" required value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo></div>
        <button className="boton-principal" disabled={ocupado || !nombre.trim()}>Agregar zona</button>
      </form>
      {error && <Aviso>{error}</Aviso>}
    </section>
  )
}

type Acceso = { id: string; correo: string; nombre: string; rol: Rol; activo: boolean; zonas: string[] }
const traerAccesos = () => pedir(supabase.rpc('accesos').returns<Acceso[]>() as PromiseLike<{ data: Acceso[] | null; error: null }>)
const NUEVO: Omit<Acceso, 'id'> = { correo: '', nombre: '', rol: 'cobrador', activo: true, zonas: [] }

function Accesos() {
  const { zonas } = useAlmacen()
  const { datos, falla, traer } = useConsulta(traerAccesos)
  const { ocupado, error, hacer } = useAccion()
  const [a, setA] = useState(NUEVO)
  const existe = datos?.some((x) => x.correo === a.correo)
  const todas = esOficina(a.rol)
  const nombres = (ids: string[]) => zonas.filter((z) => ids.includes(z.id)).map((z) => z.nombre).join(', ') || 'sin zonas'

  const guardar = (e: FormEvent) => {
    e.preventDefault()
    void hacer(() => darAcceso({ ...a, zonas: todas ? [] : a.zonas })).then((ok) => {
      if (!ok) return
      setA(NUEVO)
      void traer()
    })
  }

  return (
    <section className="panel p-5">
      <h2 className="text-lg font-bold">Personas con acceso</h2>
      {falla && <Aviso>{falla}</Aviso>}
      <ul className="mt-3 divide-y divide-linea border-y border-linea">
        {datos?.map((x) => (
          <li key={x.id} className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-2">
            <span className={x.activo ? '' : 'text-suave'}>
              <span className="block font-semibold">{x.nombre}{!x.activo && ', sin acceso'}</span>
              <span className="text-sm text-suave">{x.correo}, {ROLES[x.rol].toLowerCase()}, {esOficina(x.rol) ? 'todas las zonas' : nombres(x.zonas)}</span>
            </span>
            <button className="boton-borde" onClick={() => setA(x)}>Cambiar</button>
          </li>
        ))}
      </ul>
      <form onSubmit={guardar} className="mt-5">
        <h3 className="mb-1 font-bold">{existe ? `Cambiar a ${a.nombre}` : 'Dar acceso'}</h3>
        {!existe && <p className="mb-3 text-sm text-suave">La cuenta con correo y clave se crea primero en Supabase.</p>}
        <div className="grid gap-3 md:grid-cols-3">
          <Campo etiqueta="Correo"><input type="email" className="campo" required value={a.correo} onChange={(e) => setA({ ...a, correo: e.target.value })} /></Campo>
          <Campo etiqueta="Nombre"><input className="campo" required value={a.nombre} onChange={(e) => setA({ ...a, nombre: e.target.value })} /></Campo>
          <Campo etiqueta="Rol">
            <select className="campo" value={a.rol} onChange={(e) => setA({ ...a, rol: e.target.value as Rol })}>
              {Object.entries(ROLES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </Campo>
        </div>
        {!todas && (
          <fieldset className="mt-3">
            <legend className="font-medium">Zonas</legend>
            <div className="flex flex-wrap gap-x-5">
              {zonas.map((z) => (
                <label key={z.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="size-5 accent-marca" checked={a.zonas.includes(z.id)}
                    onChange={(e) => setA({ ...a, zonas: e.target.checked ? [...a.zonas, z.id] : a.zonas.filter((x) => x !== z.id) })} />
                  {z.nombre}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label className="mt-1 flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 accent-marca" checked={a.activo} onChange={(e) => setA({ ...a, activo: e.target.checked })} />
          Puede entrar
        </label>
        <div className="mt-3 flex gap-2">
          <button className="boton-principal" disabled={ocupado}>Guardar acceso</button>
          {existe && <button type="button" className="boton-borde" onClick={() => setA(NUEVO)}>Cancelar</button>}
        </div>
        {error && <Aviso>{error}</Aviso>}
      </form>
    </section>
  )
}
