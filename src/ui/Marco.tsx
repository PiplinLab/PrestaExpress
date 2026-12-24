import { ClipboardList, HandCoins, House, LogOut, Scale, Settings, Users, WalletCards } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { salir, useUsuario } from '../datos/sesion'
import { esOficina, ROLES } from '../dominio/roles'
import { SinEnviar } from './SinEnviar'

const PRUEBAS = import.meta.env.VITE_PRODUCCION !== 'si'

export function Marco() {
  const { pathname } = useLocation()
  const usuario = useUsuario()
  const [faltaEnviar, setFaltaEnviar] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  const enlaces = [
    { a: '/', nombre: 'Inicio', Icono: House },
    { a: '/cobros', nombre: 'Cobros', Icono: HandCoins },
    { a: '/prestamos', nombre: 'Préstamos', Icono: WalletCards },
    { a: '/clientes', nombre: 'Clientes', Icono: Users },
    { a: '/solicitudes', nombre: 'Solicitudes', Icono: ClipboardList },
    ...(esOficina(usuario.rol) ? [{ a: '/cuadre', nombre: 'Cuadre', Icono: Scale }] : []),
  ]

  return (
    <div className="min-h-dvh pb-20 lg:pb-0 lg:pl-56 print:p-0">
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-10 flex bg-marca text-white lg:inset-y-0 lg:right-auto lg:w-56 lg:flex-col lg:gap-1 lg:p-3"
      >
        <p className="hidden px-3 pt-3 pb-6 text-xl font-bold tracking-tight lg:block">
          Presta<span className="text-sol">Express</span>
        </p>
        {enlaces.map(({ a, nombre, Icono }) => (
          <NavLink
            key={a}
            to={a}
            end={a === '/'}
            className={({ isActive }) =>
              `flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium md:text-xs lg:min-h-11 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-base ${
                isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:text-white'
              }`
            }
          >
            <Icono size={20} aria-hidden />
            {nombre}
          </NavLink>
        ))}
      </nav>
      {PRUEBAS && (
        <p className="no-imprimir bg-ojo-fondo px-4 py-2 text-sm text-ojo md:px-8">Base de pruebas. No registres clientes reales.</p>
      )}
      <div className="no-imprimir mx-auto flex max-w-6xl items-center justify-end gap-1 px-4 pt-3 md:px-8">
        <Link to="/cuenta" className="mr-auto flex min-h-11 items-center gap-2 rounded-lg underline-offset-4 hover:underline lg:mr-3">
          <span className="font-semibold">{usuario.nombre}</span>
          <span className="text-suave">{ROLES[usuario.rol]}</span>
        </Link>
        {usuario.rol === 'gerencia' && <Link to="/ajustes" className="boton px-3 hover:bg-linea"><Settings size={18} aria-hidden /> Ajustes</Link>}
        <button className="boton px-3 hover:bg-linea" onClick={() => void salir(usuario.id).then((bien) => setFaltaEnviar(!bien))}><LogOut size={18} aria-hidden /> Salir</button>
      </div>
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-6 md:px-8">
        <SinEnviar avisar={faltaEnviar} />
        <Outlet />
      </main>
    </div>
  )
}
