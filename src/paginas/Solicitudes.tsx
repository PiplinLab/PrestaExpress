import { FilePlus2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAlmacen } from '../datos/almacen'
import { aprobarSolicitud, enlacesDeFirmas, entregarCredito, rechazarSolicitud } from '../datos/operaciones'
import { useUsuario } from '../datos/sesion'
import { textoDe } from '../datos/supabase'
import type { Solicitud } from '../datos/tipos'
import { pesos } from '../dominio/dinero'
import { fechaCorta } from '../dominio/fechas'
import { esOficina } from '../dominio/roles'
import { EnPalabras, Papel } from '../ui/Papel'
import { Aviso, ConMotivo, Dato, Titulo, Vacio } from '../ui/piezas'
import { useAccion } from '../ui/useAccion'

const GRUPOS = [
  { titulo: 'Por aprobar', estados: ['pendiente'] },
  { titulo: 'Aprobadas, por entregar', estados: ['aprobada'] },
  { titulo: 'Últimas resueltas', estados: ['rechazada', 'entregada'] },
]

export function Solicitudes() {
  const { solicitudes } = useAlmacen()
  return (
    <>
      <Titulo accion={<Link to="/solicitud" className="boton-principal"><FilePlus2 size={18} aria-hidden /> Préstamo nuevo</Link>}>Solicitudes</Titulo>
      {solicitudes.length === 0 && <Vacio>Todavía no hay solicitudes.</Vacio>}
      {GRUPOS.map(({ titulo, estados }) => {
        const suyas = solicitudes.filter((s) => estados.includes(s.estado))
        return suyas.length > 0 && (
          <section key={titulo} className="mb-8">
            <h2 className="mb-3 text-xl font-bold">{titulo}</h2>
            <ul className="space-y-3">{suyas.map((s) => <Tarjeta key={s.id} solicitud={s} />)}</ul>
          </section>
        )
      })}
    </>
  )
}

function Tarjeta({ solicitud: s }: { solicitud: Solicitud }) {
  const { fichas, zonas } = useAlmacen()
  const { rol } = useUsuario()
  const { ocupado, error, hacer } = useAccion()
  const [confirmar, setConfirmar] = useState(false)
  const ruta = zonas.find((z) => z.id === s.zonaId)?.nombre ?? ''
  const anterior = s.renuevaId ? fichas.find((f) => f.id === s.renuevaId) : undefined
  const abierta = s.estado === 'pendiente' || s.estado === 'aprobada'
  const recibe = s.capital - (anterior?.saldo ?? 0)
  const aprobar = (motivo: string) => hacer(() => aprobarSolicitud(s.id, motivo))

  return (
    <li className="panel p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-extrabold">{s.nombre}</h3>
          <p className="text-suave">C.C. {s.cedula}, {ruta}, {fechaCorta(s.fecha)}</p>
        </div>
        <p className="text-right">
          <span className="block text-3xl font-extrabold">{pesos(s.capital)}</span>
          <span className="text-suave">{s.tipo === 'acuerdo' ? 'Acuerdo de pago' : s.renuevaId ? 'Renovación' : 'Préstamo nuevo'}</span>
        </p>
      </div>
      {s.estado === 'rechazada' && <p className="mt-2 font-bold text-mal">Rechazada: {s.motivoRechazo}</p>}
      {s.estado === 'entregada' && <p className="mt-2 font-bold text-bien">Entregada</p>}

      {abierta && (
        <>
          <div className="mt-3 rounded-md bg-fondo p-4 text-lg"><EnPalabras {...s} /></div>
          <dl className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Dato nombre="Fiador">{s.codeudor ?? 'Sin fiador'}</Dato>
            {anterior && <Dato nombre="Debía del anterior">{pesos(anterior.saldo)}</Dato>}
            {anterior && s.tipo !== 'acuerdo' && <Dato nombre="Se le entregan">{pesos(Math.max(0, recibe))}</Dato>}
          </dl>
          {s.otrasDeudas.map((d) => (
            <Aviso key={`${d.codigo}-${d.delCliente}`}>
              {d.delCliente ? 'El cliente' : 'El fiador'} ya debe {pesos(d.saldo)} del préstamo {d.codigo}{d.otraZona && ', de otra ruta'}.
            </Aviso>
          ))}
          <HojaFirmada solicitud={s} ruta={ruta} verFirmas={esOficina(rol)} />
          {error && <Aviso>{error}</Aviso>}

          <div className="mt-4 flex flex-wrap gap-2">
            {s.estado === 'pendiente' && rol === 'gerencia' && (s.codeudor
              ? <button className="boton-principal" disabled={ocupado} onClick={() => aprobar('')}>Aprobar</button>
              : <ConMotivo boton="Aprobar sin fiador" confirmar="Aprobar" ocupado={ocupado} alConfirmar={aprobar} />)}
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

/** La hoja que la persona llenó y firmó, tal como quedó guardada. */
function HojaFirmada({ solicitud: s, ruta, verFirmas }: { solicitud: Solicitud; ruta: string; verFirmas: boolean }) {
  const [abierta, setAbierta] = useState(false)
  const [firmas, setFirmas] = useState<string[] | null>(null)
  const [falla, setFalla] = useState('')

  const traer = () => {
    setAbierta(true)
    if (!verFirmas || firmas) return
    enlacesDeFirmas([s.firma, s.firmaCodeudor].filter((r) => r !== null)).then((urls) => setFirmas(urls.filter((u) => u !== null)), (e) => setFalla(textoDe(e)))
  }
  return (
    <details className="mt-4 border-t border-linea pt-3" onToggle={(e) => e.currentTarget.open && traer()}>
      <summary className="min-h-10 text-lg font-bold">Ver la hoja completa</summary>
      {falla && <Aviso>{falla}</Aviso>}
      {abierta && <Papel hoja={{ ...s, ruta, firmas: firmas ?? [] }} />}
    </details>
  )
}
