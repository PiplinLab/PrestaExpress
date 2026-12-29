import type { Frecuencia } from '../dominio/credito'
import type { Pesos } from '../dominio/dinero'
import type { Fecha } from '../dominio/fechas'
import type { Modalidad } from '../dominio/modalidades'

export type Rol = 'gerencia' | 'administracion' | 'supervisor' | 'cobrador'
export type Usuario = { id: string; nombre: string; rol: Rol }

export type Zona = { id: string; nombre: string; activa: boolean }

export type Persona = { id: string; cedula: string; nombre: string; telefono: string; direccion: string; ocupacion: string }

export type TipoCredito = 'cuotas' | 'solo_interes' | 'acuerdo'
export type ResultadoVisita = 'no_pago' | 'no_estaba' | 'promesa'
export type Medio = 'efectivo' | 'transferencia'

export type Condiciones = {
  tipo: TipoCredito
  capital: Pesos
  /** Interés simple por día. 0.001 es 0,1 % diario. */
  tasaDiaria: number
  /** Nulo en solo interés, que dura hasta que abonen el capital. */
  plazoDias: number | null
  frecuencia: Frecuencia
  modalidad: Modalidad
  /** Nulos en lo que se registró antes de tener días de pago. */
  primerPago: Fecha | null
  diaPago: number | null
  numCuotas: number | null
}

/** Un crédito como lo entrega la función `tablero` de la base, con la deuda de hoy ya calculada. */
export type Credito = Condiciones & {
  id: string
  codigo: number
  zonaId: string
  desembolso: Fecha
  enRecuperacion: boolean
  cliente: Persona
  codeudor: Persona | null
  termina: Fecha | null
  cuotas: number | null
  total: Pesos | null
  /** En solo interés, el interés de un periodo sobre el capital de hoy. */
  valorCuota: Pesos
  saldo: Pesos
  saldoCapital: Pesos
  /** En solo interés, lo que debe de interés contando el periodo en curso. */
  saldoInteres: Pesos
  pagado: Pesos
  atrasado: Pesos
  proximoPago: Fecha | null
  cuotasPagas: number
  ultimoPago: Fecha | null
  diasAtraso: number
  llamar: boolean
  /** Lo atrasado más lo que vence hoy. */
  porCobrar: Pesos
  pagadoHoy: Pesos
  visitaHoy: ResultadoVisita | null
}

/** Lo que se llena de cada persona. Las claves están en `src/dominio/formato.ts`. */
export type DatosPersona = Record<string, string>

export type Solicitud = Condiciones & {
  id: string
  fecha: Fecha
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'entregada'
  zonaId: string
  nombre: string
  cedula: string
  codeudor: string | null
  datos: { cliente?: DatosPersona; codeudor?: DatosPersona }
  renuevaId: string | null
  /** Rutas de las firmas en el archivo privado `expedientes`. */
  firma: string
  firmaCodeudor: string | null
  motivoRechazo: string | null
  motivoSinFiador: string | null
  otrasDeudas: { codigo: number; saldo: Pesos; otraZona: boolean; delCliente: boolean }[]
}

export type Tablero = {
  zonas: Zona[]
  creditos: Credito[]
  solicitudes: Solicitud[]
}
