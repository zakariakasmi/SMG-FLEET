import { useState, useLayoutEffect, useEffect, useCallback } from 'react'

export function useDropdownPosition(open, anchorRef, preferredMaxHeight = 250) {
  const [style, setStyle] = useState(null)

  const update = useCallback(() => {
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const placeAbove = spaceBelow < 180 && spaceAbove > spaceBelow
    const maxHeight = Math.max(120, Math.min(preferredMaxHeight, placeAbove ? spaceAbove : spaceBelow))

    setStyle({
      position: 'fixed',
      left: rect.left,
      width: rect.width,
      maxHeight,
      zIndex: 70,
      ...(placeAbove
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
    })
  }, [anchorRef, preferredMaxHeight])

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null)
      return
    }
    update()
  }, [open, update])

  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open, update])

  return style
}
