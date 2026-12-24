const formato = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 2 })
export const porcentaje = (v: number) => formato.format(v)
