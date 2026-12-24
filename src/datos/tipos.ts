import type { Condiciones, Frecuencia } from '../dominio/credito'
import type { Pesos } from '../dominio/dinero'
import type { Fecha } from '../dominio/fechas'
import type { Modalidad } from '../dominio/usura'

export type Zona = { id: string; nombre: string; asesor: string }

export type Cliente = {
  id: string
  codigo: number
  nombre: string
  documento: string
  telefono: string
  direccion: string
  ocupacion: string
  zonaId: string
}

/**
 * Una visita de cobro. Con valor 0 queda registrada como "no pagó".
 * Nunca se borra ni se edita: un error se corrige anulándola.
 */
export type Visita = { id: string; fecha: Fecha; valor: Pesos; anulada?: boolean }

export type Credito = {
  id: string
  clienteId: string
  condiciones: Condiciones
  desembolso: Fecha
  visitas: Visita[]
}

/** Lo que se llena de cada persona. Las claves están en `src/dominio/formato.ts`. */
export type DatosPersona = Record<string, string>

export type Solicitud = {
  id: string
  fecha: Fecha
  clase: 'nuevo' | 'renovacion'
  /** Crédito que se cancela al renovar. */
  renuevaId: string
  zonaId: string
  deudor: DatosPersona
  codeudor: DatosPersona
  tipo: 'cuotas' | 'solo_interes'
  capital: Pesos
  tasaDiaria: number
  plazoDias: number
  frecuencia: Frecuencia
  modalidad: Modalidad
  /** Imágenes PNG de las firmas, como data URL. */
  firmaDeudor: string
  firmaCodeudor: string
  autorizaDatos: boolean
}
