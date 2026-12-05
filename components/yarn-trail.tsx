'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { buildCurve, buildWaypoints, jitterPoints, makeProgress, type Rect, type YarnLayout } from '@/lib/yarn-path'

type Geometry = { W: number; H: number; d: string; fibres: string[]; strand: number; mobile: boolean }

const MOBILE_BREAKPOINT = 760

/**
 * A single strand of yarn that is drawn along the page as you scroll. It is an
 * absolutely positioned, non-interactive SVG layered between the page background
 * and the content, so it never shifts layout or intercepts clicks.
 *
 * The component measures existing sections (hero, product grid, story, custom order)
 * and threads the strand between them; it does not require any markup changes.
 */
export function YarnTrail() {
  const hostRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<SVGPathElement>(null)
  const maskRef = useRef<SVGPathElement>(null)
  const [geometry, setGeometry] = useState<Geometry | null>(null)
  const [reducedMotion, setReducedMotion] = useState(false)
  const progressRef = useRef<((T: number) => number) | null>(null)
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')

  // Track the reduced-motion preference.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  // Measure the page and (re)build the strand's path whenever the layout changes.
  useEffect(() => {
    const root = hostRef.current?.parentElement
    if (!root) return
    let frame = 0
    let lastSignature = ''

    const rectOf = (selector: string): Rect | undefined => {
      const el = root.querySelector<HTMLElement>(selector)
      if (!el) return undefined
      const box = el.getBoundingClientRect()
      const base = root.getBoundingClientRect()
      const x = box.left - base.left
      const y = box.top - base.top
      return { x, y, w: box.width, h: box.height, r: x + box.width, b: y + box.height }
    }

    const measure = () => {
      frame = 0
      const W = Math.round(root.clientWidth)
      const H = Math.round(root.scrollHeight)
      if (W < 280 || H < 400) return
      const layout: YarnLayout = {
        W,
        H,
        heroArt: rectOf('.hero-art'),
        heroCopy: rectOf('.hero-copy'),
        strip: rectOf('.maker-strip'),
        shop: rectOf('.shop-section'),
        grid: rectOf('.product-grid') ?? rectOf('.empty-products'),
        storyImg: rectOf('.story-image'),
        storyCopy: rectOf('.story-copy'),
        banner: rectOf('.custom-banner'),
      }
      const signature = JSON.stringify(layout, (_, v) => (typeof v === 'number' ? Math.round(v) : v))
      if (signature === lastSignature) return
      lastSignature = signature

      const mobile = W < MOBILE_BREAKPOINT
      const waypoints = buildWaypoints(layout, mobile)
      const { d, lengths } = buildCurve(waypoints)
      progressRef.current = makeProgress(waypoints, lengths)
      const fibres = mobile
        ? []
        : [
            buildCurve(jitterPoints(waypoints, 5, 11)).d,
            buildCurve(jitterPoints(waypoints, 7, 29)).d,
          ]
      setGeometry({ W, H, d, fibres, strand: mobile ? 6 : 9, mobile })
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }

    schedule()
    const observer = new ResizeObserver(schedule)
    observer.observe(root)
    window.addEventListener('resize', schedule)
    // Webfonts and images can move sections after first paint.
    window.addEventListener('load', schedule)
    document.fonts?.ready.then(schedule).catch(() => undefined)

    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('load', schedule)
    }
  }, [])

  // Link the amount of yarn that is visible to the scroll position.
  useEffect(() => {
    const base = baseRef.current
    const mask = maskRef.current
    if (!geometry || !base || !mask) return
    const total = base.getTotalLength()
    mask.setAttribute('stroke-dasharray', String(total))
    const draw = (length: number) => mask.setAttribute('stroke-dashoffset', String(Math.max(0, total - length)))

    if (reducedMotion) {
      draw(total) // fully drawn, static
      return
    }

    const targetLength = () => {
      const progress = progressRef.current
      if (!progress) return 0
      const vh = window.innerHeight
      const maxScroll = Math.max(1, geometry.H - vh)
      const sy = window.scrollY
      // The reading line sits lower in the viewport as you approach the end, so the
      // strand always finishes by the bottom of the page.
      const T = sy + vh * (0.7 + 0.3 * Math.min(1, Math.max(0, sy / maxScroll)))
      return progress(T) * total
    }

    let shown = targetLength()
    let target = shown
    let raf = 0
    draw(shown)

    const step = () => {
      shown += (target - shown) * 0.16
      if (Math.abs(target - shown) < 0.4) {
        shown = target
        raf = 0
      } else {
        raf = requestAnimationFrame(step)
      }
      draw(shown)
    }
    const onScroll = () => {
      target = targetLength()
      if (!raf) raf = requestAnimationFrame(step)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [geometry, reducedMotion])

  const gradient = `yarn-grad-${uid}`
  const mask = `yarn-mask-${uid}`

  return (
    <div className="yarn-trail" ref={hostRef} aria-hidden="true">
      {geometry && (
        <svg width={geometry.W} height={geometry.H} viewBox={`0 0 ${geometry.W} ${geometry.H}`} focusable="false">
          <defs>
            <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={geometry.H}>
              <stop offset="0" stopColor="#e58bb4" />
              <stop offset="0.38" stopColor="#d46f9b" />
              <stop offset="0.62" stopColor="#b98bd0" />
              <stop offset="0.85" stopColor="#d46f9b" />
              <stop offset="1" stopColor="#f0a6c6" />
            </linearGradient>
            <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width={geometry.W} height={geometry.H}>
              <path ref={maskRef} d={geometry.d} fill="none" stroke="#fff" strokeWidth={geometry.strand + 14} strokeLinecap="round" strokeLinejoin="round" />
            </mask>
          </defs>
          <g mask={`url(#${mask})`} fill="none" strokeLinejoin="round">
            {/* Soft contact shadow: stacked translucent strokes instead of a filter, so scrolling stays cheap. */}
            <g transform="translate(1.5 4)" strokeLinecap="round" stroke="#70435f">
              <path d={geometry.d} strokeWidth={geometry.strand + 7} opacity="0.05" />
              <path d={geometry.d} strokeWidth={geometry.strand + 3.5} opacity="0.1" />
            </g>
            {/* Body of the yarn. */}
            <path ref={baseRef} d={geometry.d} stroke={`url(#${gradient})`} strokeWidth={geometry.strand} strokeLinecap="round" />
            {/* Twisted plies: irregular light and dark bands across the strand. */}
            <path d={geometry.d} stroke="#ffd7e8" strokeWidth={geometry.strand} opacity="0.3" strokeDasharray="2.6 3.4 1.2 5.3 3.1 2.2" />
            <path d={geometry.d} stroke="#8a3a66" strokeWidth={geometry.strand} opacity="0.16" strokeDasharray="1.6 6.1 2.2 4.4" strokeDashoffset="3.3" />
            {/* Sheen along the top edge. */}
            <path d={geometry.d} transform="translate(-1 -1.4)" stroke="#fff" strokeWidth={geometry.strand * 0.2} opacity="0.34" strokeLinecap="round" strokeDasharray="46 14 22 30" />
            {/* Stray fibres. */}
            {geometry.fibres.map((fibre, i) => (
              <path key={i} d={fibre} stroke={i ? '#b79ad0' : '#f2a9c8'} strokeWidth="1.1" opacity="0.6" strokeLinecap="round" />
            ))}
          </g>
        </svg>
      )}
    </div>
  )
}
