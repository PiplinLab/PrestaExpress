import { randomUUID } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { crearPlan, FRECUENCIAS, tasaEfectivaAnual, type Frecuencia } from '../../src/dominio/credito'
import { hoy, sumarDias } from '../../src/dominio/fechas'
import { como, crearBase } from './base'

const gerente = randomUUID()
const admin = randomUUID()
const supervisor = randomUUID()
const cobrador = randomUUID()
const otroCobrador = randomUUID()
const retirado = randomUUID()
const zona1 = randomUUID()
const zona2 = randomUUID()
let db: PGlite
let siguienteCedula = 10_000

beforeAll(async () => {
  db = await crearBase()
  await db.query(`insert into zonas (id, nombre) values ($1, 'Zona 1'), ($2, 'Zona 2')`, [zona1, zona2])
  const usuarios = [
    [gerente, 'gerencia', true, null], [admin, 'administracion', true, null], [supervisor, 'supervisor', true, zona1],
    [cobrador, 'cobrador', true, zona1], [otroCobrador, 'cobrador', true, zona2], [retirado, 'cobrador', false, zona1],
  ] as const
  for (const [id, rol, activo, zona] of usuarios) {
    await db.query('insert into auth.users values ($1)', [id])
    await db.query('insert into usuarios (id, nombre, rol, activo) values ($1, $2::text, $2::text::rol, $3)', [id, rol, activo])
    if (zona) await db.query('insert into usuario_zona values ($1, $2)', [id, zona])
  }
  // Para que las pruebas no dependan del mes en que corren.
  await db.query(`insert into topes_tasa select m, $1, $2, 0.2927, 'prueba' from unnest(enum_range(null::modalidad)) m`, [
    sumarDias(hoy(), -1), sumarDias(hoy(), 1)])
})

async function solicitar(quien = cobrador, zona = zona1, cambios: { tasa?: number; cedula?: string; nombre?: string; ruta?: string; id?: string } = {}) {
  const id = cambios.id ?? randomUUID()
  await como(db, quien)(`select crear_solicitud($1, $2, $3, 300000, $4, 30, 'diario', 'consumo', $5, $6, 'v1')`, [
    id, zona, { cliente: { cedula: cambios.cedula ?? String(siguienteCedula++), nombre: cambios.nombre ?? 'Cliente Ejemplo' } },
    cambios.tasa ?? 0.0003, cambios.ruta ?? `${zona}/${id}/firma.png`, 'a'.repeat(64)])
  return id
}

async function entregar(zona = zona1) {
  const s = await solicitar(gerente, zona)
  const [fila] = await como(db, admin)<{ id: string }>('select entregar_credito($1) as id', [s])
  return fila!.id
}

const pagar = (quien: string | null, credito: string, valor: number, id = randomUUID(), fecha = hoy()) =>
  como(db, quien)('select registrar_pago($1, $2, $3, $4)', [id, credito, valor, fecha]).then(() => id)

const saldo = async (credito: string) =>
  Number((await como(db, gerente)<{ saldo: number }>('select saldo from saldos where credito_id = $1', [credito]))[0]!.saldo)

describe('cálculo', () => {
  it('la base y la aplicación calculan las mismas cuotas y tasas', async () => {
    for (const frecuencia of Object.keys(FRECUENCIAS) as Frecuencia[])
      for (const capital of [150_000, 333_333, 1_500_000])
        for (const plazoDias of [25, 32, 60])
          for (const tasaDiaria of [0, 0.0003, 0.005]) {
            const plan = crearPlan({ capital, tasaDiaria, plazoDias, frecuencia }, '2026-01-10')
            const { rows } = await db.query<{ numero: number; vence: string; valor: number }>(
              `select numero, vence::text, valor from privado.plan_cuotas($1, $2, $3, $4, '2026-01-10')`, [capital, tasaDiaria, plazoDias, frecuencia])
            expect(rows).toEqual(plan.cuotas)
            const ea = await db.query<{ ea: number }>('select privado.tasa_ea($1, $2, $3, $4) as ea', [capital, tasaDiaria, plazoDias, frecuencia])
            const esperada = tasaEfectivaAnual(capital, plan, '2026-01-10')
            expect(Math.abs(ea.rows[0]!.ea - esperada)).toBeLessThan(1e-6 * (1 + esperada))
          }
  })
})

describe('permisos', () => {
  it('un visitante sin sesión no lee ni ejecuta nada', async () => {
    const { rows } = await db.query<{ n: string }>(`select table_name as n from information_schema.tables where table_schema = 'public'`)
    expect(rows.length).toBeGreaterThan(15)
    for (const { n } of rows) await expect(como(db, null)(`select * from ${n}`)).rejects.toThrow(/permission denied/)
    await expect(pagar(null, randomUUID(), 1000)).rejects.toThrow(/permission denied/)
  })

  it('todas las tablas tienen permisos por fila activos', async () => {
    const { rows } = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)
    expect(rows).toEqual([])
  })

  it('un cobrador solo ve y cobra en sus zonas', async () => {
    const mio = await entregar(zona1)
    const ajeno = await entregar(zona2)
    const vistos = (await como(db, cobrador)<{ id: string }>('select id from creditos')).map((c) => c.id)
    expect(vistos).toContain(mio)
    expect(vistos).not.toContain(ajeno)
    for (const tabla of ['saldos', 'pagos', 'credito_condiciones'])
      expect(await como(db, cobrador)(`select 1 from ${tabla} where credito_id = $1`, [ajeno])).toEqual([])
    expect(await como(db, cobrador)('select 1 from personas p join creditos c on c.persona_id = p.id where c.id = $1', [ajeno])).toEqual([])
    await expect(pagar(cobrador, ajeno, 1000)).rejects.toThrow('No tienes permiso en esta zona')
    await expect(solicitar(cobrador, zona2)).rejects.toThrow('No tienes permiso en esta zona')
  })

  it('un usuario desactivado pierde todo el acceso', async () => {
    const credito = await entregar()
    expect(await como(db, retirado)('select * from creditos')).toEqual([])
    await expect(pagar(retirado, credito, 1000)).rejects.toThrow('No tienes permiso')
  })

  it('nadie escribe directo en las tablas del negocio ni se cambia el rol', async () => {
    const credito = await entregar()
    for (const quien of [cobrador, gerente])
      await expect(como(db, quien)(`insert into pagos (id, credito_id, valor, fecha, registrado_por) values ($1, $2, 1, now(), $3)`, [randomUUID(), credito, quien])).rejects.toThrow(/permission denied/)
    await como(db, cobrador)(`update usuarios set rol = 'gerencia' where id = $1`, [cobrador])
    expect((await db.query('select rol from usuarios where id = $1', [cobrador])).rows).toEqual([{ rol: 'cobrador' }])
  })

  it('el cobrador no entrega créditos, no anula pagos, no cierra cuadres ni ve la caja', async () => {
    const credito = await entregar()
    const pago = await pagar(cobrador, credito, 1000)
    await expect(como(db, cobrador)('select entregar_credito($1)', [await solicitar()])).rejects.toThrow('No tienes permiso')
    await expect(como(db, cobrador)(`select anular_pago($1, 'error')`, [pago])).rejects.toThrow('No tienes permiso')
    await expect(como(db, cobrador)('select cerrar_cuadre($1, $2, 0, 0, 0)', [zona1, hoy()])).rejects.toThrow('No tienes permiso')
    await como(db, admin)(`select registrar_movimiento_caja($1, 'salida', 'Papelería', 5000)`, [hoy()])
    expect(await como(db, cobrador)('select * from movimientos_caja')).toEqual([])
    expect(await como(db, cobrador)('select * from auditoria')).toEqual([])
  })

  it('la firma se sube solo a la zona propia y el cobrador no puede volver a verla', async () => {
    const subir = (zona: string) => como(db, cobrador)(`insert into storage.objects (bucket_id, name) values ('expedientes', $1)`, [`${zona}/x/firma.png`])
    await subir(zona1)
    await expect(subir(zona2)).rejects.toThrow(/row-level security/)
    expect(await como(db, cobrador)('select * from storage.objects')).toEqual([])
    expect(await como(db, admin)('select * from storage.objects')).toHaveLength(1)
  })
})

describe('solicitud y entrega', () => {
  it('exige la firma en su carpeta y no duplica al reenviar', async () => {
    await expect(solicitar(cobrador, zona1, { ruta: 'otra/firma.png' })).rejects.toThrow('Falta la firma')
    const id = await solicitar()
    await solicitar(cobrador, zona1, { id })
    expect((await db.query('select 1 from autorizaciones where solicitud_id = $1', [id])).rows).toHaveLength(1)
  })

  it('una cédula repetida usa la misma ficha sin cambiarle el nombre', async () => {
    await solicitar(cobrador, zona1, { cedula: '99999', nombre: 'Nombre Original' })
    const id = await solicitar(cobrador, zona1, { cedula: '99999', nombre: 'Nombre Distinto' })
    const { rows } = await db.query(`select p.nombre, s.datos -> 'cliente' ->> 'nombre' as firmado from solicitudes s join personas p on p.id = s.persona_id where s.id = $1`, [id])
    expect(rows).toEqual([{ nombre: 'Nombre Original', firmado: 'Nombre Distinto' }])
  })

  it('no entrega por encima del tope de usura, y no deja nada a medias', async () => {
    const id = await solicitar(cobrador, zona1, { tasa: 0.005 })
    await expect(como(db, admin)('select entregar_credito($1)', [id])).rejects.toThrow('supera el tope de usura')
    expect((await db.query('select 1 from creditos where solicitud_id = $1', [id])).rows).toEqual([])
  })

  it('no entrega dos veces la misma solicitud', async () => {
    const id = await solicitar()
    await como(db, admin)('select entregar_credito($1)', [id])
    await expect(como(db, admin)('select entregar_credito($1)', [id])).rejects.toThrow('ya se decidió')
  })
})

describe('pagos y cuadre', () => {
  it('reenviar el mismo pago no lo duplica, y cambiarlo se rechaza', async () => {
    const credito = await entregar()
    const antes = await saldo(credito)
    const id = await pagar(cobrador, credito, 10_000)
    await pagar(cobrador, credito, 10_000, id)
    expect(await saldo(credito)).toBe(antes - 10_000)
    await expect(pagar(cobrador, credito, 20_000, id)).rejects.toThrow('otros datos')
  })

  it('rechaza valores y fechas imposibles', async () => {
    const credito = await entregar()
    await expect(pagar(cobrador, credito, (await saldo(credito)) + 1)).rejects.toThrow('supera el saldo')
    await expect(pagar(cobrador, credito, -5)).rejects.toThrow()
    await expect(pagar(cobrador, credito, 1000, randomUUID(), sumarDias(hoy(), 1))).rejects.toThrow('últimos 7 días')
  })

  it('anular devuelve el saldo y conserva el pago con su motivo', async () => {
    const credito = await entregar()
    const antes = await saldo(credito)
    const id = await pagar(cobrador, credito, 10_000)
    await como(db, supervisor)(`select anular_pago($1, 'Valor equivocado')`, [id])
    expect(await saldo(credito)).toBe(antes)
    expect((await db.query('select motivo from pago_anulaciones where pago_id = $1', [id])).rows).toEqual([{ motivo: 'Valor equivocado' }])
    await expect(db.query('delete from pagos where id = $1', [id])).rejects.toThrow('no se modifican')
    await expect(db.query('update pagos set valor = 1 where id = $1', [id])).rejects.toThrow('no se modifican')
  })

  it('el cuadre calcula el descuadre y cierra el día', async () => {
    const credito = await entregar(zona2)
    const pago = await pagar(otroCobrador, credito, 50_000)
    const { rows } = await db.query<{ e: number }>(`select sum(k.capital)::int as e from creditos c join credito_condiciones k on k.credito_id = c.id where c.zona_id = $1`, [zona2])
    const [r] = await como(db, admin)<{ d: number }>('select cerrar_cuadre($1, $2, 45000, 3000, 0) as d', [zona2, hoy()])
    expect(Number(r!.d)).toBe(45_000 + 3_000 + rows[0]!.e - 50_000)
    await expect(pagar(otroCobrador, credito, 1000)).rejects.toThrow('ya se cerró')
    await expect(como(db, admin)(`select anular_pago($1, 'tarde')`, [pago])).rejects.toThrow('ya se cerró')
  })

  it('todo cambio queda en la auditoría con su responsable, y no se puede borrar', async () => {
    const pago = await pagar(cobrador, await entregar(), 1000)
    const filas = await como(db, gerente)(`select usuario_id, accion from auditoria where tabla = 'pagos' and despues ->> 'id' = $1`, [pago])
    expect(filas).toEqual([{ usuario_id: cobrador, accion: 'insert' }])
    await expect(db.query('delete from auditoria')).rejects.toThrow('no se modifican')
    await expect(db.query('truncate auditoria')).rejects.toThrow('no se modifican')
  })
})
