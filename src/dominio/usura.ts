/** Los topes de usura cambian cada mes: gerencia los registra en Ajustes. */
export const MODALIDADES = {
  consumo: 'Consumo y ordinario',
  bajo_monto: 'Consumo de bajo monto',
  productivo_urbano: 'Productivo urbano',
  popular_urbano: 'Popular productivo urbano',
} as const

export type Modalidad = keyof typeof MODALIDADES
