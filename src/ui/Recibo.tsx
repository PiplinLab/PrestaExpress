import { MessageCircle } from 'lucide-react'
import type { Ficha } from '../datos/almacen'
import { pesos, type Pesos } from '../dominio/dinero'
import { fechaCorta, type Fecha } from '../dominio/fechas'

type Pago = { valor: Pesos; interes?: Pesos; capital?: Pesos; fecha: Fecha; antes: Pesos; despues: Pesos }

/** El recibo que hoy se da en papel: saldo anterior, cuánto pagó y en cuánto queda. */
export function textoRecibo(f: Ficha, p: Pago) {
  const lineas = ['*PRESTAEXPRESS*', `Recibo de pago, ${fechaCorta(p.fecha)}`, `${f.cliente.nombre}, código ${f.codigo}`, '']
  if (f.tipo === 'solo_interes') {
    lineas.push(`Pagó: ${pesos(p.valor)}`)
    if (p.interes) lineas.push(`De interés: ${pesos(p.interes)}`)
    if (p.capital) lineas.push(`Abonó al préstamo: ${pesos(p.capital)}`)
    lineas.push(p.despues === 0 ? 'Quedó a paz y salvo.' : `Todavía debe del préstamo: ${pesos(f.saldoCapital)}`)
  } else {
    lineas.push(`Saldo anterior: ${pesos(p.antes)}`, `Pagó: ${pesos(p.valor)}`, p.despues === 0 ? 'Quedó a paz y salvo.' : `Saldo: ${pesos(p.despues)}`)
  }
  return [...lineas, '', 'Gracias por su pago.'].join('\n')
}

/** Abre WhatsApp con el recibo escrito. La persona decide si lo envía. */
export function BotonRecibo({ ficha: f, pago }: { ficha: Ficha; pago: Pago }) {
  const celular = f.cliente.telefono.replace(/\D/g, '')
  if (!/^3\d{9}$/.test(celular)) return null
  return (
    <a className="boton-borde" target="_blank" rel="noreferrer" href={`https://wa.me/57${celular}?text=${encodeURIComponent(textoRecibo(f, pago))}`}>
      <MessageCircle size={20} aria-hidden /> Recibo
    </a>
  )
}
