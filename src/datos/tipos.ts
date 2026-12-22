import type { Condiciones } from '../dominio/credito'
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

export type DatosSolicitud = {
  nombre: string
  documento: string
  telefono: string
  direccion: string
  ocupacion: string
  negocio: string
  ingresos: Pesos
  referenciaNombre: string
  referenciaTelefono: string
  zonaId: string
}

export type Solicitud = {
  id: string
  fecha: Fecha
  datos: DatosSolicitud
  condiciones: Condiciones
  modalidad: Modalidad
  /** Imagen PNG de la firma, como data URL. */
  firma: string
  autorizaDatos: boolean
}
