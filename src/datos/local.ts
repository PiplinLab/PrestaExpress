import type { Pesos } from '../dominio/dinero'
import { interesDelPeriodo, parteInteres } from '../dominio/credito'
import { hoy, type Fecha } from '../dominio/fechas'
import type { Credito, Medio, ResultadoVisita, Tablero, Usuario } from './tipos'

/**
 * Lo que queda en la tablet para trabajar sin internet. La copia de la ruta es solo
 * para cobradores y supervisores: la de la oficina tendría todos los clientes.
 */
const leer = <T,>(clave: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(clave) ?? 'null') as T | null
  } catch {
    return null
  }
}

const USUARIO = 'presta-usuario'
/** La solicitud a medio llenar. */
export const BORRADOR = 'presta-solicitud'
const COPIA = 'presta-copia'
const COBROS = (usuario: string) => `presta-cobros-${usuario}`

export const usuarioGuardado = () => leer<Usuario>(USUARIO)
export const guardarUsuario = (u: Usuario) => localStorage.setItem(USUARIO, JSON.stringify(u))

export type Copia = { usuario: string; fecha: Fecha; tablero: Tablero }
export function guardarCopia(usuario: string, tablero: Tablero) {
  try {
    localStorage.setItem(COPIA, JSON.stringify({ usuario, fecha: hoy(), tablero } satisfies Copia))
  } catch (e) {
    // Sin espacio: se sigue trabajando con internet, pero sin copia.
    console.error(e)
    localStorage.removeItem(COPIA)
  }
}
export const leerCopia = (usuario: string) => {
  const c = leer<Copia>(COPIA)
  return c?.usuario === usuario ? c : null
}

/** Borra los datos de clientes. Los cobros sin enviar se quedan hasta que su dueño vuelva a entrar. */
export function olvidar() {
  localStorage.removeItem(USUARIO)
  sessionStorage.removeItem(BORRADOR)
  localStorage.removeItem(COPIA)
}

type Comun = {
  /** Lo pone la tablet: enviar dos veces el mismo no lo duplica. */
  id: string
  creditoId: string
  nombre: string
  fecha: Fecha
  /** espera: falta enviarlo. enviado: ya está en la base, falta traer las listas nuevas. */
  estado: 'espera' | 'enviado' | 'rechazado'
  motivo?: string
}
export type PagoNuevo = {
  tipo: 'pago'
  valor: Pesos
  medio: Medio
  /** Solo interés: cuánto del valor abona al capital. El resto es interés. */
  aCapital?: Pesos
}
export type Cobro = Comun & (PagoNuevo | { tipo: 'visita'; resultado: ResultadoVisita })

export const leerCobros = (usuario: string) => leer<Cobro[]>(COBROS(usuario)) ?? []
export const escribirCobros = (usuario: string, cobros: Cobro[]) =>
  cobros.length ? localStorage.setItem(COBROS(usuario), JSON.stringify(cobros)) : localStorage.removeItem(COBROS(usuario))
export const esDeCobros = (clave: string | null, usuario: string) => clave === COBROS(usuario)

/** Lo que queda debiendo después de un pago. Es lo mismo que calcula la base al recibirlo. */
export function saldosTras(c: Credito, p: Pick<PagoNuevo, 'valor' | 'aCapital'>) {
  if (c.tipo !== 'solo_interes') {
    const saldo = Math.max(0, c.saldo - p.valor)
    const saldoInteres = c.total ? parteInteres(saldo, c.total - c.capital, c.total) : 0
    return { saldo, saldoInteres, saldoCapital: saldo - saldoInteres }
  }
  const saldoCapital = Math.max(0, c.saldoCapital - (p.aCapital ?? 0))
  const falta = c.saldoInteres - (p.valor - (p.aCapital ?? 0))
  // Pagado el interés pendiente, empieza a contar el del siguiente periodo.
  const saldoInteres = falta > 0 ? falta : interesDelPeriodo(saldoCapital, c.tasaDiaria, c.frecuencia)
  return { saldo: saldoCapital + saldoInteres, saldoInteres, saldoCapital }
}

/** Muestra los cobros que faltan por enviar como si ya estuvieran en la base. */
export function aplicarCobros(creditos: Credito[], cobros: Cobro[], dia: Fecha): Credito[] {
  return creditos.map((c) => {
    for (const x of cobros) {
      if (x.creditoId !== c.id || x.estado === 'rechazado') continue
      if (x.tipo === 'visita') c = x.fecha === dia ? { ...c, visitaHoy: x.resultado } : c
      else {
        const interes = x.valor - (x.aCapital ?? 0)
        c = {
          ...c,
          ...saldosTras(c, x),
          pagado: c.pagado + x.valor,
          atrasado: Math.max(0, c.atrasado - interes),
          porCobrar: Math.max(0, c.porCobrar - interes),
          pagadoHoy: c.pagadoHoy + (x.fecha === dia ? x.valor : 0),
          ultimoPago: x.fecha,
        }
      }
    }
    return c
  })
}

/**
 * Una copia de otro día no sabe lo que vence hoy. Quita las visitas de ese día y pone
 * en la ruta a los que ya les llegó la fecha de pago.
 */
export function ponerAlDia({ fecha, tablero }: Copia, dia: Fecha): Tablero {
  if (fecha === dia) return tablero
  const creditos = tablero.creditos.map((c) => ({
    ...c, pagadoHoy: 0, visitaHoy: null,
    porCobrar: c.proximoPago && c.proximoPago <= dia ? Math.min(c.saldo, Math.max(c.porCobrar, c.valorCuota)) : c.porCobrar,
  }))
  return { ...tablero, creditos }
}
