import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, XClose, Check, Truck01 } from '@untitledui/icons'
import { useDropdownPosition, useIsMobileViewport } from './useDropdownPosition'

const SF = { strokeWidth: 1.75, fill: 'none' }

export const formatVehicleLabel = (v) => {
  if (!v) return ''
  if (v.code && v.registration_plate) return `${v.code} · ${v.registration_plate}`
  return v.registration_plate || v.code || ''
}

const compactVehicleText = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_/·.]+/g, '')

export const rankVehicleMatch = (v, lower) => {
  if (!lower) return 0
  const code = String(v.code || '').trim().toLowerCase()
  const plate = String(v.registration_plate || '').trim().toLowerCase()
  const ww = String(v.ww_plate || '').trim().toLowerCase()
  const combined = formatVehicleLabel(v).trim().toLowerCase()
  const compactQuery = compactVehicleText(lower)

  if (code === lower || plate === lower || ww === lower || combined === lower) return 0
  if (code.startsWith(lower)) return 1
  if (plate.startsWith(lower) || ww.startsWith(lower)) return 2
  if (code.includes(lower)) return 3
  if (plate.includes(lower) || ww.includes(lower) || combined.includes(lower)) return 4

  if (compactQuery) {
    const compactCode = compactVehicleText(code)
    const compactPlate = compactVehicleText(plate)
    const compactWw = compactVehicleText(ww)
    if (compactCode.startsWith(compactQuery)) return 5
    if (compactPlate.startsWith(compactQuery) || compactWw.startsWith(compactQuery)) return 6
    if (
      compactCode.includes(compactQuery) ||
      compactPlate.includes(compactQuery) ||
      compactWw.includes(compactQuery)
    ) {
      return 7
    }
  }

  const tokens = lower.split(/\s+/).filter(Boolean)
  if (tokens.length > 1) {
    const searchable = `${code} ${plate} ${ww}`
    if (tokens.every((tok) => searchable.includes(tok))) return 8
  }

  return -1
}

export default function VehicleCombobox({
  vehicles = [],
  value = '',
  selectedId = '',
  onChange,
  onSelectVehicle,
  placeholder = '',
  ariaLabel = '',
  notFoundText = '',
  emptyText = '',
}) {
  const [open, setOpen] = useState(false)
  const [isTyping, setIsTyping] = useState(false)
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const wrapperRef = useRef(null)
  const anchorRef = useRef(null)
  const inputRef = useRef(null)
  const menuRef = useRef(null)

  const trimmed = String(value || '').trim()
  const lower = trimmed.toLowerCase()

  const selectedVehicle = selectedId
    ? vehicles.find((v) => String(v.id) === String(selectedId))
    : null
  const selectedLabel = selectedVehicle
    ? formatVehicleLabel(selectedVehicle).trim().toLowerCase()
    : ''
  const showAll = !trimmed || (!isTyping && Boolean(selectedVehicle) && lower === selectedLabel)

  const filtered = showAll
    ? vehicles
    : vehicles
        .map((v) => ({ v, rank: rankVehicleMatch(v, lower) }))
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map((entry) => entry.v)

  const isMobile = useIsMobileViewport()
  const menuOpen = open && (filtered.length > 0 || Boolean(emptyText))
  const menuStyle = useDropdownPosition(menuOpen && !isMobile, anchorRef, 250)

  useEffect(() => {
    const onMouseDown = (event) => {
      const inWrapper = wrapperRef.current && wrapperRef.current.contains(event.target)
      const inMenu = menuRef.current && menuRef.current.contains(event.target)
      if (!inWrapper && !inMenu) {
        setOpen(false)
        setIsTyping(false)
        setHighlightIndex(-1)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  useEffect(() => {
    if (!open) {
      setHighlightIndex(-1)
      return
    }
    if (highlightIndex >= filtered.length) {
      setHighlightIndex(filtered.length - 1)
    }
  }, [open, filtered.length, highlightIndex])

  const handleSelect = (vehicle) => {
    onSelectVehicle?.(vehicle)
    setIsTyping(false)
    setOpen(false)
    setHighlightIndex(-1)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightIndex(filtered.length > 0 ? 0 : -1)
      } else if (filtered.length > 0) {
        setHighlightIndex((prev) => (prev + 1) % filtered.length)
      }
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightIndex(filtered.length > 0 ? filtered.length - 1 : -1)
      } else if (filtered.length > 0) {
        setHighlightIndex((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1))
      }
      return
    }

    if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
      e.preventDefault()
      if (isMobile) {
        if (filtered.length === 1) {
          handleSelect(filtered[0])
        } else {
          setOpen(true)
        }
        e.currentTarget.blur()
        return
      }
      if (open) {
        const idx = highlightIndex >= 0 ? highlightIndex : filtered.length === 1 ? 0 : -1
        if (idx >= 0 && idx < filtered.length) {
          handleSelect(filtered[idx])
        }
      }
      return
    }

    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setIsTyping(false)
      setHighlightIndex(-1)
    }
  }

  const hasError = Boolean(trimmed && !selectedId)

  const dropdownItems =
    filtered.length === 0 ? (
      <div className="px-3 py-2.5 text-sm text-muted-foreground">{emptyText}</div>
    ) : (
      filtered.map((v, idx) => {
        const isSelected = String(v.id) === String(selectedId)
        const isHighlighted = highlightIndex === idx
        return (
          <button
            key={v.id}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setHighlightIndex(idx)}
            onClick={() => handleSelect(v)}
            className={`flex min-h-[40px] w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors ${
              isHighlighted
                ? 'bg-accent text-accent-foreground'
                : 'hover:bg-accent/70 hover:text-accent-foreground'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Check
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? 'text-primary opacity-100' : 'opacity-0'
                }`}
              />
              <span className="truncate font-semibold text-foreground">
                {v.code || v.registration_plate}
              </span>
            </span>
            {v.registration_plate && v.code && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {v.registration_plate}
              </span>
            )}
          </button>
        )
      })
    )

  return (
    <div className="w-full min-w-0" ref={wrapperRef}>
      <div className="relative" ref={anchorRef}>
        <Truck01
          {...SF}
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={menuOpen}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          value={value}
          onChange={(e) => {
            const nextValue = e.target.value
            onChange?.(nextValue)
            setIsTyping(true)
            setOpen(true)
            setHighlightIndex(nextValue.trim() ? 0 : -1)
          }}
          onFocus={() => {
            setOpen(true)
            if (isMobile) {
              setTimeout(() => {
                anchorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
              }, 120)
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full min-w-0 rounded-md border bg-background py-2.5 pl-9 pr-14 text-[16px] sm:text-[15px] text-foreground shadow-sm transition-all placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 ${
            hasError
              ? 'border-destructive focus:border-destructive focus:ring-destructive/30'
              : 'border-border focus:border-ring focus:ring-ring/40'
          }`}
        />

        {value && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange?.('')
              setIsTyping(false)
              setOpen(true)
              setHighlightIndex(-1)
              inputRef.current?.focus()
            }}
            className="absolute right-8 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Clear"
          >
            <XClose className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setOpen((v) => !v)
            inputRef.current?.focus()
          }}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
          aria-hidden="true"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>

      {menuOpen && isMobile && (
        <div
          ref={menuRef}
          className="mt-1.5 max-h-52 w-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {dropdownItems}
        </div>
      )}

      {menuOpen &&
        !isMobile &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            {dropdownItems}
          </div>,
          document.body
        )}

      {hasError && notFoundText && (
        <p className="mt-1.5 text-xs font-medium text-destructive">{notFoundText}</p>
      )}
    </div>
  )
}
