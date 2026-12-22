import { hoy } from '../dominio/fechas'
import type { Credito } from './tipos'

/** La visita vigente de hoy, si ya se registró. Las anuladas no cuentan. */
export const visitaDeHoy = (c: Credito) => c.visitas.find((v) => v.fecha === hoy() && !v.anulada)
