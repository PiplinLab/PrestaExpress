import { FilePlus2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { aprobarSolicitud, enlacesDeFirmas, entregarCredito, rechazarSolicitud } from '../datos/operaciones'
import { useUsuario } from '../datos/sesion'
import { textoDe } from '../datos/supabase'
import type { DatosPersona, Solicitud } from '../datos/tipos'
import { calcular, FRECUENCIAS } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta } from '../dominio/fechas'
import { CORTO, LARGO, type CampoFormato } from '../dominio/formato'
import { esOficina } from '../dominio/roles'
import { MODALIDADES } from '../dominio/usura'
import { Aviso, ConMotivo, Dato, Titulo, Vacio } from '../ui/piezas'
import { porcentaje } from '../ui/porcentaje'
import { useAccion } from '../ui/useAccion'

const GRUPOS = [
  { titulo: 'Por aprobar', estados: ['pendiente'] },
  { titulo: 'Aprobadas, por entregar', estados: ['aprobada'] },
  { titulo: 'Últimas resueltas', estados: ['rechazada', 'entregada'] },
]

export const TIPOS = { cuotas: 'Cuotas de capital e interés', solo_interes: 'Solo interés', acuerdo: 'Acuerdo de pago' }

export function Solicitudes() {
  const { solicitudes } = useAlmacen()
  return (
    <>
      <Titulo accion={<Link to="/solicitud" className="boton-principal"><FilePlus2 size={18} aria-hidden /> Nueva solicitud</Link>}>Solicitudes</Titulo>
      {solicitudes.length === 0 && <Vacio>Todavía no hay solicitudes.</Vacio>}
      {GRUPOS.map(({ titulo, estados }) => {
        const suyas = solicitudes.filter((s) => estados.includes(s.estado))
        return suyas.length > 0 && (
          <section key={titulo} className="mb-8">
            <h2 className="mb-3 text-lg font-bold">{titulo}</h2>
            <ul className="space-y-3">{suyas.map((s) => <Tarjeta key={s.id} solicitud={s} />)}</ul>
          </section>
        )
      })}
    </>
  )
}

function Tarjeta({ solicitud: s }: { solicitud: Solicitud }) {
  const { fichas, zonas, topes } = useAlmacen()
  const { rol } = useUsuario()
  const { ocupado, error, hacer } = useAccion()
  const [confirmar, setConfirmar] = useState(false)
  const calculo = calcular(s)
  const tope = topes[s.modalidad]
  const pasada = tope !== undefined && calculo.tasaEA > tope
  const anterior = s.renuevaId ? fichas.find((f) => f.id === s.renuevaId) : undefined
  const abierta = s.estado === 'pendiente' || s.estado === 'aprobada'
  const recibe = s.capital - (anterior?.saldo ?? 0)
  const aprobar = (motivo: string) => hacer(() => aprobarSolicitud(s.id, motivo))

  return (
    <li className="panel p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{s.nombre}</h3>
          <p className="text-suave">C.C. {s.cedula}, {zonas.find((z) => z.id === s.zonaId)?.nombre}, {fechaCorta(s.fecha)}</p>
        </div>
        <p className="text-right">
          <span className="block text-2xl font-bold">{pesos(s.capital)}</span>
          <span className="text-suave">{s.tipo === 'acuerdo' ? 'Acuerdo de pago' : s.renuevaId ? 'Renovación' : 'Crédito nuevo'}</span>
        </p>
      </div>
      {s.estado === 'rechazada' && <p className="mt-2 font-medium text-mal">Rechazada: {s.motivoRechazo}</p>}
      {s.estado === 'entregada' && <p className="mt-2 font-medium text-bien">Entregada</p>}

      {abierta && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Dato nombre={s.tipo === 'solo_interes' ? 'Interés de cada pago' : 'Cuota'}>{pesos(calculo.cuota)} {FRECUENCIAS[s.frecuencia].nombre.toLowerCase()}</Dato>
            <Dato nombre="Tipo y plazo">{TIPOS[s.tipo]}{s.plazoDias && `, ${s.plazoDias} días`}</Dato>
            <Dato nombre="Tasa efectiva anual">{porcentaje(calculo.tasaEA)}{tope !== undefined && `, tope ${porcentaje(tope)}`}<span className="block text-sm font-normal text-suave">{MODALIDADES[s.modalidad]}</span></Dato>
            <Dato nombre="Codeudor">{s.codeudor ?? 'Sin codeudor'}</Dato>
            {anterior && <Dato nombre="Saldo anterior">{pesos(anterior.saldo)}</Dato>}
            {anterior && s.tipo !== 'acuerdo' && <Dato nombre="Valor que se entrega">{pesos(Math.max(0, recibe))}</Dato>}
          </dl>
          {s.otrasDeudas.map((d) => (
            <Aviso key={`${d.codigo}-${d.delCliente}`}>
              {d.delCliente ? 'El cliente' : 'El codeudor'} ya debe {pesos(d.saldo)} en el crédito {d.codigo}{d.otraZona && ', de otra ruta'}.
            </Aviso>
          ))}
          {tope === undefined && <Aviso>Falta registrar el tope de usura de este mes. Sin él no se puede aprobar ni entregar.</Aviso>}
          {pasada && <Aviso>La tasa supera el tope de usura. No se puede aprobar.</Aviso>}
          <Papel solicitud={s} verFirmas={esOficina(rol)} />
          {error && <Aviso>{error}</Aviso>}

          <div className="mt-4 flex flex-wrap gap-2">
            {s.estado === 'pendiente' && rol === 'gerencia' && !pasada && tope !== undefined && (s.codeudor
              ? <button className="boton-principal" disabled={ocupado} onClick={() => aprobar('')}>Aprobar</button>
              : <ConMotivo boton="Aprobar sin codeudor" confirmar="Aprobar" ocupado={ocupado} alConfirmar={aprobar} />)}
            {s.estado === 'aprobada' && esOficina(rol) && (confirmar ? (
              <>
                <button className="boton-principal" disabled={ocupado} onClick={() => hacer(() => entregarCredito(s.id))}>
                  {s.tipo === 'acuerdo' ? 'Sí, iniciar el acuerdo' : `Sí, entregué ${pesos(recibe)}`}
                </button>
                <button className="boton-borde" onClick={() => setConfirmar(false)}>Todavía no</button>
              </>
            ) : (
              <button className="boton-principal" onClick={() => setConfirmar(true)}>{s.tipo === 'acuerdo' ? 'Iniciar acuerdo' : 'Entregar dinero'}</button>
            ))}
            {rol === 'gerencia' && !confirmar && <ConMotivo boton="Rechazar" confirmar="Rechazar solicitud" ocupado={ocupado} alConfirmar={(m) => hacer(() => rechazarSolicitud(s.id, m))} />}
          </div>
        </>
      )}
    </li>
  )
}

/** Lo que la persona llenó y firmó, tal como quedó guardado. */
function Papel({ solicitud: s, verFirmas }: { solicitud: Solicitud; verFirmas: boolean }) {
  const [firmas, setFirmas] = useState<string[] | null>(null)
  const [falla, setFalla] = useState('')
  const formato = s.renuevaId ? CORTO : LARGO

  const traer = () => {
    if (!verFirmas || firmas) return
    enlacesDeFirmas([s.firma, s.firmaCodeudor].filter((r) => r !== null)).then((urls) => setFirmas(urls.filter((u) => u !== null)), (e) => setFalla(textoDe(e)))
  }
  return (
    <details className="mt-4 border-t border-linea pt-3" onToggle={(e) => e.currentTarget.open && traer()}>
      <summary className="min-h-9 cursor-pointer font-semibold">Ver la solicitud completa</summary>
      <Llenado titulo="Solicitante" campos={formato.deudor} datos={s.datos.cliente} />
      <Llenado titulo="Codeudor" campos={formato.codeudor} datos={s.datos.codeudor} />
      {falla && <Aviso>{falla}</Aviso>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {firmas?.map((url, i) => (
          <figure key={url}>
            <figcaption className="text-sm text-suave">{i === 0 ? 'Firma del solicitante' : 'Firma del codeudor'}</figcaption>
            <img src={url} alt="" className="h-32 w-full border-b border-tinta object-contain" />
          </figure>
        ))}
      </div>
    </details>
  )
}

function Llenado({ titulo, campos, datos }: { titulo: string; campos: CampoFormato[]; datos?: DatosPersona }) {
  if (!datos) return null
  let grupo = ''
  return (
    <>
      <h4 className="mt-3 mb-2 font-bold">{titulo}</h4>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {campos.map((c) => {
          // "Dir." y "Tel." van después del nombre de la referencia a la que pertenecen.
          if (c.clave.endsWith('_nombre')) grupo = c.etiqueta
          const nombre = /_(direccion|telefono)$/.test(c.clave) && c.etiqueta.endsWith('.') ? `${grupo}, ${c.etiqueta.toLowerCase()}` : c.etiqueta
          return datos[c.clave] && <Dato key={c.clave} nombre={nombre}>{datos[c.clave]}</Dato>
        })}
      </dl>
    </>
  )
}
