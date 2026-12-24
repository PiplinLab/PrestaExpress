import type { Pesos } from '../dominio/dinero'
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
export type Cobro = Comun & ({ tipo: 'pago'; valor: Pesos; medio: Medio } | { tipo: 'visita'; resultado: ResultadoVisita })

export const leerCobros = (usuario: string) => leer<Cobro[]>(COBROS(usuario)) ?? []
export const escribirCobros = (usuario: string, cobros: Cobro[]) =>
  cobros.length ? localStorage.setItem(COBROS(usuario), JSON.stringify(cobros)) : localStorage.removeItem(COBROS(usuario))
export const esDeCobros = (clave: string | null, usuario: string) => clave === COBROS(usuario)

/** Muestra los cobros que faltan por enviar como si ya estuvieran en la base. */
export function aplicarCobros(creditos: Credito[], cobros: Cobro[], dia: Fecha): Credito[] {
  return creditos.map((c) => {
    for (const x of cobros) {
      if (x.creditoId !== c.id || x.estado === 'rechazado') continue
      if (x.tipo === 'visita') c = x.fecha === dia ? { ...c, visitaHoy: x.resultado } : c
      else
        c = {
          ...c,
          saldo: Math.max(0, c.saldo - x.valor),
          pagado: c.pagado + x.valor,
          atrasado: Math.max(0, c.atrasado - x.valor),
          porCobrar: Math.max(0, c.porCobrar - x.valor),
          pagadoHoy: c.pagadoHoy + (x.fecha === dia ? x.valor : 0),
        }
    }
    return c
  })
}

/**
 * Una copia de otro día no sabe lo que vence hoy. Quita las visitas de ese día y vuelve
 * a poner en la ruta a los que pagan a diario.
 */
export function ponerAlDia({ fecha, tablero }: Copia, dia: Fecha): Tablero {
  if (fecha === dia) return tablero
  const creditos = tablero.creditos.map((c) => ({
    ...c, pagadoHoy: 0, visitaHoy: null,
    porCobrar: c.frecuencia === 'diario' ? Math.min(c.saldo, Math.max(c.porCobrar, c.valorCuota)) : c.porCobrar,
  }))
  return { ...tablero, creditos }
}
