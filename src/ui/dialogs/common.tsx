import { useEffect, useRef } from 'react'
import { closeWin, get } from '../../state/store'

/** Closes the window a dialog body sits in: the top one. */
export const closeTop = () => {
  const top = get().wins.reduce<{ id: number; z: number } | undefined>((a, w) => (!a || w.z > a.z ? w : a), undefined)
  if (top) closeWin(top.id)
}

/** The value all items share, or undefined when they differ. */
export function shared<T, V>(list: T[], pick: (t: T) => V): V | undefined {
  const v = list.length ? pick(list[0]) : undefined
  return list.every((x) => pick(x) === v) ? v : undefined
}

/** A canvas in CSS pixels that redraws after every render and on resize. */
export function Canvas({ width, height, draw, ...rest }: { width?: number; height: number; draw: (g: CanvasRenderingContext2D, w: number, h: number) => void } & Omit<React.CanvasHTMLAttributes<HTMLCanvasElement>, 'width' | 'height'>) {
  const ref = useRef<HTMLCanvasElement>(null)
  const latest = useRef(draw)
  latest.current = draw
  const paint = () => {
    const cv = ref.current
    if (!cv) return
    const w = width ?? cv.clientWidth
    const dpr = window.devicePixelRatio || 1
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(height * dpr)
    const g = cv.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.font = '12px "Cubic 11", "Fusion Pixel 98", sans-serif'
    latest.current(g, w, height)
  }
  useEffect(paint)
  useEffect(() => {
    if (width !== undefined) return
    const ro = new ResizeObserver(paint)
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  return <canvas ref={ref} {...rest} style={{ width: width ?? '100%', maxWidth: '100%', height: width === undefined ? height : 'auto', display: 'block', ...rest.style }} />
}

export const pos = (e: React.PointerEvent | React.MouseEvent) => {
  const r = e.currentTarget.getBoundingClientRect()
  // A fixed-size canvas may be shown smaller on a phone.
  const el = e.currentTarget
  const k = el instanceof HTMLCanvasElement ? el.width / (window.devicePixelRatio || 1) / r.width : 1
  return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }
}
