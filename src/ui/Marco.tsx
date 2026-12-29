import { Calculator, ClipboardList, HandCoins, House, LogOut, Menu, NotebookPen, Scale, Settings, Users, WalletCards, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Toaster } from 'sonner'
import { salir, useUsuario } from '../datos/sesion'
import { esOficina, ROLES } from '../dominio/roles'
import { Logo } from './Logo'
import { SinEnviar } from './SinEnviar'

const PRUEBAS = import.meta.env.VITE_PRODUCCION !== 'si'

export function Marco() {
  const { pathname } = useLocation()
  const usuario = useUsuario()
  const [faltaEnviar, setFaltaEnviar] = useState(false)
  const [abierto, setAbierto] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
    setAbierto(false)
  }, [pathname])

  const oficina = esOficina(usuario.rol)
  // En el celular se ven los cuatro primeros; los demás están en «Más».
  const enlaces = [
    { a: '/', nombre: 'Inicio', Icono: House },
    ...(oficina ? [{ a: '/anotar', nombre: 'Anotar pagos', Icono: NotebookPen }] : []),
    { a: '/cobros', nombre: 'Cobrar hoy', Icono: HandCoins },
    ...(oficina ? [{ a: '/cuentas', nombre: 'Cuentas', Icono: Calculator }] : []),
    { a: '/prestamos', nombre: 'Préstamos', Icono: WalletCards },
    { a: '/solicitudes', nombre: 'Solicitudes', Icono: ClipboardList },
    { a: '/clientes', nombre: 'Clientes', Icono: Users },
    ...(oficina ? [{ a: '/cuadre', nombre: 'Cuadre', Icono: Scale }] : []),
    ...(usuario.rol === 'gerencia' ? [{ a: '/ajustes', nombre: 'Ajustes', Icono: Settings }] : []),
  ]
  const irse = () => void salir(usuario.id).then((bien) => setFaltaEnviar(!bien))
  const clase = (activo: boolean) =>
    `flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-center text-xs leading-tight font-bold lg:min-h-12 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-md lg:px-3 lg:text-lg lg:text-left ${
      activo ? 'bg-sol text-tinta' : 'text-white hover:bg-marca-2'
    }`

  return (
    <div className="min-h-dvh pb-20 lg:pb-0 lg:pl-60 print:p-0">
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-20 bg-marca text-white lg:inset-y-0 lg:right-auto lg:flex lg:w-60 lg:flex-col lg:p-3">
        <div className="hidden px-3 pt-3 pb-7 lg:block"><Logo className="text-3xl" /></div>
        {abierto && (
          <div className="grid grid-cols-2 gap-1 border-b border-marca-2 p-3 lg:hidden">
            {enlaces.slice(4).map(({ a, nombre, Icono }) => (
              <NavLink key={a} to={a} className={({ isActive }) => `flex min-h-13 items-center gap-3 rounded-md px-3 text-lg font-bold ${isActive ? 'bg-sol text-tinta' : 'bg-marca-2'}`}>
                <Icono size={22} aria-hidden /> {nombre}
              </NavLink>
            ))}
          </div>
        )}
        <div className="flex lg:flex-col lg:gap-1">
          {enlaces.map(({ a, nombre, Icono }, i) => (
            <NavLink key={a} to={a} end={a === '/'} className={({ isActive }) => `${clase(isActive)} ${i > 3 ? 'max-lg:hidden' : ''}`}>
              <Icono size={24} aria-hidden /> {nombre}
            </NavLink>
          ))}
          <button className={`${clase(false)} lg:hidden!`} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
            {abierto ? <X size={24} aria-hidden /> : <Menu size={24} aria-hidden />} Más
          </button>
        </div>
      </nav>
      {PRUEBAS && (
        <p className="no-imprimir bg-ojo-fondo px-4 py-1.5 text-sm font-bold text-ojo md:px-8">Es de prueba. No anotes clientes de verdad.</p>
      )}
      <div className="no-imprimir mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 pt-3 md:px-8">
        <Link to="/cuenta" className="flex min-h-11 flex-wrap items-center gap-x-2 underline-offset-4 hover:underline">
          <span className="font-bold">{usuario.nombre}</span>
          <span className="text-suave">{ROLES[usuario.rol]}</span>
        </Link>
        <button className="boton px-3 hover:bg-linea" onClick={irse}><LogOut size={20} aria-hidden /> Salir</button>
      </div>
      <main className="mx-auto max-w-6xl px-4 pt-3 pb-8 md:px-8">
        <SinEnviar avisar={faltaEnviar} />
        <Outlet />
      </main>
      <Toaster position="top-center" toastOptions={{ style: { background: 'var(--color-bien)', color: '#fff', border: 0, fontFamily: 'inherit', fontSize: '1.05rem', fontWeight: 600 } }} />
    </div>
  )
}
