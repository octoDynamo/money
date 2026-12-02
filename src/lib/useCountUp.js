import { useEffect, useState } from 'react'

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Animates a number from its previous value to `target` (ease-out), once per change.
export function useCountUp(target, duration = 700) {
  const [value, setValue] = useState(target)

  useEffect(() => {
    if (reduceMotion()) {
      const id = requestAnimationFrame(() => setValue(target))
      return () => cancelAnimationFrame(id)
    }
    let frame
    let from
    const start = performance.now()
    const tick = (now) => {
      setValue((current) => {
        from ??= current
        const t = Math.min((now - start) / duration, 1)
        return Math.round(from + (target - from) * (1 - (1 - t) ** 3))
      })
      if (now - start < duration) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return value
}
