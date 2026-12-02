import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus, XClose, Loading02, Check } from '@untitledui/icons'
import { useDropdownPosition, useIsMobileViewport } from './useDropdownPosition'

const SF = { strokeWidth: 1.75, fill: 'none' }

export default function ArticleCombobox({
  value = '',
  selectedId = '',
  options = [],
  onChange,
  onSelectOption,
  onCreateArticle,
  canCreate = false,
  creating = false,
  placeholder = '',
  ariaLabel = '',
  notFoundText = '',
  notFoundShortText = '',
  createLabel,
  creatingLabel = 'Adding...',
  formatPrice,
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

  const selectedOption = selectedId
    ? options.find((opt) => String(opt.id) === String(selectedId))
    : null
  const selectedLabel = selectedOption
    ? String(selectedOption.label || '').trim().toLowerCase()
    : ''
  const showAll = !trimmed || (!isTyping && Boolean(selectedOption) && lower === selectedLabel)

  const filteredOptions = showAll
    ? options
    : options
        .map((opt) => {
          const label = String(opt.label || '').trim().toLowerCase()
          const rank = label === lower ? 0 : label.startsWith(lower) ? 1 : label.includes(lower) ? 2 : -1
          return { opt, rank }
        })
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map((entry) => entry.opt)

  const hasExactMatch = Boolean(selectedId) || options.some(
    (opt) => String(opt.label || '').trim().toLowerCase() === lower
  )

  const showCreateAction = Boolean(canCreate && trimmed && !hasExactMatch)
  const totalChoices = filteredOptions.length + (showCreateAction ? 1 : 0)
  const isMobile = useIsMobileViewport()
  const menuOpen = open && (filteredOptions.length > 0 || showCreateAction)
  const menuStyle = useDropdownPosition(menuOpen && !isMobile, anchorRef, 240)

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
    if (filteredOptions.length === 0 && showCreateAction) {
      setHighlightIndex(0)
    } else if (highlightIndex >= totalChoices) {
      setHighlightIndex(totalChoices - 1)
    }
  }, [open, filteredOptions.length, showCreateAction, totalChoices, highlightIndex])

  const handleSelect = (opt) => {
    onSelectOption?.(opt)
    setIsTyping(false)
    setOpen(false)
    setHighlightIndex(-1)
  }

  const handleCreate = async () => {
    if (!trimmed || creating || !onCreateArticle) return
    await onCreateArticle(trimmed)
    setIsTyping(false)
    setOpen(false)
    setHighlightIndex(-1)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightIndex(totalChoices > 0 ? 0 : -1)
      } else if (totalChoices > 0) {
        setHighlightIndex((prev) => (prev + 1) % totalChoices)
      }
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightIndex(totalChoices > 0 ? totalChoices - 1 : -1)
      } else if (totalChoices > 0) {
        setHighlightIndex((prev) => (prev <= 0 ? totalChoices - 1 : prev - 1))
      }
      return
    }

    if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
      if (isMobile) {
        e.preventDefault()
        if (filteredOptions.length === 1 && !showCreateAction) {
          handleSelect(filteredOptions[0])
        } else if (filteredOptions.length === 0 && showCreateAction) {
          handleCreate()
        } else {
          setOpen(true)
        }
        e.currentTarget.blur()
        return
      }
      if (open && highlightIndex >= 0 && highlightIndex < filteredOptions.length) {
        e.preventDefault()
        handleSelect(filteredOptions[highlightIndex])
        return
      }
      if (showCreateAction && (highlightIndex === filteredOptions.length || filteredOptions.length === 0)) {
        e.preventDefault()
        handleCreate()
        return
      }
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

  const dropdownContent = (
    <>
      {filteredOptions.map((opt, idx) => {
        const isSelected = String(opt.id) === String(selectedId)
        const isHighlighted = highlightIndex === idx
        return (
          <button
            key={opt.id}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setHighlightIndex(idx)}
            onClick={() => handleSelect(opt)}
            className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors ${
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
              <span className={`truncate ${isSelected ? 'font-semibold' : ''}`}>
                {opt.label}
              </span>
            </span>
            {opt.tariffPrice != null && formatPrice && (
              <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                {formatPrice(opt.tariffPrice)}
              </span>
            )}
          </button>
        )
      })}

      {showCreateAction && (
        <>
          {filteredOptions.length > 0 && <div className="my-1 h-px bg-border" />}
          <button
            type="button"
            disabled={creating}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setHighlightIndex(filteredOptions.length)}
            onClick={handleCreate}
            className={`flex min-h-[40px] w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-primary transition-colors disabled:opacity-60 ${
              highlightIndex === filteredOptions.length
                ? 'bg-primary/15'
                : 'hover:bg-primary/10'
            }`}
          >
            {creating ? (
              <Loading02 className="h-4 w-4 shrink-0 animate-spin" />
            ) : (
              <Plus {...SF} className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">
              {creating
                ? creatingLabel
                : createLabel
                  ? createLabel(trimmed)
                  : `Add "${trimmed}"`}
            </span>
          </button>
        </>
      )}
    </>
  )

  return (
    <div className="w-full min-w-0" ref={wrapperRef}>
      <div className="relative" ref={anchorRef}>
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
          disabled={creating}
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
          className={`w-full min-w-0 rounded-md border bg-background px-3.5 py-2.5 pr-14 text-[16px] sm:text-[15px] text-foreground shadow-sm transition-all placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
            hasError
              ? 'border-destructive focus:border-destructive focus:ring-destructive/30'
              : 'border-border focus:border-ring focus:ring-ring/40'
          }`}
        />

        {value && !creating && (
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
          {creating ? (
            <Loading02 className="h-4 w-4 animate-spin" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
      </div>

      {menuOpen && isMobile && (
        <div
          ref={menuRef}
          className="mt-1.5 max-h-52 w-full overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {dropdownContent}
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
            {dropdownContent}
          </div>,
          document.body
        )}

      {hasError && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {canCreate ? (
            <>
              <span className="font-medium text-destructive">
                {notFoundShortText || notFoundText}
              </span>
              <button
                type="button"
                disabled={creating}
                onClick={handleCreate}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
              >
                {creating ? (
                  <Loading02 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus {...SF} className="h-3.5 w-3.5" />
                )}
                <span>
                  {creating
                    ? creatingLabel
                    : createLabel
                      ? createLabel(trimmed)
                      : `Add "${trimmed}"`}
                </span>
              </button>
            </>
          ) : (
            <p className="font-medium text-destructive">{notFoundText}</p>
          )}
        </div>
      )}
    </div>
  )
}
