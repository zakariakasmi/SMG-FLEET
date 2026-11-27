import { useState, useLayoutEffect, useEffect, useCallback } from 'react'

export function useDropdownPosition(open, anchorRef, preferredMaxHeight = 250) {
  const [style, setStyle] = useState(null)

  const update = useCallback(() => {
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const vv = window.visualViewport
    const vpTop = vv ? vv.offsetTop : 0
    const vpLeft = vv ? vv.offsetLeft : 0
    const vpHeight = vv ? vv.height : window.innerHeight
    const vpWidth = vv ? vv.width : window.innerWidth

    const spaceBelow = vpTop + vpHeight - rect.bottom - 10
    const spaceAbove = rect.top - vpTop - 10
    const placeAbove = spaceBelow < 160 && spaceAbove > spaceBelow
    const maxHeight = Math.max(110, Math.min(preferredMaxHeight, placeAbove ? spaceAbove : spaceBelow))
    const left = Math.max(vpLeft + 8, Math.min(rect.left, vpLeft + vpWidth - rect.width - 8))
    const width = Math.min(rect.width, vpWidth - 16)

    setStyle({
      position: 'fixed',
      left,
      width,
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
    const vv = window.visualViewport
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    vv?.addEventListener('resize', update)
    vv?.addEventListener('scroll', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      vv?.removeEventListener('resize', update)
      vv?.removeEventListener('scroll', update)
    }
  }, [open, update])

  return style
}
