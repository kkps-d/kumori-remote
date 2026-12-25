import { useLayoutEffect, useRef, useState } from "react"

/** Keep one highlight mounted so selection changes move it rather than crossfade buttons. */
export function ActivePageIndicator({ activePage }: { activePage: string }) {
  const indicator = useRef<HTMLSpanElement>(null)
  const [bounds, setBounds] = useState<{
    left: number
    top: number
    width: number
    height: number
  }>()
  const [animated, setAnimated] = useState(false)

  useLayoutEffect(() => {
    const container = indicator.current?.parentElement
    if (!container) return
    const measure = () => {
      const active = container.querySelector<HTMLElement>('[aria-current="page"]')
      if (!active) return
      const next = {
        left: active.offsetLeft,
        top: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      }
      setBounds((previous) => {
        if (
          previous &&
          previous.left === next.left &&
          previous.top === next.top &&
          previous.width === next.width &&
          previous.height === next.height
        )
          return previous
        return next
      })
    }
    measure()
    const frame = requestAnimationFrame(() => setAnimated(true))
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    container.querySelectorAll("button").forEach((button) => observer.observe(button))
    let cancelled = false
    document.fonts.ready.then(() => {
      if (!cancelled) measure()
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [activePage])

  return (
    <span
      ref={indicator}
      className="viewer-page-indicator"
      aria-hidden="true"
      data-animated={animated}
      style={
        bounds
          ? {
              transform: `translate3d(${bounds.left}px, ${bounds.top}px, 0)`,
              width: bounds.width,
              height: bounds.height,
            }
          : { visibility: "hidden" }
      }
    />
  )
}
