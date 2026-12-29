import { randomUUID } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { crearPlan, diariaDeMensual, fechaDePago, FRECUENCIAS, type Frecuencia } from '../../src/dominio/credito'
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
    await db.query('insert into auth.users values ($1, $2, now())', [id, `${id}@ejemplo.test`])
    await db.query('insert into usuarios (id, nombre, rol, activo) values ($1, $2::text, $2::text::rol, $3)', [id, rol, activo])
    if (zona) await db.query('insert into usuario_zona values ($1, $2)', [id, zona])
  }
  // Para que las pruebas no dependan del mes en que corren.
  await db.query(`insert into topes_tasa select m, $1, $2, case m when 'popular_urbano' then 0.9191 else 0.2927 end, 'prueba' from unnest(enum_range(null::modalidad)) m`, [
    sumarDias(hoy(), -8), sumarDias(hoy(), 1)])
})

type Cambios = {
  id?: string; tipo?: string; capital?: number; tasa?: number; plazo?: number | null; frecuencia?: string
  modalidad?: string; cedula?: string; nombre?: string; ruta?: string; renueva?: string; sinFiador?: boolean
}

async function solicitar(quien = cobrador, zona = zona1, c: Cambios = {}) {
  const id = c.id ?? randomUUID()
  const tipo = c.tipo ?? 'cuotas'
  const datos = c.renueva ? {} : { cliente: { cedula: c.cedula ?? String(siguienteCedula++), nombre: c.nombre ?? 'Cliente Ejemplo' },
    ...(c.sinFiador ? {} : { codeudor: { cedula: String(siguienteCedula++), nombre: 'Fiador Ejemplo' } }) }
  await como(db, quien)('select crear_solicitud($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)', [
    id, zona, datos, tipo, c.capital ?? 300_000, c.tasa ?? 0.0003, c.plazo === undefined ? (tipo === 'solo_interes' ? null : 30) : c.plazo,
    c.frecuencia ?? 'diario', c.modalidad ?? 'consumo', c.ruta ?? `${zona}/${id}/firma.png`, 'a'.repeat(64), 'v1', c.renueva ?? null,
    c.sinFiador ? null : `${zona}/${id}/firma-codeudor.png`, c.sinFiador ? null : 'c'.repeat(64)])
  return id
}

async function aprobarYEntregar(solicitud: string) {
  await como(db, gerente)('select aprobar_solicitud($1)', [solicitud])
  const [fila] = await como(db, admin)<{ id: string }>('select entregar_credito($1) as id', [solicitud])
  return fila!.id
}

const entregar = async (zona = zona1, cambios: Cambios = {}) => aprobarYEntregar(await solicitar(gerente, zona, cambios))

/** Mueve un crédito al pasado para probar atrasos sin esperar los días. */
async function envejecer(credito: string, dias: number) {
  await db.query('update creditos set desembolso = desembolso - $2::int where id = $1', [credito, dias])
  await db.exec('alter table cuotas disable trigger fijo')
  await db.query('update cuotas set vence = vence - $2::int where credito_id = $1', [credito, dias])
  await db.exec('alter table cuotas enable trigger fijo; alter table condiciones disable trigger fijo')
  await db.query(`update condiciones set primer_pago = primer_pago - $2::int,
    dia_pago = case frecuencia when 'mensual' then extract(day from primer_pago - $2::int) end where credito_id = $1 and tipo = 'solo_interes'`, [credito, dias])
  await db.exec('alter table condiciones enable trigger fijo')
}

const situacion = async (credito: string, quien = gerente) =>
  (await como(db, quien)('select * from saldos where credito_id = $1', [credito]))[0]!

const pagar = (quien: string | null, credito: string, valor: number, id: string = randomUUID(), fecha = hoy(), mora = 0) =>
  como(db, quien)(`select registrar_pago($1, $2, $3, $4, 'efectivo', $5)`, [id, credito, valor, fecha, mora]).then(() => id)

const abonar = (quien: string, credito: string, interes: number, capital: number, id: string = randomUUID()) =>
  como(db, quien)(`select registrar_abono($1, $2, $3, $4, $5, 'efectivo')`, [id, credito, interes, capital, hoy()]).then(() => id)

const partes = async (pago: string) =>
  (await db.query('select capital, interes, mora, mora_cobrador from pagos where id = $1', [pago])).rows[0]

const saldo = async (credito: string) => Number((await situacion(credito)).saldo)

describe('cálculo', () => {
  it('la base y la aplicación calculan las mismas cuotas', async () => {
    for (const frecuencia of Object.keys(FRECUENCIAS) as Frecuencia[])
      for (const capital of [150_000, 333_333, 5_000_000])
        for (const [plazoDias, numCuotas] of [[25, 3], [30, 4], [90, 12]] as const)
          for (const tasaDiaria of [0, 0.0003, 0.1 / 30]) {
            const diaPago = frecuencia === 'mensual' ? 31 : frecuencia === 'quincenal' ? 15 : null
            const plan = crearPlan({ capital, tasaDiaria, plazoDias, numCuotas, frecuencia, primerPago: '2026-01-31', diaPago: frecuencia === 'quincenal' ? 15 : diaPago })
            const { rows } = await db.query<{ numero: number; vence: string; valor: number }>(
              `select numero, vence::text, valor from privado.plan_pagos($1, $2, $3, $4, '2026-01-31', $5, $6)`, [capital, tasaDiaria, plazoDias, frecuencia, diaPago, numCuotas])
            expect(rows).toEqual(plan.cuotas)
            const partes = await db.query<{ i: number; ok: boolean }>(
              `select sum(interes)::int as i, bool_and(interes >= 0 and capital >= 0) as ok from privado.plan_pagos($1, $2, $3, $4, '2026-01-31', $5, $6)`, [capital, tasaDiaria, plazoDias, frecuencia, diaPago, numCuotas])
            expect(partes.rows[0]).toEqual({ i: plan.interes, ok: true })
          }
  })

  it('la base y la aplicación ponen los pagos en las mismas fechas', async () => {
    const casos = [['mensual', '2026-01-30', 30], ['mensual', '2026-12-05', 5], ['quincenal', '2026-01-16', 1], ['quincenal', '2028-02-29', 15], ['quincenal', '2026-12-15', 15],
      ['semanal', '2026-12-26', null], ['diario', '2026-12-26', null]] as const
    for (const [frecuencia, primerPago, diaPago] of casos) {
      const { rows } = await db.query(`select privado.fecha_pago($1, $2, $3, n)::text as f from generate_series(1, 40) n`, [primerPago, diaPago, frecuencia])
      expect(rows).toEqual(Array.from({ length: 40 }, (_, n) => ({ f: fechaDePago({ frecuencia, primerPago, diaPago }, n + 1) })))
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
    for (const tabla of ['saldos', 'pagos', 'condiciones'])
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
      await expect(como(db, quien)(`insert into pagos (id, credito_id, capital, interes, valor, medio, fecha, fecha_caja, registrado_por) values ($1, $2, 1, 0, 1, 'efectivo', now(), now(), $3)`, [randomUUID(), credito, quien])).rejects.toThrow(/permission denied/)
    await como(db, cobrador)(`update usuarios set rol = 'gerencia' where id = $1`, [cobrador])
    expect((await db.query('select rol from usuarios where id = $1', [cobrador])).rows).toEqual([{ rol: 'cobrador' }])
  })

  it('aprobar, anular y dar descuentos es solo de gerencia', async () => {
    const credito = await entregar()
    const pago = await pagar(cobrador, credito, 1000)
    const solicitud = await solicitar()
    for (const quien of [admin, supervisor, cobrador]) {
      await expect(como(db, quien)('select aprobar_solicitud($1)', [solicitud])).rejects.toThrow('No tienes permiso')
      await expect(como(db, quien)(`select anular_pago($1, 'error')`, [pago])).rejects.toThrow('No tienes permiso')
      await expect(como(db, quien)(`select dar_descuento($1, 1000, 'buen cliente')`, [credito])).rejects.toThrow('No tienes permiso')
    }
    await expect(como(db, admin)('select entregar_credito($1)', [solicitud])).rejects.toThrow('no está aprobada')
  })

  it('el cobrador no entrega créditos, no valida, no cierra cuadres ni ve la caja ni los ingresos', async () => {
    const credito = await entregar()
    const pago = await pagar(cobrador, credito, 1000)
    await expect(como(db, cobrador)('select entregar_credito($1)', [await solicitar()])).rejects.toThrow('No tienes permiso')
    await expect(como(db, cobrador)('select validar_pagos($1)', [[pago]])).rejects.toThrow('No tienes permiso')
    expect(await como(db, cobrador)('select * from ingresos_diarios')).toEqual([])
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
    expect((await db.query('select 1 from autorizaciones where solicitud_id = $1', [id])).rows).toHaveLength(2)
  })

  it('el codeudor también firma, incluso al renovar', async () => {
    const credito = await entregar(zona1, { tasa: 0 })
    await expect(solicitar(cobrador, zona1, { renueva: credito, sinFiador: true })).rejects.toThrow('Falta la firma del codeudor')
  })

  it('una cédula repetida usa la misma ficha sin cambiarle el nombre', async () => {
    await solicitar(cobrador, zona1, { cedula: '99999', nombre: 'Nombre Original' })
    const id = await solicitar(cobrador, zona1, { cedula: '99999', nombre: 'Nombre Distinto' })
    const { rows } = await db.query(`select p.nombre, s.datos -> 'cliente' ->> 'nombre' as firmado from solicitudes s join personas p on p.id = s.persona_id where s.id = $1`, [id])
    expect(rows).toEqual([{ nombre: 'Nombre Original', firmado: 'Nombre Distinto' }])
  })

  it.each([0.2, 0.3, 1])('el negocio decide el interés: %d mensual', async (mensual) => {
    const credito = await entregar(zona1, { capital: 500_000, tasa: Number((mensual / 30).toFixed(10)), plazo: 30 })
    const { rows } = await db.query('select sum(valor)::int as total from cuotas where credito_id = $1', [credito])
    expect(rows).toEqual([{ total: 500_000 * (1 + mensual) }])
  })

  it('sin fiador solo aprueba gerencia dejando el motivo', async () => {
    const id = await solicitar(cobrador, zona1, { sinFiador: true })
    await expect(como(db, gerente)('select aprobar_solicitud($1)', [id])).rejects.toThrow('Falta el fiador')
    await como(db, gerente)(`select aprobar_solicitud($1, 'Cliente de años')`, [id])
    expect((await db.query('select motivo_sin_fiador as m from solicitudes where id = $1', [id])).rows).toEqual([{ m: 'Cliente de años' }])
  })

  it('no entrega dos veces la misma solicitud', async () => {
    const id = await solicitar()
    await aprobarYEntregar(id)
    await expect(como(db, admin)('select entregar_credito($1)', [id])).rejects.toThrow('ya se entregó')
  })

  it('avisa si el cliente ya debe en otra ruta', async () => {
    await entregar(zona2, { cedula: '77777' })
    const id = await solicitar(cobrador, zona1, { cedula: '77777' })
    expect(await como(db, gerente)('select otra_zona, es_del_cliente from solicitud_alertas where solicitud_id = $1', [id]))
      .toEqual([{ otra_zona: true, es_del_cliente: true }])
  })

  it('la huella exige autorización aparte', async () => {
    const credito = await entregar()
    const { rows } = await db.query<{ p: string }>('select persona_id as p from creditos where id = $1', [credito])
    const guardar = () => como(db, cobrador)(`select registrar_documento($1, $2, 'huella', $3, $4)`, [rows[0]!.p, credito, `${zona1}/x/huella.png`, 'b'.repeat(64)])
    await expect(guardar()).rejects.toThrow('autorizar el uso de su huella')
    await como(db, cobrador)(`select registrar_autorizacion($1, 'biometria', 'v1')`, [rows[0]!.p])
    await guardar()
  })
})

describe('tipos de crédito', () => {
  it('en cuotas, los pagos separan capital e interés y suman exacto al terminar', async () => {
    const credito = await entregar(zona1, { capital: 333_333 })
    let falta = await saldo(credito)
    while (falta > 0) {
      const valor = Math.min(47_777, falta)
      await pagar(cobrador, credito, valor)
      falta -= valor
    }
    const { rows } = await db.query('select sum(capital)::int as capital, sum(interes)::int as interes from pagos where credito_id = $1', [credito])
    expect(rows).toEqual([{ capital: 333_333, interes: Math.round(333_333 * 0.0003 * 30) }])
  })

  it('en cuotas, cada pago lleva la proporción del préstamo, como en el Excel', async () => {
    // $5.500.000 que se vuelven $8.000.000: de $30.000 son capital $20.625.
    const credito = await entregar(zona1, { capital: 5_500_000, tasa: 2_500_000 / 5_500_000 / 100, plazo: 100, frecuencia: 'semanal' })
    expect(await saldo(credito)).toBe(8_000_000)
    expect(await partes(await pagar(cobrador, credito, 30_000))).toMatchObject({ capital: 20_625, interes: 9_375 })
    expect(await partes(await pagar(cobrador, credito, 30_000))).toMatchObject({ capital: 20_625, interes: 9_375 })
  })

  it('en solo interés cada fecha cobra el interés completo y el capital no se mueve hasta que abonan', async () => {
    const credito = await entregar(zona1, { tipo: 'solo_interes', capital: 2_500_000, tasa: diariaDeMensual(0.08), frecuencia: 'mensual' })
    // Recién entregado ya muestra 2.700, como el Excel.
    expect(await situacion(credito)).toMatchObject({ saldo: 2_700_000, saldo_capital: 2_500_000, atrasado: 0 })
    await envejecer(credito, 34)
    expect(await situacion(credito)).toMatchObject({ saldo: 2_700_000, atrasado: 200_000, dias_mora: 4, llamar: true })
    // Todo es interés, no una proporción.
    expect(await partes(await pagar(cobrador, credito, 200_000))).toMatchObject({ capital: 0, interes: 200_000 })
    expect(await situacion(credito)).toMatchObject({ saldo: 2_700_000, atrasado: 0, dias_mora: 0 })
    // Abona un millón: la próxima fecha cobra sobre 1.500.
    await abonar(cobrador, credito, 0, 1_000_000)
    expect(await situacion(credito)).toMatchObject({ saldo_capital: 1_500_000, saldo_interes: 120_000, saldo: 1_620_000 })
  })

  it('en solo interés, adelantar el interés no cobra dos veces la misma fecha', async () => {
    const credito = await entregar(zona1, { tipo: 'solo_interes', capital: 1_000_000, tasa: diariaDeMensual(0.1), frecuencia: 'mensual' })
    await abonar(cobrador, credito, 100_000, 400_000)
    expect(await situacion(credito)).toMatchObject({ saldo_capital: 600_000, saldo_interes: 60_000 })
    await envejecer(credito, 30)
    // Hoy toca la fecha que ya pagó: no hay nada por cobrar.
    const { rows } = await db.query<{ p: number }>('select privado.por_cobrar($1, $2)::int as p', [credito, hoy()])
    expect(rows).toEqual([{ p: 0 }])
  })

  it('dos meses sin pagar deben dos intereses, y se puede cerrar pagando capital e interés', async () => {
    const credito = await entregar(zona1, { tipo: 'solo_interes', capital: 1_000_000, tasa: diariaDeMensual(0.1), frecuencia: 'semanal' })
    await envejecer(credito, 14)
    // Semanas de $23.333: vencieron la de hace 7 días y la de hoy.
    expect(await situacion(credito)).toMatchObject({ saldo_interes: 46_666, atrasado: 23_333, dias_mora: 7 })
    await expect(abonar(cobrador, credito, 0, 1_000_000)).rejects.toThrow('falta el interés')
    await expect(abonar(cobrador, credito, 0, 1_000_001)).rejects.toThrow('supera el capital')
    await expect(abonar(cobrador, credito, 900_000, 0)).rejects.toThrow('mucho más')
    await abonar(cobrador, credito, 46_666, 1_000_000)
    expect(await saldo(credito)).toBe(0)
  })

  it('un abono reenviado no se duplica y no se usa en préstamos por cuotas', async () => {
    const credito = await entregar(zona1, { tipo: 'solo_interes', capital: 1_000_000, frecuencia: 'mensual' })
    const id = await abonar(cobrador, credito, 0, 50_000)
    await abonar(cobrador, credito, 0, 50_000, id)
    expect(await situacion(credito)).toMatchObject({ saldo_capital: 950_000 })
    await expect(abonar(cobrador, credito, 1, 50_000, id)).rejects.toThrow('otros datos')
    await expect(abonar(cobrador, await entregar(), 0, 1000)).rejects.toThrow('por cuotas')
    await expect(abonar(otroCobrador, credito, 0, 1000)).rejects.toThrow('No tienes permiso')
  })

  it('guarda los días de pago acordados y arranca en el siguiente si el primero ya pasó', async () => {
    const pedir = async (primer: string, dia: number | null, frecuencia = 'quincenal') => {
      const id = randomUUID()
      await como(db, cobrador)('select crear_solicitud($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, null, $13, $14, $15, $16, $17)', [
        id, zona1, { cliente: { cedula: String(siguienteCedula++), nombre: 'Cliente' }, codeudor: { cedula: String(siguienteCedula++), nombre: 'Fiador' } },
        'cuotas', 500_000, diariaDeMensual(0.2), 60, frecuencia, 'consumo', `${zona1}/${id}/f.png`, 'a'.repeat(64), 'v1', `${zona1}/${id}/c.png`, 'c'.repeat(64), primer, dia, 4])
      return id
    }
    const fechas = Array.from({ length: 70 }, (_, i) => sumarDias(hoy(), i + 1)).filter((f) => ['05', '20'].includes(f.slice(8)))
    const credito = await aprobarYEntregar(await pedir(fechas[1]!, 5))
    const { rows } = await db.query('select vence::text from cuotas where credito_id = $1 order by numero', [credito])
    expect(rows).toEqual(fechas.slice(1, 5).map((vence) => ({ vence })).concat(rows.slice(fechas.slice(1, 5).length) as { vence: string }[]))
    expect(rows).toHaveLength(4)
    await expect(pedir(fechas[1]!, 6)).rejects.toThrow('no cae en el día de pago')
    await expect(pedir(fechas[1]!, null)).rejects.toThrow('no cae en el día de pago')
    const tarde = await pedir(fechas[0]!, 5)
    const { rows: f } = await db.query<{ p: string }>(`select (privado.fechas_de(s, $2)).primero::text as p from solicitudes s where id = $1`, [tarde, fechas[0]])
    expect(f).toEqual([{ p: fechas[1] }])
  })
})

describe('renovación y acuerdos', () => {
  it('entrega el monto nuevo menos el saldo y deja pagado el anterior', async () => {
    const viejo = await entregar(zona1, { capital: 500_000, tasa: 0 })
    await pagar(cobrador, viejo, 172_000)
    const nuevo = await entregar(zona1, { capital: 500_000, renueva: viejo })
    expect(await saldo(viejo)).toBe(0)
    expect((await db.query('select entregado, renueva_id from creditos where id = $1', [nuevo])).rows).toEqual([{ entregado: 172_000, renueva_id: viejo }])
    const { rows } = await db.query<{ id: string }>(`select id from pagos where credito_id = $1 and medio = 'efectivo'`, [viejo])
    await expect(como(db, gerente)(`select anular_pago($1, 'error')`, [rows[0]!.id])).rejects.toThrow('ya se renovó')
  })

  it('no renueva si el saldo no ha bajado del monto prestado, y no deja nada a medias', async () => {
    const viejo = await entregar()
    const antes = await saldo(viejo)
    await expect(entregar(zona1, { capital: 900_000, renueva: viejo })).rejects.toThrow('saldo es menor')
    expect(await saldo(viejo)).toBe(antes)
  })

  it('el acuerdo de pago reparte el saldo sin interés y no entrega dinero', async () => {
    const viejo = await entregar()
    const deuda = await saldo(viejo)
    const acuerdo = await entregar(zona1, { tipo: 'acuerdo', tasa: 0, capital: deuda, plazo: 60, frecuencia: 'semanal', renueva: viejo })
    expect(await situacion(acuerdo)).toMatchObject({ saldo: deuda, saldo_interes: 0 })
    expect((await db.query('select entregado from creditos where id = $1', [acuerdo])).rows).toEqual([{ entregado: 0 }])
    await expect(solicitar(gerente, zona1, { tipo: 'acuerdo', tasa: 0.001, renueva: acuerdo })).rejects.toThrow()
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
    await como(db, gerente)(`select anular_pago($1, 'Valor equivocado')`, [id])
    expect(await saldo(credito)).toBe(antes)
    expect((await db.query('select motivo from pago_anulaciones where pago_id = $1', [id])).rows).toEqual([{ motivo: 'Valor equivocado' }])
    await expect(db.query('delete from pagos where id = $1', [id])).rejects.toThrow('no se modifican')
    await expect(db.query('update pagos set valor = 1 where id = $1', [id])).rejects.toThrow('no se modifican')
  })

  it('el cuadre calcula el descuadre y cierra el día', async () => {
    const credito = await entregar(zona2)
    const pago = await pagar(otroCobrador, credito, 50_000)
    const { rows } = await db.query<{ e: number }>(`select sum(entregado)::int as e from creditos where zona_id = $1`, [zona2])
    const cerrar = () => como(db, admin)<{ d: number }>('select cerrar_cuadre($1, $2, 45000, 3000, 0) as d', [zona2, hoy()])
    await expect(cerrar()).rejects.toThrow('1 pagos por validar')
    await como(db, admin)('select validar_pagos($1)', [[pago]])
    const [r] = await cerrar()
    expect(Number(r!.d)).toBe(45_000 + 3_000 + rows[0]!.e - 50_000)
    // Un pago tomado hoy sin señal llega después del cierre: entra al cuadre de mañana.
    const tarde = await pagar(otroCobrador, credito, 1000)
    const { rows: caja } = await db.query('select fecha::text, fecha_caja::text from pagos where id = $1', [tarde])
    expect(caja).toEqual([{ fecha: hoy(), fecha_caja: sumarDias(hoy(), 1) }])
    expect((await db.query('select recaudo_efectivo::int as r from cuadres where zona_id = $1', [zona2])).rows).toEqual([{ r: 50_000 }])
    await expect(como(db, gerente)(`select anular_pago($1, 'tarde')`, [pago])).rejects.toThrow('ya se cerró')
  })

  it('la mora viene apagada; al activarla se reparte y no pasa del tope legal', async () => {
    const credito = await entregar(zona1, { capital: 3_000_000 })
    await envejecer(credito, 21)
    const s = await situacion(credito)
    expect(s).toMatchObject({ dias_mora: 20, llamar: true })
    await expect(pagar(cobrador, credito, 100_000, randomUUID(), hoy(), 1)).rejects.toThrow('mora está desactivado')
    await como(db, admin)('update ajustes set mora_activa = true')
    expect((await db.query('select mora_activa from ajustes')).rows).toEqual([{ mora_activa: false }])
    await como(db, gerente)('update ajustes set mora_activa = true')
    const maxima = Math.floor(Number(s.atrasado) * (1.2927 ** (20 / 365) - 1))
    await expect(pagar(cobrador, credito, 100_000, randomUUID(), hoy(), maxima + 1)).rejects.toThrow('mora máxima legal')
    const pago = await pagar(cobrador, credito, 100_000, randomUUID(), hoy(), maxima)
    expect(await partes(pago)).toMatchObject({ mora: maxima, mora_cobrador: Math.floor(maxima / 2) })
    expect(await saldo(credito)).toBe(Number(s.saldo) - 100_000 + maxima)
  })

  it('un descuento baja la deuda sin contar como dinero recibido', async () => {
    const ingresos = () => como(db, gerente)('select * from ingresos_diarios order by zona_id')
    const credito = await entregar()
    const antes = await ingresos()
    const deuda = await saldo(credito)
    await como(db, gerente)(`select dar_descuento($1, 5000, 'Buen cliente')`, [credito])
    expect(await saldo(credito)).toBe(deuda - 5000)
    expect(await ingresos()).toEqual(antes)
  })

  it('el resumen por ruta separa lo cobrado en capital e interés, y aparte lo cancelado con renovaciones', async () => {
    const zona = randomUUID()
    await db.query(`insert into zonas (id, nombre) values ($1, 'Zona del resumen')`, [zona])
    const cuotas = await entregar(zona, { capital: 1_000_000, tasa: diariaDeMensual(0.2), frecuencia: 'semanal' })
    const interes = await entregar(zona, { tipo: 'solo_interes', capital: 2_000_000, tasa: diariaDeMensual(0.1), frecuencia: 'mensual' })
    await pagar(gerente, cuotas, 300_000)
    const errado = await pagar(gerente, cuotas, 120_000)
    await como(db, gerente)(`select anular_pago($1, 'Error al escribir')`, [errado])
    await abonar(gerente, interes, 200_000, 500_000)
    const ver = async (quien = gerente, desde = hoy(), hasta = hoy()) =>
      (await como(db, quien)<Record<string, unknown>>('select * from resumen_rutas($1, $2)', [desde, hasta])).filter((r) => r.zona_id === zona)
    expect(await ver()).toEqual([expect.objectContaining({ cobrado: 1_000_000, capital: 750_000, interes: 250_000, pagos: 2, prestamos: 2, prestado: 3_000_000, entregado: 3_000_000 })])
    expect(await ver(admin)).toHaveLength(1)
    await expect(ver(cobrador)).rejects.toThrow('No tienes permiso')

    // Renueva: el saldo de 900 no es plata que entró.
    const nuevo = await entregar(zona, { capital: 1_000_000, tasa: 0, renueva: cuotas })
    expect(await ver()).toEqual([expect.objectContaining({ cobrado: 1_000_000, interes: 250_000, renovado_capital: 750_000, renovado_interes: 150_000, prestamos: 3, entregado: 3_100_000 })])
    // En los próximos 32 días: las cuotas del préstamo nuevo y el interés del otro sobre el millón y medio que quedó.
    const futuro = await ver(gerente, sumarDias(hoy(), 1), sumarDias(hoy(), 32))
    const suma = (k: string) => futuro.reduce((t, f) => t + Number(f[k]), 0)
    const { rows } = await db.query<{ v: number }>('select sum(valor)::int as v from cuotas where credito_id = $1 and vence <= $2', [nuevo, sumarDias(hoy(), 32)])
    // El interés de la próxima fecha ya lo adelantó: se espera por el valor que tenía.
    expect(suma('esperado')).toBe(rows[0]!.v + 200_000)
    expect(suma('esperado_interes')).toBe(200_000)
  })

  it('la cartera en recuperación queda marcada para totalizarse aparte', async () => {
    const credito = await entregar()
    await como(db, gerente)('select marcar_recuperacion($1, true)', [credito])
    expect(await situacion(credito)).toMatchObject({ en_recuperacion: true })
  })

  it('el historial con solo el resumen acepta datos incompletos y no suma en los saldos', async () => {
    const antes = (await como(db, gerente)('select * from saldos')).length
    await db.query(`insert into creditos_historicos (codigo, nombre_original, fuente) values ('123', 'Cliente Viejo', 'prueba'), ('123', 'Otro Viejo', 'prueba')`)
    expect(await como(db, admin)('select * from creditos_historicos')).toHaveLength(2)
    expect(await como(db, cobrador)('select * from creditos_historicos')).toEqual([])
    expect(await como(db, gerente)('select * from saldos')).toHaveLength(antes)
  })

  it('gerencia y administración no ven ni hacen nada sin el doble factor', async () => {
    const solicitud = await solicitar()
    for (const jefe of [gerente, admin]) {
      expect(await como(db, jefe, 'aal1')('select * from creditos')).toEqual([])
      // Su propia fila sí: así la pantalla sabe que debe pedir el código.
      expect(await como(db, jefe, 'aal1')('select id from usuarios')).toEqual([{ id: jefe }])
    }
    await expect(como(db, gerente, 'aal1')('select aprobar_solicitud($1)', [solicitud])).rejects.toThrow('No tienes permiso')
    expect((await como(db, cobrador, 'aal1')('select id from solicitudes where id = $1', [solicitud]))).toHaveLength(1)
  })

  it('el tablero trae solo lo de las zonas de cada uno y lo que toca cobrar hoy', async () => {
    const cuotas = await entregar(zona1, { capital: 300_000, tasa: 0 })
    const interes = await entregar(zona1, { tipo: 'solo_interes', capital: 1_000_000, tasa: 0.0005, frecuencia: 'semanal' })
    await envejecer(cuotas, 2)
    await envejecer(interes, 15)
    const pago = await pagar(cobrador, cuotas, 5_000)
    type Tablero = { zonas: { id: string }[]; creditos: Record<string, unknown>[]; solicitudes: { zonaId: string }[] }
    const ver = async (quien: string) => (await como(db, quien)<{ t: Tablero }>('select tablero() as t'))[0]!.t
    const mio = await ver(cobrador)
    // Dos cuotas de $10.000, una de ayer y otra de hoy, menos lo pagado.
    expect(mio.creditos.find((c) => c.id === cuotas)).toMatchObject({ atrasado: 5_000, porCobrar: 15_000, pagadoHoy: 5_000, cuotas: 30, saldo: 295_000 })
    // Dos cortes de siete días.
    expect(mio.creditos.find((c) => c.id === interes)).toMatchObject({ porCobrar: 7_000, valorCuota: 3_500, termina: null, saldo: 1_007_000, saldoInteres: 7_000, atrasado: 7_000 })
    expect(mio.zonas).toEqual([expect.objectContaining({ id: zona1 })])
    const otro = await ver(otroCobrador)
    expect(otro.creditos.every((c) => c.zonaId === zona2) && otro.solicitudes.every((s) => s.zonaId === zona2)).toBe(true)

    const abierto = () => como(db, admin)<{ sin_validar: number }>('select sin_validar from dias_abiertos where zona_id = $1 and fecha = $2', [zona1, hoy()])
    const antes = (await abierto())[0]!.sin_validar
    await como(db, admin)('select validar_pagos(array[$1]::uuid[])', [pago])
    expect((await abierto())[0]!.sin_validar).toBe(antes - 1)
  })

  it('solo gerencia da acceso, y únicamente a cuentas confirmadas', async () => {
    const nuevo = randomUUID()
    await db.query(`insert into auth.users values ($1, 'nuevo@ejemplo.test', null)`, [nuevo])
    const dar = (quien: string, correo = 'Nuevo@ejemplo.test', rol = 'cobrador') =>
      como(db, quien)('select dar_acceso($1, $2, $3, true, array[$4]::uuid[])', [correo, 'Persona Nueva', rol, zona2])
    await expect(dar(gerente)).rejects.toThrow('No hay una cuenta confirmada')
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [nuevo])
    await expect(dar(admin)).rejects.toThrow('No tienes permiso')
    await expect(como(db, admin)('select * from accesos()')).rejects.toThrow('No tienes permiso')
    await dar(gerente)
    expect(await como(db, nuevo)('select id from zonas')).toEqual([{ id: zona2 }])
    await expect(dar(gerente, `${gerente}@ejemplo.test`)).rejects.toThrow('No puedes quitarte')
  })

  it('todo cambio queda en la auditoría con su responsable, y no se puede borrar', async () => {
    const pago = await pagar(cobrador, await entregar(), 1000)
    const filas = await como(db, gerente)(`select usuario_id, accion from auditoria where tabla = 'pagos' and despues ->> 'id' = $1`, [pago])
    expect(filas).toEqual([{ usuario_id: cobrador, accion: 'insert' }])
    await expect(db.query('delete from auditoria')).rejects.toThrow('no se modifican')
    await expect(db.query('truncate auditoria')).rejects.toThrow('no se modifican')
  })
})
