import type { Pesos } from '../dominio/dinero'
import type { Fecha } from '../dominio/fechas'
import type { Cobro } from './local'
import { exigirConexion, pedir, supabase } from './supabase'
import type { Condiciones, DatosPersona, Rol } from './tipos'

/** Todo cambio pasa por una función de la base, que revisa permisos y guarda todo o nada. */
const ejecutar = async (funcion: string, datos: Record<string, unknown>) => {
  await exigirConexion()
  return pedir(supabase.rpc(funcion, datos))
}

/** Un pago o una visita de la ruta. Las pantallas lo hacen con `cobrar`, del almacén, que lo guarda si no hay señal. */
export const enviarCobro = (c: Cobro) =>
  c.tipo === 'pago' && c.aCapital !== undefined
    ? ejecutar('registrar_abono', { p_id: c.id, p_credito: c.creditoId, p_interes: c.valor - c.aCapital, p_capital: c.aCapital, p_fecha: c.fecha, p_medio: c.medio })
    : c.tipo === 'pago'
    ? ejecutar('registrar_pago', { p_id: c.id, p_credito: c.creditoId, p_valor: c.valor, p_fecha: c.fecha, p_medio: c.medio })
    : ejecutar('registrar_visita', { p_id: c.id, p_credito: c.creditoId, p_fecha: c.fecha, p_resultado: c.resultado })

export const anularPago = (pago: string, motivo: string) => ejecutar('anular_pago', { p_pago: pago, p_motivo: motivo })
export const validarPagos = (pagos: string[]) => ejecutar('validar_pagos', { p_pagos: pagos })
export const darDescuento = (credito: string, valor: Pesos, motivo: string) =>
  ejecutar('dar_descuento', { p_credito: credito, p_valor: valor, p_motivo: motivo })
export const marcarRecuperacion = (credito: string, si: boolean) =>
  ejecutar('marcar_recuperacion', { p_credito: credito, p_en_recuperacion: si })

export const aprobarSolicitud = (id: string, motivoSinFiador: string) =>
  ejecutar('aprobar_solicitud', { p_solicitud: id, p_motivo_sin_fiador: motivoSinFiador || null })
export const rechazarSolicitud = (id: string, motivo: string) => ejecutar('rechazar_solicitud', { p_solicitud: id, p_motivo: motivo })
export const entregarCredito = (id: string) => ejecutar('entregar_credito', { p_solicitud: id })

/** Devuelve el descuadre: positivo sobra, negativo falta. */
export const cerrarCuadre = (zona: string, fecha: Fecha, d: { efectivo: Pesos; monedas: Pesos; vales: Pesos }) =>
  ejecutar('cerrar_cuadre', { p_zona: zona, p_fecha: fecha, p_efectivo: d.efectivo, p_monedas: d.monedas, p_vales: d.vales }) as Promise<Pesos>

export const darAcceso = (a: { correo: string; nombre: string; rol: Rol; activo: boolean; zonas: string[] }) =>
  ejecutar('dar_acceso', { p_correo: a.correo, p_nombre: a.nombre, p_rol: a.rol, p_activo: a.activo, p_zonas: a.zonas })

export type SolicitudNueva = Condiciones & {
  id: string
  zonaId: string
  renuevaId: string
  deudor: DatosPersona
  /** Nulo cuando se pide sin codeudor; gerencia decide si lo acepta. */
  codeudor: DatosPersona | null
  /** Imágenes PNG, como data URL. */
  firmaDeudor: string
  firmaCodeudor: string
}

/** Cambia cuando cambie el texto que la persona acepta: queda escrito qué versión firmó. */
export const VERSION_AUTORIZACION = 'provisional-2026-12-24'

async function subirFirma(carpeta: string, quien: string, png: string) {
  const imagen = await (await fetch(png)).blob()
  const resumen = await crypto.subtle.digest('SHA-256', await imagen.arrayBuffer())
  const sha256 = Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, '0')).join('')
  // El nombre sale del contenido: reintentar la misma firma encuentra el archivo ya subido.
  const ruta = `${carpeta}/${quien}-${sha256.slice(0, 12)}.png`
  const { error } = await supabase.storage.from('expedientes').upload(ruta, imagen, { contentType: 'image/png' })
  const yaEstaba = error && 'statusCode' in error && String(error.statusCode) === '409'
  if (error && !yaEstaba) await pedir(Promise.resolve({ data: null, error }))
  return { ruta, sha256 }
}

export async function crearSolicitud(s: SolicitudNueva) {
  const carpeta = `${s.zonaId}/${s.id}`
  const [firma, firmaCodeudor] = await Promise.all([
    subirFirma(carpeta, 'cliente', s.firmaDeudor),
    s.codeudor ? subirFirma(carpeta, 'codeudor', s.firmaCodeudor) : null,
  ])
  await ejecutar('crear_solicitud', {
    p_id: s.id, p_zona: s.zonaId, p_datos: { cliente: s.deudor, ...(s.codeudor && { codeudor: s.codeudor }) },
    p_tipo: s.tipo, p_capital: s.capital, p_tasa_diaria: s.tasaDiaria, p_plazo_dias: s.plazoDias, p_frecuencia: s.frecuencia,
    p_modalidad: s.modalidad, p_firma_ruta: firma.ruta, p_firma_sha256: firma.sha256,
    p_version_autorizacion: VERSION_AUTORIZACION, p_renueva: s.renuevaId || null,
    p_firma_codeudor_ruta: firmaCodeudor?.ruta ?? null, p_firma_codeudor_sha256: firmaCodeudor?.sha256 ?? null,
    p_primer_pago: s.primerPago, p_dia_pago: s.diaPago, p_num_cuotas: s.numCuotas,
  })
}

/** Lo que esa cédula llenó la última vez, como cliente o como fiador. Solo ve las rutas de quien pregunta. */
export async function datosDeCedula(cedula: string): Promise<DatosPersona | null> {
  const buscar = (quien: 'cliente' | 'codeudor') =>
    pedir(supabase.from('solicitudes').select('datos, creada_en').eq(`datos->${quien}->>cedula`, cedula).order('creada_en', { ascending: false }).limit(1)
      .returns<{ datos: Record<string, DatosPersona>; creada_en: string }[]>()).then(([s]) => (s ? { datos: s.datos[quien]!, en: s.creada_en } : null))
  const halladas = (await Promise.all([buscar('cliente'), buscar('codeudor')])).filter((x) => x !== null)
  return halladas.sort((a, b) => b.en.localeCompare(a.en))[0]?.datos ?? null
}

export type ResumenDia = {
  zona_id: string; fecha: Fecha
  cobrado: Pesos; capital: Pesos; interes: Pesos; pagos: number
  renovado_capital: Pesos; renovado_interes: Pesos
  prestamos: number; prestado: Pesos; entregado: Pesos
  esperado: Pesos; esperado_interes: Pesos
}
/** Lo cobrado por ruta y día, separado en capital e interés. Solo oficina. */
export const traerResumen = (desde: Fecha, hasta: Fecha) =>
  pedir(supabase.rpc('resumen_rutas', { p_desde: desde, p_hasta: hasta }).returns<ResumenDia[]>() as PromiseLike<{ data: ResumenDia[] | null; error: null }>)

/** Enlaces de un minuto a archivos privados. Solo gerencia y administración los pueden pedir. */
export const enlacesDeFirmas = async (rutas: string[]) =>
  (await pedir(supabase.storage.from('expedientes').createSignedUrls(rutas, 60))).map((x) => x.signedUrl)
