/** Todo el dinero se maneja en pesos enteros para no perder plata en redondeos. */
export type Pesos = number

const formato = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })

export const pesos = (v: Pesos) => (v < 0 ? `-$${formato.format(-v)}` : `$${formato.format(v)}`)

/** Lee lo que la persona escribe ("$ 1.500.000") como pesos enteros. */
export const leerPesos = (texto: string): Pesos => Number(texto.replace(/\D/g, '')) || 0
