import { Eraser } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'

/** Recuadro para firmar con el dedo, un lápiz o el ratón. Entrega un PNG. */
export function Firma({ nombre, alCambiar }: { nombre: string; alCambiar: (png: string) => void }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const ultimo = useRef<{ x: number; y: number } | null>(null)
  const [firmado, setFirmado] = useState(false)

  const borrar = () => {
    const c = lienzo.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setFirmado(false)
    alCambiar('')
  }

  // Al girar la tablet el lienzo cambia de tamaño y se borra: se vuelve a dibujar la firma que tenía.
  useEffect(() => {
    const c = lienzo.current!
    const observador = new ResizeObserver(() => {
      const escala = window.devicePixelRatio || 1
      const ancho = Math.round(c.clientWidth * escala)
      const alto = Math.round(c.clientHeight * escala)
      if (c.width === ancho && c.height === alto) return
      const previa = c.width && c.height ? document.createElement('canvas') : null
      if (previa) {
        previa.width = c.width
        previa.height = c.height
        previa.getContext('2d')!.drawImage(c, 0, 0)
      }
      c.width = ancho
      c.height = alto
      const g = c.getContext('2d')!
      if (previa) {
        const ajuste = Math.min(1, ancho / previa.width, alto / previa.height)
        g.drawImage(previa, 0, 0, previa.width * ajuste, previa.height * ajuste)
      }
      g.scale(escala, escala)
      g.lineWidth = 2.5
      g.lineCap = g.lineJoin = 'round'
      g.strokeStyle = '#10272d'
    })
    observador.observe(c)
    return () => observador.disconnect()
  }, [])

  const punto = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const trazar = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!ultimo.current) return
    const p = punto(e)
    const g = e.currentTarget.getContext('2d')!
    g.beginPath()
    g.moveTo(ultimo.current.x, ultimo.current.y)
    g.lineTo(p.x, p.y)
    g.stroke()
    ultimo.current = p
  }
  const terminar = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!ultimo.current) return
    ultimo.current = null
    setFirmado(true)
    alCambiar(e.currentTarget.toDataURL('image/png'))
  }

  return (
    <div>
      <div className="relative">
        <canvas
          ref={lienzo}
          aria-label={nombre}
          className="h-52 w-full touch-none rounded-lg border-2 border-dashed border-[#9db0b4] bg-white"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            ultimo.current = punto(e)
            trazar(e)
          }}
          onPointerMove={trazar}
          onPointerUp={terminar}
          onPointerCancel={terminar}
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-linea" />
        {!firmado && <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-suave">Firma aquí</p>}
      </div>
      <button type="button" className="boton-borde mt-3" onClick={borrar} disabled={!firmado}>
        <Eraser size={18} aria-hidden /> Borrar firma
      </button>
    </div>
  )
}
