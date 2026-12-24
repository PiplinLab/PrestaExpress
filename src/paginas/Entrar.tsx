import { useState, type FormEvent, type ReactNode } from 'react'
import { salir, useSesion } from '../datos/sesion'
import { pedir, supabase, textoDe } from '../datos/supabase'
import { Aviso, Campo, Cargando, ErrorDeCarga } from '../ui/piezas'

/** Lo que se ve mientras la persona no ha terminado de entrar. */
export function Entrar() {
  const { estado, revisar } = useSesion()
  if (estado.paso === 'cargando') return <Cargando />
  if (estado.paso === 'error') return <ErrorDeCarga mensaje={estado.mensaje} reintentar={revisar} />
  if (estado.paso === 'fuera') return <Hoja titulo="Entrar"><Clave /></Hoja>
  if (estado.paso === 'codigo')
    return estado.factor
      ? <Hoja titulo="Código de seguridad" volver><Codigo factor={estado.factor} /></Hoja>
      : <Hoja titulo="Protege tu cuenta" volver><Configurar /></Hoja>
  return <Hoja titulo="Todavía no tienes acceso" volver><p>Pídele a gerencia que active tu usuario y tu zona.</p><button className="boton-principal mt-4" onClick={revisar}>Ya me lo activaron</button></Hoja>
}

function Hoja({ titulo, volver, children }: { titulo: string; volver?: boolean; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-4">
      <p className="mb-5 text-3xl font-bold tracking-tight">Presta<span className="text-marca-2">Express</span></p>
      <section className="panel p-6">
        <h1 className="mb-4 text-xl font-bold">{titulo}</h1>
        {children}
      </section>
      {volver && <button className="boton mt-3 self-start" onClick={() => void salir()}>Entrar con otra cuenta</button>}
    </main>
  )
}

/** Un envío a la vez, con su mensaje de error. Al terminar bien, la sesión cambia de pantalla sola. */
function useEnvio() {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const enviar = async (accion: () => Promise<unknown>) => {
    setOcupado(true)
    setError('')
    try {
      await accion()
    } catch (e) {
      setError(textoDe(e))
      setOcupado(false)
    }
  }
  return { ocupado, error, setError, setOcupado, enviar }
}

function Clave() {
  const { ocupado, error, setError, setOcupado, enviar } = useEnvio()
  const entrar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const datos = new FormData(e.currentTarget)
    void enviar(async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: String(datos.get('correo')).trim(), password: String(datos.get('clave')) })
      if (!error) return
      if (error.code !== 'invalid_credentials' && error.code !== 'email_not_confirmed') await pedir(Promise.resolve({ data: null, error }))
      setError('El correo o la clave no son correctos.')
      setOcupado(false)
    })
  }
  return (
    <form onSubmit={entrar} className="space-y-4">
      <Campo etiqueta="Correo"><input name="correo" type="email" autoComplete="username" required autoFocus className="campo" /></Campo>
      <Campo etiqueta="Clave"><input name="clave" type="password" autoComplete="current-password" required className="campo" /></Campo>
      {error && <Aviso>{error}</Aviso>}
      <button className="boton-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : 'Entrar'}</button>
      <p className="text-sm text-suave">Si olvidaste la clave, pídele a gerencia que la cambie.</p>
    </form>
  )
}

function Codigo({ factor }: { factor: string }) {
  const { revisar } = useSesion()
  const { ocupado, error, setError, setOcupado, enviar } = useEnvio()
  const [codigo, setCodigo] = useState('')
  const verificar = (e: FormEvent) => {
    e.preventDefault()
    void enviar(async () => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor, code: codigo })
      if (!error) return revisar()
      if (error.code !== 'mfa_verification_failed') await pedir(Promise.resolve({ data: null, error }))
      setError('El código no es correcto o ya venció. Escribe el que se ve ahora.')
      setOcupado(false)
    })
  }
  return (
    <form onSubmit={verificar} className="space-y-4">
      <Campo etiqueta="Código de 6 números" ayuda="Está en la aplicación de códigos de tu celular.">
        <input className="campo text-center text-2xl font-bold tracking-widest" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus
          value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
      </Campo>
      {error && <Aviso>{error}</Aviso>}
      <button className="boton-principal w-full" disabled={ocupado || codigo.length !== 6}>Confirmar</button>
    </form>
  )
}

function Configurar() {
  const { ocupado, error, setOcupado, enviar } = useEnvio()
  const [factor, setFactor] = useState<{ id: string; qr: string; secreto: string } | null>(null)
  const empezar = () =>
    enviar(async () => {
      // Un intento anterior que no se terminó estorba para crear el nuevo.
      const { all } = await pedir(supabase.auth.mfa.listFactors())
      for (const f of all) if (f.status === 'unverified') await pedir(supabase.auth.mfa.unenroll({ factorId: f.id }))
      const f = await pedir(supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'PrestaExpress' }))
      setFactor({ id: f.id, qr: f.totp.qr_code, secreto: f.totp.secret })
      setOcupado(false)
    })

  if (!factor)
    return (
      <>
        <p>Tu usuario puede aprobar créditos y mover dinero, así que necesita un código además de la clave.</p>
        <p className="mt-3">Instala en tu celular Google Authenticator o Microsoft Authenticator y continúa.</p>
        {error && <Aviso>{error}</Aviso>}
        <button className="boton-principal mt-5 w-full" onClick={empezar} disabled={ocupado}>Ya la tengo, continuar</button>
      </>
    )
  return (
    <>
      <p>Abre la aplicación, agrega una cuenta y escanea este cuadro.</p>
      <img src={factor.qr} alt="Código QR para la aplicación de códigos" className="mx-auto my-4 size-52 bg-white" />
      <details className="mb-4 text-sm text-suave">
        <summary className="min-h-8 cursor-pointer">No puedo escanear</summary>
        Escribe esta clave en la aplicación: <code className="font-semibold break-all text-tinta">{factor.secreto}</code>
      </details>
      <Codigo factor={factor.id} />
    </>
  )
}
