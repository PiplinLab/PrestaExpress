import { CloudUpload, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useAlmacen } from '../datos/almacen'
import type { Cobro } from '../datos/local'
import { useUsuario } from '../datos/sesion'
import { pesos } from '../dominio/dinero'
import { fechaCorta, hoy } from '../dominio/fechas'
import { esOficina } from '../dominio/roles'
import { RESULTADOS } from './RegistrarPago'
import { Aviso } from './piezas'

const queEs = (c: Cobro) => `${c.nombre}, ${c.tipo === 'pago' ? pesos(c.valor) : RESULTADOS[c.resultado].toLowerCase()}, ${fechaCorta(c.fecha)}`

/** Lo que sigue solo en la tablet: cobros esperando señal y cobros que la base no aceptó. */
export function SinEnviar({ avisar }: { avisar: boolean }) {
  const { cobros, sinRed, fechaDatos, recargar, reintentar, descartar } = useAlmacen()
  const [ocupado, setOcupado] = useState(false)
  const enCalle = !esOficina(useUsuario().rol)
  const esperan = cobros.filter((c) => c.estado === 'espera')
  const rechazados = cobros.filter((c) => c.estado === 'rechazado')
  const enviar = async () => {
    setOcupado(true)
    await recargar()
    setOcupado(false)
  }

  return (
    <div className="no-imprimir">
      {avisar && cobros.length > 0 && <Aviso>Todavía hay cobros sin enviar. Conéctate a internet y envíalos antes de salir.</Aviso>}
      {((sinRed && enCalle) || esperan.length > 0) && (
        <section role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-ojo-fondo p-4 text-ojo">
          {sinRed ? <WifiOff aria-hidden /> : <CloudUpload aria-hidden />}
          <div className="min-w-52 flex-1">
            <p className="font-semibold">
              {sinRed ? 'Sin internet. ' : ''}
              {esperan.length > 0 ? `${esperan.length} ${esperan.length === 1 ? 'cobro guardado' : 'cobros guardados'} en la tablet, por enviar` : 'Puedes seguir cobrando.'}
            </p>
            {fechaDatos !== hoy() && <p className="text-sm">Las listas son del {fechaCorta(fechaDatos)}. Revisa el valor antes de cobrar.</p>}
            {esperan.length > 0 && (
              <details className="text-sm">
                <summary className="min-h-8 cursor-pointer">Ver cuáles</summary>
                <ul>{esperan.map((c) => <li key={c.id}>{queEs(c)}</li>)}</ul>
              </details>
            )}
          </div>
          <button className="boton-borde text-tinta" disabled={ocupado} onClick={enviar}>{ocupado ? 'Enviando' : 'Enviar ahora'}</button>
        </section>
      )}
      {rechazados.length > 0 && (
        <section role="alert" className="mb-5 rounded-xl bg-mal-fondo p-4 text-mal">
          <p className="font-semibold">Estos cobros no entraron. Avisa a administración.</p>
          <ul className="mt-2 divide-y divide-mal/20">
            {rechazados.map((c) => <Rechazado key={c.id} cobro={c} reintentar={() => reintentar(c.id)} descartar={() => descartar(c.id)} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

function Rechazado({ cobro, reintentar, descartar }: { cobro: Cobro; reintentar: () => void; descartar: () => void }) {
  const [seguro, setSeguro] = useState(false)
  return (
    <li className="flex flex-wrap items-center gap-2 py-3">
      <span className="min-w-52 flex-1"><strong>{queEs(cobro)}</strong><span className="block text-sm">{cobro.motivo}</span></span>
      <button className="boton-borde text-tinta" onClick={reintentar}>Reintentar</button>
      <button className="boton-borde text-tinta" onClick={() => (seguro ? descartar() : setSeguro(true))}>{seguro ? 'Sí, borrarlo de la tablet' : 'Descartar'}</button>
    </li>
  )
}
