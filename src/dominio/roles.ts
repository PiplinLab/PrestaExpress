import type { Rol } from '../datos/tipos'

export const ROLES: Record<Rol, string> = {
  gerencia: 'Gerencia',
  administracion: 'Administración',
  supervisor: 'Supervisor',
  cobrador: 'Cobrador',
}

/** Solo para decidir qué se muestra. El permiso de verdad lo revisa la base. */
export const esOficina = (rol: Rol) => rol === 'gerencia' || rol === 'administracion'
