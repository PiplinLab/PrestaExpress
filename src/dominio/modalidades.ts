/** Clases de crédito que distingue la Superintendencia Financiera. */
export const MODALIDADES = {
  consumo: 'Consumo y ordinario',
  bajo_monto: 'Consumo de bajo monto',
  productivo_urbano: 'Productivo urbano',
  popular_urbano: 'Popular productivo urbano',
} as const

export type Modalidad = keyof typeof MODALIDADES
