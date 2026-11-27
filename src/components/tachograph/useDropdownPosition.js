import { useState, useLayoutEffect, useEffect, useCallback } from 'react'

export function useIsMobileViewport(breakpoint = 640) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  )

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < breakpoint)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [breakpoint])

  return isMobile
}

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
    const availableSpace = Math.max(80, placeAbove ? spaceAbove : spaceBelow)
    const maxHeight = Math.min(preferredMaxHeight, availableSpace)
    const width = Math.min(rect.width, Math.max(180, vpWidth - 16))
    const left = Math.max(vpLeft + 8, Math.min(rect.left, vpLeft + vpWidth - width - 8))

    setStyle({
      position: 'fixed',
      left,
      width,
      maxHeight,
      zIndex: 70,
      ...(placeAbove
        ? { top: Math.max(vpTop + 8, rect.top - 4), transform: 'translateY(-100%)' }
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
