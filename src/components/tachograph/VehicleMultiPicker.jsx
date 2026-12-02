import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, XClose, Check, SearchSm } from '@untitledui/icons'
import { useDropdownPosition, useIsMobileViewport } from './useDropdownPosition'
import { rankVehicleMatch } from './VehicleCombobox'

const SF = { strokeWidth: 1.75, fill: 'none' }

export default function VehicleMultiPicker({
  vehicles = [],
  selectedIds = [],
  onToggleVehicle,
  onSelectMany,
  placeholder = '',
  ariaLabel = '',
  selectedCountText = '',
  addAllMatchingLabel,
  noMatchesText = '',
  doneLabel = '',
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const wrapperRef = useRef(null)
  const anchorRef = useRef(null)
  const inputRef = useRef(null)
  const menuRef = useRef(null)

  const selectedSet = useMemo(
    () => new Set((selectedIds || []).map((id) => String(id))),
    [selectedIds]
  )

  const trimmed = query.trim().toLowerCase()

  const filtered = useMemo(() => {
    if (!trimmed) return vehicles
    return vehicles
      .map((v) => ({ v, rank: rankVehicleMatch(v, trimmed) }))
      .filter((entry) => entry.rank >= 0)
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.v)
  }, [vehicles, trimmed])

  const unselectedFiltered = useMemo(
    () => filtered.filter((v) => !selectedSet.has(String(v.id))),
    [filtered, selectedSet]
  )

  const isMobile = useIsMobileViewport()
  const menuOpen = open && (filtered.length > 0 || Boolean(noMatchesText))
  const menuStyle = useDropdownPosition(menuOpen && !isMobile, anchorRef, 260)

  useEffect(() => {
    const onMouseDown = (event) => {
      const inWrapper = wrapperRef.current && wrapperRef.current.contains(event.target)
      const inMenu = menuRef.current && menuRef.current.contains(event.target)
      if (!inWrapper && !inMenu) {
        setOpen(false)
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

  const handleToggle = (vehicle) => {
    onToggleVehicle?.(vehicle)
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
        setOpen(true)
        if (filtered.length === 1) {
          handleToggle(filtered[0])
        }
        e.currentTarget.blur()
        return
      }
      if (open) {
        const idx = highlightIndex >= 0 ? highlightIndex : filtered.length > 0 ? 0 : -1
        if (idx >= 0 && idx < filtered.length) {
          handleToggle(filtered[idx])
        }
      }
      return
    }

    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setHighlightIndex(-1)
    }
  }

  const showAddAll = Boolean(
    trimmed && unselectedFiltered.length > 1 && onSelectMany && addAllMatchingLabel
  )

  const pickerDropdownBody = (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-2.5 text-sm text-muted-foreground">{noMatchesText}</div>
        ) : (
          filtered.map((v, idx) => {
            const isSelected = selectedSet.has(String(v.id))
            const isHighlighted = highlightIndex === idx
            return (
              <button
                key={v.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlightIndex(idx)}
                onClick={() => handleToggle(v)}
                className={`flex min-h-[42px] w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                  isHighlighted
                    ? 'bg-accent text-accent-foreground'
                    : isSelected
                      ? 'bg-primary/5 text-foreground hover:bg-accent/70'
                      : 'hover:bg-accent/70 hover:text-accent-foreground'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background'
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3" />}
                  </span>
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
        )}
      </div>

      {(showAddAll || doneLabel) && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/30 p-1">
          {showAddAll ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onSelectMany(unselectedFiltered)
                setQuery('')
              }}
              className="rounded-md px-3 py-1.5 text-left text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              {addAllMatchingLabel(unselectedFiltered.length)}
            </button>
          ) : (
            <span />
          )}
          {doneLabel && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpen(false)}
              className="rounded-md px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {doneLabel}
            </button>
          )}
        </div>
      )}
    </>
  )

  return (
    <div className="w-full min-w-0" ref={wrapperRef}>
      <div
        ref={anchorRef}
        className="flex min-h-[44px] w-full min-w-0 items-center gap-2 rounded-md border border-border bg-background px-3 shadow-sm transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40"
      >
        <SearchSm
          {...SF}
          className="h-4 w-4 shrink-0 text-muted-foreground"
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
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
            setHighlightIndex(0)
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
          className="min-w-0 flex-1 border-0 bg-transparent py-2 text-[16px] sm:text-[14px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-0"
        />

        <div className="flex shrink-0 items-center gap-1.5">
          {selectedCountText && (
            <span className="whitespace-nowrap text-xs font-medium tabular-nums text-muted-foreground">
              {selectedCountText}
            </span>
          )}
          {query && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Clear"
            >
              <XClose className="h-3.5 w-3.5" />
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
            className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            aria-hidden="true"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      {menuOpen && isMobile && (
        <div
          ref={menuRef}
          className="mt-1.5 flex max-h-56 w-full flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-md"
        >
          {pickerDropdownBody}
        </div>
      )}

      {menuOpen &&
        !isMobile &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="flex flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg"
          >
            {pickerDropdownBody}
          </div>,
          document.body
        )}
    </div>
  )
}
