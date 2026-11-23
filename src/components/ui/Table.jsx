import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronUp,
  ChevronDown,
  Copy01,
  Check,
  Eye,
  Keyboard01,
} from '@untitledui/icons'
import Skeleton from './Skeleton'
import Modal from './Modal'
import { useToast } from '../../context/ToastContext'
import { Checkbox } from '../ui-shadcn/checkbox'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from '../ui-shadcn/context-menu'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationEllipsis,
  PaginationLink,
  PaginationPrevious,
  PaginationNext,
} from '../ui-shadcn/pagination'

function SortArrows({ active, direction }) {
  const upActive = active && direction === 'asc'
  const downActive = active && direction === 'desc'
  return (
    <span
      className="inline-flex shrink-0 flex-col items-center justify-center"
      aria-hidden="true"
    >
      <ChevronUp
        size={11}
        strokeWidth={2.5}
        className={`-mb-[3px] transition-colors ${
          upActive
            ? 'text-primary'
            : active
              ? 'text-muted-foreground/30'
              : 'text-muted-foreground/45 group-hover:text-muted-foreground/80'
        }`}
      />
      <ChevronDown
        size={11}
        strokeWidth={2.5}
        className={`-mt-[3px] transition-colors ${
          downActive
            ? 'text-primary'
            : active
              ? 'text-muted-foreground/30'
              : 'text-muted-foreground/45 group-hover:text-muted-foreground/80'
        }`}
      />
    </span>
  )
}

function getPageItems(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages = new Set()
  for (let p = 1; p <= 3; p++) pages.add(p)
  for (let p = current - 1; p <= current + 1; p++) {
    if (p >= 1 && p <= total) pages.add(p)
  }
  for (let p = total - 2; p <= total; p++) pages.add(p)

  const sorted = [...pages].sort((a, b) => a - b)
  const items = []
  let prev = 0
  for (const p of sorted) {
    if (p - prev > 1) items.push('…')
    items.push(p)
    prev = p
  }
  return items
}

function isEditableTarget(target) {
  if (!target) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(target.closest?.('[contenteditable="true"]'))
}

function hasOpenOverlay() {
  return Boolean(
    document.querySelector(
      '[data-modal-backdrop], [role="dialog"], [data-slot="dropdown-menu-content"], [data-slot="context-menu-content"], [data-slot="select-content"]'
    )
  )
}

function fallbackCopyText(text) {
  if (!text) return false
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {})
    return true
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
    return true
  } catch {
    return false
  }
}

function renderMenuEntries(entries, row) {
  return entries.map((entry, idx) => {
    if (!entry) return null
    if (entry.type === 'separator') {
      return <ContextMenuSeparator key={`sep-${idx}`} />
    }
    if (entry.type === 'label') {
      return <ContextMenuLabel key={`lbl-${idx}`}>{entry.label}</ContextMenuLabel>
    }
    const Icon = entry.icon
    if (Array.isArray(entry.children) && entry.children.length > 0) {
      return (
        <ContextMenuSub key={entry.id || `sub-${idx}`}>
          <ContextMenuSubTrigger disabled={entry.disabled}>
            {Icon && <Icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />}
            <span>{entry.label}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {renderMenuEntries(entry.children, row)}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )
    }
    return (
      <ContextMenuItem
        key={entry.id || `item-${idx}`}
        variant={entry.variant === 'destructive' ? 'destructive' : 'default'}
        disabled={entry.disabled}
        onSelect={() => entry.onSelect?.(row)}
      >
        {Icon && (
          <Icon
            className={`h-4 w-4 ${entry.variant === 'destructive' ? '' : 'text-muted-foreground'}`}
            strokeWidth={1.75}
          />
        )}
        <span className="flex-1 truncate">{entry.label}</span>
        {entry.shortcut && <ContextMenuShortcut>{entry.shortcut}</ContextMenuShortcut>}
      </ContextMenuItem>
    )
  })
}

export default function Table({
  columns,
  data,
  loading = false,
  emptyMessage,
  onRowClick,
  pagination = false,
  currentPage = 1,
  totalPages = 1,
  onPageChange,
  selectedRowKey,
  getRowKey = (row) => row.id,
  selectable = false,
  selectedKeys,
  onSelectionChange,
  skeletonRows = 6,
  sortColumn,
  sortDirection,
  onSortChange,
  getRowActions,
  getRowCopyText,
  shortcuts = [],
  enableKeyboardShortcuts = true,
  showShortcutHint,
}) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const [localSortColumn, setLocalSortColumn] = useState(null)
  const [localSortDirection, setLocalSortDirection] = useState('asc')
  const [activeRowIndex, setActiveRowIndex] = useState(null)
  const [contextCellText, setContextCellText] = useState('')
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false)

  const tableWrapRef = useRef(null)
  const rowRefs = useRef(new Map())
  const hoveredRowIndexRef = useRef(null)

  const isControlled = typeof onSortChange === 'function'
  const activeSortColumn = isControlled ? sortColumn : localSortColumn
  const activeSortDirection = isControlled ? sortDirection : localSortDirection

  const displayEmpty = emptyMessage || t('ui.noData')

  const handleSort = (columnKey) => {
    if (!columns.find((c) => c.key === columnKey)?.sortable) return

    if (isControlled) {
      onSortChange(columnKey)
      return
    }

    if (localSortColumn === columnKey) {
      setLocalSortDirection(localSortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setLocalSortColumn(columnKey)
      setLocalSortDirection('asc')
    }
  }

  const sortedData = isControlled
    ? data
    : activeSortColumn
      ? [...data].sort((a, b) => {
          const aVal = a[activeSortColumn]
          const bVal = b[activeSortColumn]
          const modifier = activeSortDirection === 'asc' ? 1 : -1
          return aVal > bVal ? modifier : aVal < bVal ? -modifier : 0
        })
      : data

  const selectedSet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys || [])
  const visibleKeys = selectable ? sortedData.map(getRowKey).filter((k) => k != null) : []
  const allSelected = selectable && visibleKeys.length > 0 && visibleKeys.every((k) => selectedSet.has(k))
  const someSelected = selectable && !allSelected && visibleKeys.some((k) => selectedSet.has(k))

  const handleToggleAll = useCallback(() => {
    if (!onSelectionChange) return
    const next = new Set(selectedSet)
    if (allSelected) {
      visibleKeys.forEach((k) => next.delete(k))
    } else {
      visibleKeys.forEach((k) => next.add(k))
    }
    onSelectionChange(next)
  }, [allSelected, onSelectionChange, selectedSet, visibleKeys])

  const handleToggleRow = useCallback(
    (rowKey) => {
      if (!onSelectionChange || rowKey == null) return
      const next = new Set(selectedSet)
      if (next.has(rowKey)) {
        next.delete(rowKey)
      } else {
        next.add(rowKey)
      }
      onSelectionChange(next)
    },
    [onSelectionChange, selectedSet]
  )

  const resolveDefaultCopyText = useCallback(
    (row) => {
      if (!row) return ''
      if (typeof getRowCopyText === 'function') {
        return String(getRowCopyText(row) || '').trim()
      }
      const candidate =
        row.code ??
        row.reference ??
        row.registration_plate ??
        row.name ??
        row.name_fr ??
        row.name_en ??
        ''
      return String(candidate || '').trim()
    },
    [getRowCopyText]
  )

  const copyWithFeedback = useCallback(
    (text) => {
      const clean = String(text || '').trim()
      if (!clean || clean === '-' || clean === '—') return
      if (fallbackCopyText(clean)) {
        const preview = clean.length > 36 ? `${clean.slice(0, 36)}…` : clean
        showToast(t('ui.copiedToClipboard', { value: preview }), 'success')
      }
    },
    [showToast, t]
  )

  // Keep activeRowIndex valid when data length or page changes
  useEffect(() => {
    if (activeRowIndex == null) return
    if (sortedData.length === 0) {
      setActiveRowIndex(null)
    } else if (activeRowIndex >= sortedData.length) {
      setActiveRowIndex(sortedData.length - 1)
    }
  }, [sortedData.length, activeRowIndex])

  useEffect(() => {
    hoveredRowIndexRef.current = null
  }, [currentPage, sortedData.length])

  const shouldBindShortcuts =
    enableKeyboardShortcuts &&
    !loading &&
    (Boolean(getRowActions) || shortcuts.length > 0 || selectable || Boolean(onRowClick))

  const hasExplicitFeatures = Boolean(getRowActions || (shortcuts && shortcuts.length > 0))
  const displayShortcutBar = showShortcutHint ?? hasExplicitFeatures

  useEffect(() => {
    if (!shouldBindShortcuts) return

    const onKeyDown = (e) => {
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        if (isEditableTarget(e.target)) return
        if (hasOpenOverlay() && !shortcutsModalOpen) return
        if (!hasExplicitFeatures && hoveredRowIndexRef.current == null && activeRowIndex == null) return
        e.preventDefault()
        setShortcutsModalOpen((open) => !open)
        return
      }

      if (e.key === 'Escape') {
        if (shortcutsModalOpen) {
          e.preventDefault()
          setShortcutsModalOpen(false)
          return
        }
        if (hasOpenOverlay()) return
        if (activeRowIndex != null) {
          setActiveRowIndex(null)
          return
        }
        if (selectable && selectedSet.size > 0 && onSelectionChange) {
          onSelectionChange(new Set())
        }
        return
      }

      if (shortcutsModalOpen || hasOpenOverlay()) return

      const inEditable = isEditableTarget(e.target)
      if (inEditable) return

      // Page-level shortcuts (e.g. `/` to focus search, `N` to create new)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase()
        const pageShortcut = shortcuts.find((s) => s.key?.toLowerCase() === lower)
        if (pageShortcut) {
          e.preventDefault()
          pageShortcut.onTrigger?.()
          return
        }
      }

      // Only handle universal navigation/selection shortcuts on tables that are primary
      // (have row actions/page shortcuts) OR currently hovered/focused.
      const isTableActive =
        hasExplicitFeatures ||
        hoveredRowIndexRef.current != null ||
        activeRowIndex != null ||
        tableWrapRef.current?.contains(document.activeElement)

      if (!isTableActive) return

      // Select all on page: Ctrl/Cmd + A
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && selectable && onSelectionChange) {
        if (sortedData.length === 0) return
        e.preventDefault()
        const next = new Set(selectedSet)
        visibleKeys.forEach((k) => next.add(k))
        onSelectionChange(next)
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      // Pagination shortcuts: [ and ]
      if (pagination && totalPages > 1 && onPageChange) {
        if (e.key === ']' || e.key === 'PageDown') {
          if (currentPage < totalPages) {
            e.preventDefault()
            onPageChange(currentPage + 1)
          }
          return
        }
        if (e.key === '[' || e.key === 'PageUp') {
          if (currentPage > 1) {
            e.preventDefault()
            onPageChange(currentPage - 1)
          }
          return
        }
      }

      if (sortedData.length === 0) return

      // Row navigation: ArrowDown / ArrowUp / j / k
      if (e.key === 'ArrowDown' || e.key.toLowerCase() === 'j') {
        e.preventDefault()
        const baseIdx = activeRowIndex ?? hoveredRowIndexRef.current ?? -1
        const nextIdx = Math.min(sortedData.length - 1, baseIdx + 1)
        setActiveRowIndex(nextIdx)
        rowRefs.current.get(nextIdx)?.scrollIntoView({ block: 'nearest' })
        return
      }
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'k') {
        e.preventDefault()
        const baseIdx = activeRowIndex ?? hoveredRowIndexRef.current ?? sortedData.length
        const nextIdx = Math.max(0, baseIdx - 1)
        setActiveRowIndex(nextIdx)
        rowRefs.current.get(nextIdx)?.scrollIntoView({ block: 'nearest' })
        return
      }

      // Resolve target row: keyboard active -> hovered -> single checked row
      let targetIdx = activeRowIndex ?? hoveredRowIndexRef.current
      if (targetIdx == null && selectable && selectedSet.size === 1) {
        const onlyKey = [...selectedSet][0]
        const foundIdx = sortedData.findIndex((r) => getRowKey(r) === onlyKey)
        if (foundIdx >= 0) targetIdx = foundIdx
      }
      const targetRow = targetIdx != null ? sortedData[targetIdx] : null
      if (!targetRow) return

      if (e.key === ' ' && selectable) {
        e.preventDefault()
        handleToggleRow(getRowKey(targetRow))
        return
      }

      if (e.key === 'Enter' && onRowClick) {
        e.preventDefault()
        onRowClick(targetRow)
        return
      }

      const keyLower = e.key === 'Delete' || e.key === 'Backspace' ? 'delete' : e.key.toLowerCase()

      if (typeof getRowActions === 'function') {
        const flatActions = []
        const walk = (list) => {
          for (const item of list || []) {
            if (!item || item.type === 'separator' || item.type === 'label') continue
            flatActions.push(item)
            if (item.children) walk(item.children)
          }
        }
        walk(getRowActions(targetRow))
        const match = flatActions.find(
          (a) =>
            !a.disabled &&
            (a.keyCode?.toLowerCase() === keyLower ||
              (!a.keyCode && a.shortcut && a.shortcut.toLowerCase() === keyLower))
        )
        if (match) {
          e.preventDefault()
          match.onSelect?.(targetRow)
          return
        }
      }

      if (keyLower === 'c') {
        const text = resolveDefaultCopyText(targetRow)
        if (text) {
          e.preventDefault()
          copyWithFeedback(text)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    shouldBindShortcuts,
    shortcutsModalOpen,
    hasExplicitFeatures,
    activeRowIndex,
    selectable,
    selectedSet,
    onSelectionChange,
    shortcuts,
    sortedData,
    visibleKeys,
    pagination,
    totalPages,
    currentPage,
    onPageChange,
    getRowKey,
    handleToggleRow,
    onRowClick,
    getRowActions,
    resolveDefaultCopyText,
    copyWithFeedback,
  ])

  if (loading) {
    return (
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead className="bg-muted/60">
              <tr>
                {selectable && (
                  <th scope="col" className="w-11 whitespace-nowrap px-4 py-3">
                    <Checkbox disabled aria-hidden="true" />
                  </th>
                )}
                {columns.map((column) => {
                  const isSorted = Boolean(column.sortable && activeSortColumn === column.key)
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      className="whitespace-nowrap px-5 py-3 text-left text-[12px] font-medium uppercase tracking-wider text-muted-foreground"
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
                          isSorted ? 'font-semibold text-foreground' : ''
                        }`}
                      >
                        <span>{column.label}</span>
                        {column.sortable && (
                          <SortArrows active={isSorted} direction={activeSortDirection} />
                        )}
                      </span>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody style={{ borderTop: '1px solid hsl(var(--border))' }}>
              {Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                <tr key={rowIndex} style={{ borderBottom: '1px solid hsl(var(--border))' }}>
                  {selectable && (
                    <td className="w-11 whitespace-nowrap px-4 py-3.5">
                      <Skeleton className="h-[18px] w-[18px] rounded-[4px]" />
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.key} className="whitespace-nowrap px-5 py-3.5">
                      <Skeleton className="h-4 w-24" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  if (data.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card py-16 text-center text-muted-foreground">
        <p className="text-[15px] font-medium">{displayEmpty}</p>
      </div>
    )
  }

  const pageItems = getPageItems(currentPage, totalPages)
  let pageKey = 0

  // Build shortcut documentation rows from sample row + page shortcuts + built-ins
  const sampleRow = sortedData[0]
  const sampleActions = typeof getRowActions === 'function' && sampleRow ? getRowActions(sampleRow) : []
  const rowShortcutDocs = []
  const seenKeys = new Set()
  const collectShortcutDocs = (list) => {
    for (const item of list || []) {
      if (!item || item.type === 'separator' || item.type === 'label') continue
      if (item.shortcut && item.label && !seenKeys.has(item.shortcut)) {
        seenKeys.add(item.shortcut)
        rowShortcutDocs.push({ key: item.shortcut, label: item.label })
      }
      if (item.children) collectShortcutDocs(item.children)
    }
  }
  collectShortcutDocs(sampleActions)
  if (!seenKeys.has('C')) {
    rowShortcutDocs.push({ key: 'C', label: t('ui.shortcutCopyRow') })
  }

  const navShortcutDocs = [
    { key: '↑ / ↓', label: t('ui.shortcutNavigate') },
    ...(onRowClick ? [{ key: 'Enter', label: t('ui.shortcutOpenRow') }] : []),
    ...(selectable
      ? [
          { key: 'Space', label: t('ui.shortcutToggleSelect') },
          { key: 'Ctrl+A', label: t('ui.shortcutSelectAll') },
        ]
      : []),
    ...(pagination && totalPages > 1 ? [{ key: '[ / ]', label: t('ui.shortcutSwitchPage') }] : []),
    { key: 'Esc', label: t('ui.shortcutClearFocus') },
  ]

  const buildContextEntries = (row, isRowChecked) => {
    const customEntries = typeof getRowActions === 'function' ? getRowActions(row) : []
    const entries = [...customEntries]

    const fallbackId = resolveDefaultCopyText(row)
    const copyValue =
      contextCellText && contextCellText !== '-' && contextCellText !== '—'
        ? contextCellText
        : fallbackId

    const hasCustomView = customEntries.some((item) => item?.id === 'view' || item?.id === 'open')
    const hasCustomCopy = customEntries.some((item) => item?.id === 'copy')

    if (!customEntries.length && onRowClick) {
      entries.push({
        id: 'open',
        label: t('common.view'),
        icon: Eye,
        shortcut: 'Enter',
        onSelect: (r) => onRowClick(r),
      })
    } else if (!hasCustomView && onRowClick && customEntries.length === 0) {
      entries.push({
        id: 'open',
        label: t('common.view'),
        icon: Eye,
        shortcut: 'Enter',
        onSelect: (r) => onRowClick(r),
      })
    }

    if (!hasCustomCopy && copyValue) {
      if (entries.length > 0 && entries[entries.length - 1]?.type !== 'separator') {
        entries.push({ type: 'separator' })
      }
      const preview = copyValue.length > 24 ? `${copyValue.slice(0, 24)}…` : copyValue
      entries.push({
        id: 'copy-cell',
        label: t('ui.copyValue', { value: preview }),
        icon: Copy01,
        shortcut: 'C',
        onSelect: () => copyWithFeedback(copyValue),
      })
    }

    if (selectable) {
      const rowKey = getRowKey(row)
      if (entries.length > 0 && entries[entries.length - 1]?.type !== 'separator') {
        entries.push({ type: 'separator' })
      }
      entries.push({
        id: 'toggle-select',
        label: isRowChecked ? t('ui.deselectRow') : t('ui.selectRow'),
        icon: Check,
        shortcut: 'Space',
        onSelect: () => handleToggleRow(rowKey),
      })
    }

    return entries
  }

  return (
    <div ref={tableWrapRef} className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="overflow-x-auto">
        <table className="min-w-full">
          <thead className="bg-muted/60">
            <tr>
              {selectable && (
                <th scope="col" className="w-11 whitespace-nowrap px-4 py-3">
                  <div className="flex items-center">
                    <Checkbox
                      checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                      onCheckedChange={handleToggleAll}
                      className="data-[state=indeterminate]:bg-foreground/80 data-[state=indeterminate]:border-foreground data-[state=indeterminate]:text-background"
                      aria-label={t('vehicles.bulkActions')}
                    />
                  </div>
                </th>
              )}
              {columns.map((column) => {
                const isSorted = Boolean(column.sortable && activeSortColumn === column.key)
                const ariaSort = column.sortable
                  ? isSorted
                    ? activeSortDirection === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`whitespace-nowrap text-left text-[12px] font-medium uppercase tracking-wider ${
                      column.sortable ? 'p-0' : 'px-5 py-3 text-muted-foreground'
                    }`}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(column.key)}
                        aria-label={typeof column.label === 'string' ? t('ui.sortBy', { column: column.label }) : undefined}
                        className={`group flex w-full items-center gap-1.5 whitespace-nowrap px-5 py-3 text-left text-[12px] uppercase tracking-wider transition-colors select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                          isSorted
                            ? 'font-semibold text-foreground'
                            : 'font-medium text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <span>{column.label}</span>
                        <SortArrows active={isSorted} direction={activeSortDirection} />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                        {column.label}
                      </div>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody style={{ borderTop: '1px solid hsl(var(--border))' }}>
            {sortedData.map((row, rowIndex) => {
              const rowKey = getRowKey(row) ?? rowIndex
              const isRowChecked = selectable && rowKey != null && selectedSet.has(rowKey)
              const isSelected = (selectedRowKey != null && rowKey === selectedRowKey) || isRowChecked
              const isKeyboardActive = activeRowIndex === rowIndex
              const menuEntries = buildContextEntries(row, isRowChecked)

              const rowToneClass = isKeyboardActive
                ? 'bg-primary/[0.08] hover:bg-primary/[0.15] dark:bg-primary/15 dark:hover:bg-primary/25 shadow-[inset_3px_0_0_hsl(var(--primary))]'
                : isSelected
                  ? 'bg-primary/[0.06] hover:bg-primary/[0.14] dark:bg-primary/15 dark:hover:bg-primary/25 shadow-[inset_3px_0_0_hsl(var(--primary)/0.65)]'
                  : 'hover:bg-slate-200/75 dark:hover:bg-slate-700/70'

              const trElement = (
                <tr
                  key={rowKey}
                  ref={(el) => {
                    if (el) rowRefs.current.set(rowIndex, el)
                    else rowRefs.current.delete(rowIndex)
                  }}
                  data-state={isSelected ? 'selected' : undefined}
                  className={`${onRowClick ? 'cursor-pointer' : ''} transition-colors duration-150 ${rowToneClass}`}
                  style={{ borderBottom: '1px solid hsl(var(--border))' }}
                  onMouseEnter={() => {
                    hoveredRowIndexRef.current = rowIndex
                  }}
                  onMouseLeave={() => {
                    if (hoveredRowIndexRef.current === rowIndex) {
                      hoveredRowIndexRef.current = null
                    }
                  }}
                  onContextMenuCapture={(e) => {
                    const cellText = e.target?.closest?.('td')?.innerText?.trim() || ''
                    setContextCellText(cellText)
                    if (activeRowIndex != null) setActiveRowIndex(null)
                  }}
                  onClick={() => {
                    if (activeRowIndex != null) setActiveRowIndex(null)
                    if (onRowClick) onRowClick(row)
                  }}
                >
                  {selectable && (
                    <td
                      className="w-11 whitespace-nowrap px-4 py-3.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center">
                        <Checkbox
                          checked={isRowChecked}
                          onCheckedChange={() => handleToggleRow(rowKey)}
                          aria-label={String(row.code || rowKey)}
                        />
                      </div>
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.key} className="whitespace-nowrap px-5 py-3.5 text-[14px] text-foreground">
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              )

              if (menuEntries.length === 0) {
                return trElement
              }

              return (
                <ContextMenu key={rowKey} modal={false}>
                  <ContextMenuTrigger asChild>{trElement}</ContextMenuTrigger>
                  <ContextMenuContent className="w-60">
                    {renderMenuEntries(menuEntries, row)}
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </tbody>
        </table>
      </div>

      {((pagination && totalPages > 1) || displayShortcutBar) && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5 text-foreground"
          style={{ borderColor: 'hsl(var(--border))' }}
        >
          <div className="flex flex-wrap items-center gap-3">
            {pagination && totalPages > 1 && (
              <span className="text-[13px] font-medium text-foreground">
                {t('ui.pageOf', { current: currentPage, total: totalPages })}
              </span>
            )}
            {displayShortcutBar && (
              <button
                type="button"
                onClick={() => setShortcutsModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Keyboard01 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{t('ui.tableShortcutsHint')}</span>
                <kbd className="rounded border border-border bg-muted/70 px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                  ?
                </kbd>
              </button>
            )}
          </div>

          {pagination && totalPages > 1 && (
            <Pagination className="mx-0 w-auto">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    text=""
                    aria-disabled={currentPage === 1}
                    className={currentPage === 1 ? 'pointer-events-none opacity-50' : undefined}
                    onClick={() => currentPage > 1 && onPageChange(currentPage - 1)}
                  />
                </PaginationItem>
                {pageItems.map((item) => {
                  if (item === '…') {
                    pageKey += 1
                    return (
                      <PaginationItem key={`ellipsis-${pageKey}`}>
                        <PaginationEllipsis />
                      </PaginationItem>
                    )
                  }
                  pageKey += 1
                  const isActive = item === currentPage
                  return (
                    <PaginationItem key={`${item}-${pageKey}`}>
                      <PaginationLink
                        isActive={isActive}
                        onClick={() => !isActive && onPageChange(item)}
                        className={!isActive ? 'cursor-pointer' : undefined}
                      >
                        {item}
                      </PaginationLink>
                    </PaginationItem>
                  )
                })}
                <PaginationItem>
                  <PaginationNext
                    text=""
                    aria-disabled={currentPage === totalPages}
                    className={currentPage === totalPages ? 'pointer-events-none opacity-50' : undefined}
                    onClick={() => currentPage < totalPages && onPageChange(currentPage + 1)}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </div>
      )}

      <Modal
        isOpen={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
        title={t('ui.shortcutsTitle')}
        description={t('ui.shortcutsDesc')}
        size="md"
      >
        <div className="space-y-5 text-sm">
          <div>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t('ui.shortcutsNavGroup')}
            </h4>
            <div className="divide-y divide-border rounded-lg border border-border">
              {navShortcutDocs.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4 px-3.5 py-2">
                  <span className="text-foreground">{item.label}</span>
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                    {item.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          {rowShortcutDocs.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t('ui.shortcutsRowGroup')}
              </h4>
              <div className="divide-y divide-border rounded-lg border border-border">
                {rowShortcutDocs.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4 px-3.5 py-2">
                    <span className="text-foreground">{item.label}</span>
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                      {item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}

          {shortcuts.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t('ui.shortcutsPageGroup')}
              </h4>
              <div className="divide-y divide-border rounded-lg border border-border">
                {shortcuts.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4 px-3.5 py-2">
                    <span className="text-foreground">{item.label}</span>
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                      {item.keyLabel || item.key.toUpperCase()}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}