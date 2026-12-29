import type { DatosPersona, Solicitud } from '../datos/tipos'
import { calcular, cuandoPaga, mensualDe } from '../dominio/credito'
import { pesos } from '../dominio/dinero'
import { fechaCorta, type Fecha } from '../dominio/fechas'
import { CORTO, LARGO, type CampoFormato } from '../dominio/formato'
import { Logo } from './Logo'

const ANCHOS: Record<number, string> = {
  3: 'col-span-12 sm:col-span-3', 4: 'col-span-12 sm:col-span-4', 5: 'col-span-12 sm:col-span-5', 7: 'col-span-12 sm:col-span-7',
  8: 'col-span-12 sm:col-span-8', 12: 'col-span-12',
}

type Hoja = Pick<Solicitud, 'tipo' | 'capital' | 'tasaDiaria' | 'plazoDias' | 'frecuencia' | 'primerPago' | 'diaPago' | 'numCuotas' | 'renuevaId'> & {
  fecha: Fecha
  ruta: string
  datos: { cliente?: DatosPersona; codeudor?: DatosPersona }
  /** Direcciones de las imágenes. La segunda es la del codeudor. */
  firmas: string[]
}

/** La solicitud como la hoja de papel, ya llena. Se ve en pantalla y se puede imprimir. */
export function Papel({ hoja: h }: { hoja: Hoja }) {
  const formato = h.renuevaId ? CORTO : LARGO
  return (
    <article className="border-2 border-tinta bg-white p-4 md:p-6" aria-label="Solicitud de crédito">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Logo className="text-4xl" />
          <p className="mt-1 font-bold">Servicio rápido y seguro</p>
        </div>
        <div className="text-right">
          <p className="text-xl font-extrabold">Solicitud de crédito</p>
          <p className="mt-1 rounded-md border-2 border-tinta px-4 py-1 text-3xl font-extrabold">{pesos(h.capital)}</p>
          <p className="mt-1 font-bold">{h.tipo === 'acuerdo' ? 'Acuerdo de pago' : h.renuevaId ? 'Renovación' : 'Nuevo'}</p>
        </div>
      </header>
      <p className="mt-3 flex flex-wrap justify-between gap-x-6 border-2 border-tinta px-3 py-1"><span>Ruta: <strong>{h.ruta}</strong></span><span>Fecha: <strong>{fechaCorta(h.fecha)}</strong></span></p>
      <Persona titulo="Datos del solicitante" campos={formato.deudor} datos={h.datos.cliente} />
      <Persona titulo="Datos del codeudor" campos={formato.codeudor} datos={h.datos.codeudor} />
      <h3 className="mt-4 font-extrabold uppercase">El préstamo</h3>
      <EnPalabras {...h} />
      {h.firmas.length > 0 && (
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {h.firmas.map((src, i) => {
            const quien = i === 0 ? 'solicitante' : 'codeudor'
            return (
              <figure key={src}>
                <img src={src} alt={`Firma del ${quien}`} className="h-28 w-full border-b-2 border-tinta object-contain" />
                <figcaption><strong>Firma del {quien}</strong>. C.C. {(i === 0 ? h.datos.cliente : h.datos.codeudor)?.cedula}</figcaption>
              </figure>
            )
          })}
        </div>
      )}
    </article>
  )
}

function Persona({ titulo, campos, datos }: { titulo: string; campos: CampoFormato[]; datos?: DatosPersona }) {
  if (!datos) return null
  return (
    <section>
      <h3 className="mt-4 mb-1 font-extrabold uppercase">{titulo}</h3>
      <dl className="grid grid-cols-12 gap-x-4">
        {campos.map((c) => (
          <div key={c.clave} className={`flex min-h-8 items-end gap-1.5 border-b border-tinta ${ANCHOS[c.ancho]}`}>
            <dt className="text-sm whitespace-nowrap">{c.etiqueta}:</dt>
            <dd className="font-bold">{datos[c.clave]}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Lo que se acordó, dicho como se le explica al cliente. */
export function EnPalabras(c: Omit<Hoja, 'fecha' | 'ruta' | 'datos' | 'firmas' | 'renuevaId'>) {
  const { cuota, plan } = calcular(c)
  const desde = c.primerPago && <>, desde el <strong>{fechaCorta(c.primerPago)}</strong></>
  const dias = <strong>{cuandoPaga(c).toLowerCase()}</strong>
  if (!plan)
    return <p>Paga <strong>{pesos(cuota)}</strong> de interés, {dias}{desde}. Es el {mensualDe(c.tasaDiaria)} % al mes sobre {pesos(c.capital)}. Lo prestado baja cuando abone.</p>
  const n = plan.cuotas.length
  const ultima = plan.cuotas.at(-1)!
  return (
    <p>
      Paga <strong>{n} {n === 1 ? 'cuota' : 'cuotas'} de {pesos(cuota)}</strong>, {dias}{desde}, y termina el {fechaCorta(ultima.vence)}.
      {ultima.valor !== cuota && ` La última es de ${pesos(ultima.valor)}.`} En total paga <strong>{pesos(plan.total)}</strong>
      {plan.interes > 0 ? <>: {pesos(c.capital)} que se le prestan y {pesos(plan.interes)} de interés, al {mensualDe(c.tasaDiaria)} % al mes.</> : ', sin interés nuevo.'}
    </p>
  )
}
