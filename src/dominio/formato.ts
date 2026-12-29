/** Un campo de los formatos de papel. `ancho` va sobre una fila de 12 columnas. */
export type CampoFormato = {
  clave: string
  etiqueta: string
  ancho: number
  tipo?: 'texto' | 'cedula' | 'telefono' | 'opciones'
  opciones?: string[]
  obligatorio?: boolean
}

const campo = (clave: string, etiqueta: string, ancho: number, extra: Partial<CampoFormato> = {}): CampoFormato => ({
  clave, etiqueta, ancho, ...extra,
})
const si = { obligatorio: true }
const telefono = { tipo: 'telefono' } as const

const identificacion = [
  campo('cedula', 'Identificación #', 7, { tipo: 'cedula', ...si }),
  campo('expedida', 'Expedida en', 5),
  campo('nombre', 'Nombres y apellidos', 8, si),
  campo('sexo', 'Sexo', 4, { tipo: 'opciones', opciones: ['M', 'F'] }),
  campo('situacion', 'Situación laboral', 12, { tipo: 'opciones', opciones: ['Empleo fijo', 'Temporal', 'Independiente', 'Otra'], ...si }),
  campo('ocupacion', 'Profesión', 5),
  campo('empresa', 'Nombre de la empresa', 7),
  campo('cargo', 'Cargo que ocupa', 7),
  campo('division', 'División', 5),
]
const referencia = (clave: string, etiqueta: string, extra: Partial<CampoFormato> = {}) => [
  campo(`${clave}_nombre`, etiqueta, 5, extra),
  campo(`${clave}_direccion`, 'Dir.', 4),
  campo(`${clave}_telefono`, 'Tel.', 3, { ...telefono, ...extra }),
]

/** Solicitud larga, en el orden del papel. */
export const LARGO = {
  deudor: [
    ...identificacion,
    campo('direccion_trabajo', 'Dirección laboral', 7, si),
    campo('barrio_trabajo', 'Barrio', 5),
    campo('ciudad_trabajo', 'Ciudad', 4),
    campo('telefono', 'Celular', 4, { ...telefono, ...si }),
    campo('fijo', 'Fijo', 4, telefono),
    campo('direccion', 'Dirección residencia', 5, si),
    campo('ciudad', 'Ciudad', 3),
    campo('barrio', 'Barrio', 4, si),
    ...referencia('familiar1', 'Referencia familiar', si),
    ...referencia('familiar2', 'Referencia familiar'),
    ...referencia('comercial', 'Referencia comercial'),
  ],
  codeudor: [
    ...identificacion,
    campo('antiguedad', 'Antigüedad en el empleo', 5),
    campo('direccion_trabajo', 'Dirección laboral', 7, si),
    campo('ciudad_trabajo', 'Ciudad', 5),
    campo('telefono_trabajo', 'Teléfono del trabajo', 7, telefono),
    campo('direccion', 'Dirección residencia', 5, si),
    campo('ciudad', 'Ciudad', 3),
    campo('barrio', 'Barrio', 4, si),
    campo('telefono', 'Teléfono', 12, { ...telefono, ...si }),
    ...referencia('familiar1', 'Referencia familiar', si),
    ...referencia('comercial', 'Referencia comercial'),
  ],
}

const corto = [
  campo('nombre', 'Nombre', 8, si),
  campo('cedula', 'C.C.', 4, { tipo: 'cedula', ...si }),
  campo('direccion_trabajo', 'Dir. trabajo', 7),
  campo('barrio_trabajo', 'Barrio trabajo', 5),
  campo('direccion', 'Dir. casa', 7, si),
  campo('barrio', 'Barrio casa', 5),
  campo('telefono', 'Tel.', 4, { ...telefono, ...si }),
  campo('fijo', 'Otro tel.', 4, telefono),
  campo('ocupacion', 'Tipo de negocio', 4),
  campo('familiar1_nombre', 'Ref. familiar', 12),
]

/** Solicitud corta, para renovar y para los acuerdos de pago. */
export const CORTO = { deudor: corto, codeudor: corto }

/** Cómo se pregunta cada campo al llenarlo por pasos. En la hoja impresa sale la etiqueta del papel. */
const PREGUNTAS: Record<string, string> = {
  cedula: 'Número de cédula', expedida: 'Dónde la sacó', nombre: 'Nombre completo', sexo: 'Sexo', situacion: 'En qué trabaja hoy',
  ocupacion: 'Profesión u oficio', empresa: 'Nombre de la empresa o negocio', cargo: 'Qué cargo tiene', division: 'En qué área',
  antiguedad: 'Cuánto tiempo lleva ahí', direccion_trabajo: 'Dirección del trabajo', barrio_trabajo: 'Barrio del trabajo',
  ciudad_trabajo: 'Ciudad del trabajo', telefono_trabajo: 'Teléfono del trabajo', telefono: 'Celular', fijo: 'Otro teléfono',
  direccion: 'Dirección de la casa', ciudad: 'Ciudad', barrio: 'Barrio',
  familiar1_nombre: 'Nombre de un familiar', familiar2_nombre: 'Nombre de otro familiar', comercial_nombre: 'Nombre de un negocio que lo conozca',
}
const RESTO: Record<string, string> = { direccion: 'Su dirección', telefono: 'Su teléfono' }
export const pregunta = (c: CampoFormato) => PREGUNTAS[c.clave] ?? RESTO[c.clave.split('_')[1] ?? ''] ?? c.etiqueta

const QUIEN = ['cedula', 'expedida', 'nombre', 'sexo', 'telefono', 'fijo', 'direccion', 'barrio', 'ciudad']
const esReferencia = (clave: string) => /^(familiar|comercial)/.test(clave)

/** Los mismos campos del papel, repartidos para llenar de a pocos: quién es, su trabajo y sus referencias. */
export const enPasos = (campos: CampoFormato[]) => ({
  quien: QUIEN.flatMap((clave) => campos.find((c) => c.clave === clave) ?? []),
  trabajo: campos.filter((c) => !QUIEN.includes(c.clave) && !esReferencia(c.clave)),
  referencias: campos.filter((c) => esReferencia(c.clave)),
})
