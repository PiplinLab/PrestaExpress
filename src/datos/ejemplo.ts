import { crearPlan, type Condiciones, type Frecuencia } from '../dominio/credito'
import { hoy, sumarDias } from '../dominio/fechas'
import type { Cliente, Credito, Visita, Zona } from './tipos'

/**
 * Datos inventados para poder ver y probar las pantallas. Ningún nombre,
 * documento, teléfono ni dirección corresponde a un cliente real.
 */
export const zonas: Zona[] = [
  { id: 'z1', nombre: 'Zona 1', asesor: 'Asesor de ejemplo 1' },
  { id: 'z2', nombre: 'Zona 2', asesor: 'Asesor de ejemplo 2' },
  { id: 'z3', nombre: 'Zona 3', asesor: 'Asesor de ejemplo 3' },
]

export const TASA_EJEMPLO = 0.0003

const nombres = [
  'Ana Ejemplo Uno', 'Bruno Ejemplo Dos', 'Carla Ejemplo Tres', 'Diego Ejemplo Cuatro', 'Elena Ejemplo Cinco',
  'Fabio Ejemplo Seis', 'Gloria Ejemplo Siete', 'Hugo Ejemplo Ocho', 'Irene Ejemplo Nueve', 'Jairo Ejemplo Diez',
  'Karol Ejemplo Once', 'Leonel Ejemplo Doce', 'Marta Ejemplo Trece', 'Nicolás Ejemplo Catorce', 'Olga Ejemplo Quince',
]
const ocupaciones = ['Tienda de barrio', 'Peluquería', 'Venta de comidas', 'Taller de motos', 'Confección']

export const clientes: Cliente[] = nombres.map((nombre, i) => ({
  id: `c${i + 1}`,
  codigo: 1001 + i,
  nombre,
  documento: `000000${String(i + 1).padStart(4, '0')}`,
  telefono: `300 000 00${String(i + 1).padStart(2, '0')}`,
  direccion: `Calle ${i + 1} # 0-00`,
  ocupacion: ocupaciones[i % ocupaciones.length]!,
  zonaId: zonas[i % zonas.length]!.id,
}))

/** [capital, plazo, frecuencia, días desde el desembolso, cuotas que dejó de pagar] */
const casos: [number, number, Frecuencia, number, number][] = [
  [500_000, 45, 'diario', 20, 0],
  [300_000, 45, 'diario', 12, 2],
  [1_000_000, 60, 'semanal', 21, 0],
  [200_000, 32, 'diario', 30, 6],
  [800_000, 60, 'quincenal', 30, 0],
  [400_000, 45, 'diario', 9, 0],
  [600_000, 45, 'semanal', 28, 1],
  [150_000, 32, 'diario', 41, 5],
  [1_500_000, 60, 'mensual', 30, 0],
  [250_000, 45, 'diario', 33, 1],
  [700_000, 60, 'diario', 15, 0],
  [350_000, 32, 'semanal', 14, 0],
  [900_000, 60, 'diario', 44, 9],
  [450_000, 45, 'quincenal', 15, 0],
  [500_000, 30, 'diario', 35, 0],
]

function crearCredito([capital, plazoDias, frecuencia, edad, faltas]: (typeof casos)[number], i: number): Credito {
  const condiciones: Condiciones = { capital, tasaDiaria: TASA_EJEMPLO, plazoDias, frecuencia }
  const desembolso = sumarDias(hoy(), -edad)
  const vencidas = crearPlan(condiciones, desembolso).cuotas.filter((q) => q.vence < hoy())
  const visitas = vencidas.map((q, n): Visita => {
    const falto = n >= vencidas.length - faltas
    return { id: `v${i}-${n}`, fecha: q.vence, valor: falto ? 0 : q.valor }
  })
  return { id: `p${i + 1}`, clienteId: clientes[i]!.id, condiciones, desembolso, visitas }
}

export const creditos: Credito[] = casos.map(crearCredito)
