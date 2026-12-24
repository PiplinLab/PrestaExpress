import { FilePlus2, HandCoins, House, Users, WalletCards } from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

const enlaces = [
  { a: '/', nombre: 'Inicio', Icono: House },
  { a: '/cobros', nombre: 'Cobros', Icono: HandCoins },
  { a: '/prestamos', nombre: 'Préstamos', Icono: WalletCards },
  { a: '/clientes', nombre: 'Clientes', Icono: Users },
  { a: '/solicitud', nombre: 'Solicitud', Icono: FilePlus2 },
]

export function Marco() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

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
              `flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium lg:min-h-11 lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-base ${
                isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:text-white'
              }`
            }
          >
            <Icono size={20} aria-hidden />
            {nombre}
          </NavLink>
        ))}
      </nav>
      <p className="no-imprimir bg-ojo-fondo px-4 py-2 text-sm text-ojo md:px-8">
        Versión de prueba con datos inventados. Lo que registres se borra al recargar la página.
      </p>
      <main className="mx-auto max-w-6xl px-4 py-6 md:px-8">
        <Outlet />
      </main>
    </div>
  )
}
