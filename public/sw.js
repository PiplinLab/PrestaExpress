// Guarda la aplicación en la tablet para que abra sin internet. Los datos de clientes no pasan por aquí.
const CACHE = 'aplicacion-1'

const partes = (texto) => [...new Set(texto.match(/\/assets\/[\w.-]+/g) ?? [])]

async function guardarTodo() {
  const cache = await caches.open(CACHE)
  await cache.addAll(['/', '/icono.svg', '/icono-192.png', '/manifest.webmanifest'])
  const archivos = partes(await (await cache.match('/')).text())
  await cache.addAll(archivos)
  // Las fuentes solo se nombran dentro de la hoja de estilos.
  for (const css of archivos.filter((a) => a.endsWith('.css'))) await cache.addAll(partes(await (await cache.match(css)).text()))
}

self.addEventListener('install', (e) => e.waitUntil(guardarTodo().then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

/** La página más nueva si la red responde pronto; si no, la guardada. */
async function pagina(peticion) {
  const cache = await caches.open(CACHE)
  try {
    const respuesta = await fetch(peticion, { signal: AbortSignal.timeout(5000) })
    if (respuesta.ok) await cache.put('/', respuesta.clone())
    return respuesta
  } catch (error) {
    const guardada = await cache.match('/')
    if (!guardada) throw error
    return guardada
  }
}

/** El nombre de cada archivo cambia con su contenido, así que la copia guardada siempre sirve. */
async function archivo(peticion) {
  const cache = await caches.open(CACHE)
  const guardado = await cache.match(peticion)
  if (guardado) return guardado
  const respuesta = await fetch(peticion)
  // El servidor contesta con la página cuando un archivo no existe: eso no se guarda.
  if (respuesta.ok && !respuesta.headers.get('content-type')?.includes('text/html')) await cache.put(peticion, respuesta.clone())
  return respuesta
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') e.respondWith(pagina(e.request))
  else if (url.pathname.startsWith('/assets/') || /^\/(icono|manifest)/.test(url.pathname)) e.respondWith(archivo(e.request))
})
