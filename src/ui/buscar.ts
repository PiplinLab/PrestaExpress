const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Busca sin importar tildes ni mayúsculas, y por partes en cualquier orden. */
export const coincide = (busqueda: string, ...textos: (string | number)[]) => {
  const donde = plano(textos.join(' '))
  return plano(busqueda).split(/\s+/).every((parte) => donde.includes(parte))
}
