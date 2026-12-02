import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Plus,
  Printer,
  Trash01 as Trash,
  Edit01 as Edit,
  Eye,
  FileCheck01,
  Clock,
  CheckCircle,
  Truck01,
  AlertTriangle,
  Archive,
  XClose,
} from '@untitledui/icons'
import { tachographApi, vehiclesApi } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { useAuth } from '../../context/AuthContext'
import { formatDate } from '../../utils/formatters'
import { downloadFile, generateExportFilename } from '../../utils/parsers'
import { generateDemandPdf } from '../../utils/tachographDemandPdf'
import { daysUntil, todayISO } from '../../utils/tachograph'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import SearchInput from '../../components/ui/SearchInput'
import Select from '../../components/ui/Select'
import Card from '../../components/ui/Card'
import KpiCard from '../../components/ui/KpiCard'
import Table from '../../components/ui/Table'
import Modal, { ConfirmModal } from '../../components/ui/Modal'
import { PageSpinner } from '../../components/ui/Spinner'
import VehicleCombobox, { formatVehicleLabel, rankVehicleMatch } from '../../components/tachograph/VehicleCombobox'
import VehicleMultiPicker from '../../components/tachograph/VehicleMultiPicker'

const SF = { strokeWidth: 1.75, fill: 'none' }

const STATUS_KEYS = {
  open: 'tachograph.demandStatusOpen',
  done: 'tachograph.demandStatusDone',
  closed: 'tachograph.demandStatusClosed',
}

const STATUS_CLASSES = {
  open: 'bg-warning/10 text-warning',
  done: 'bg-primary/10 text-primary',
  closed: 'bg-success/10 text-success',
}

// A demand that carries an operation is completed: the operation is what
// fulfils it. Deriving the status keeps the list honest even when the stored
// value lags behind (older rows, a link written outside the app).
const demandStatus = (row) =>
  row?.operation_id && row?.status !== 'closed' ? 'closed' : row?.status || 'open'

const demandAgeDays = (requestedOn) => {
  const diff = daysUntil(requestedOn)
  return diff == null ? null : -diff
}

const matchesPeriod = (row, period) => {
  if (!period) return true
  const age = demandAgeDays(row?.requested_on)
  if (age == null) return false
  if (period === 'today') return age <= 0
  if (period === '7d') return age <= 7
  if (period === '30d') return age <= 30
  if (period === 'older7d') return age > 7
  if (period === 'older30d') return age > 30
  return true
}

// Toast shown once a status change lands.
const STATUS_TOAST_KEYS = {
  done: 'tachograph.demandMarkedDone',
  closed: 'tachograph.demandMarkedClosed',
}

// A demand line only says what the vehicle needs: a repair or a periodic
// inspection. The precise operation is chosen later, when it is logged.
const KIND_KEYS = {
  reparation: 'tachograph.demandKindRepair',
  visite_periodique: 'tachograph.demandKindPeriodic',
}

let nextDemandItemId = 1
const uid = () => `di-${nextDemandItemId++}`

const emptyItem = (kind = 'reparation', vehicle = null) => ({
  id: uid(),
  kind: kind || 'reparation',
  vehicle_id: vehicle?.id != null ? String(vehicle.id) : '',
  vehicle_query: vehicle ? formatVehicleLabel(vehicle) : '',
})

const emptyForm = (currentUser = null) => ({
  requested_on: todayISO(),
  requested_by: (currentUser?.display_name || currentUser?.username || currentUser?.email || '').trim(),
  chantier: (currentUser?.chantier || '').trim(),
  notes: '',
  items: [emptyItem()],
})

// One demand can cover several vehicles: the sheet lists one line per vehicle.
const demandVehicles = (demand) => {
  const seen = new Map()
  for (const item of demand.items || []) {
    const vehicle = item.vehicle
    if (vehicle?.id != null && !seen.has(vehicle.id)) seen.set(vehicle.id, vehicle)
  }
  return [...seen.values()]
}

export default function TachographDemands() {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const { can, user } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  // A requester holds `addTachographDemands`: send, correct and withdraw their
  // own demands. Operations users keep the same abilities through their
  // operations scopes, since turning a demand into an operation is done here.
  const canCreate = can('addTachographDemands') || can('addTachograph')
  const canEditAny = can('editTachograph')
  const canDeleteAny = can('deleteTachograph')
  const canManageOwnDemand = can('addTachographDemands')
  // Logging the operation itself stays an operations-book action: a requester
  // must never be handed the operations page.
  const canCreateOperation = can('addTachograph')
  // Fleet manager: sees every demand. Everyone else only sees their own.
  const canViewAll = can('viewAllTachographDemands')

  const isDemandOwner = (row) => Boolean(user?.auth_id && row?.created_by === user.auth_id)
  const canEditRow = (row) => canEditAny || (canManageOwnDemand && isDemandOwner(row))
  const canDeleteRow = (row) => canDeleteAny || (canManageOwnDemand && isDemandOwner(row))
  // Requesters can mark their own demand "Traité"; operations users can also mark it.
  const canMarkDoneRow = (row) => canEditAny || canCreateOperation || (canManageOwnDemand && isDemandOwner(row))
  // Fleet manager or operations editor finalises it "Terminé" (if allowed by RLS).
  const canMarkClosedRow = (row) =>
    canEditAny || (canViewAll && (canCreateOperation || (canManageOwnDemand && isDemandOwner(row))))

  const [rows, setRows] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  const [queue, setQueue] = useState('new')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [period, setPeriod] = useState('')
  const [chantierFilter, setChantierFilter] = useState('')
  const [selectedIds, setSelectedIds] = useState(() => new Set())

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(() => emptyForm(user))
  const [batchKind, setBatchKind] = useState('reparation')
  const [saving, setSaving] = useState(false)

  const [viewing, setViewing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const searchInputRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [demandRows, vehicleRows] = await Promise.all([
        // RLS enforces the same rule; passing the owner keeps the query small.
        tachographApi.listDemands(canViewAll ? {} : { createdBy: user?.auth_id }),
        vehiclesApi.listKeys(),
      ])
      setRows(demandRows || [])
      setVehicles(vehicleRows || [])
    } catch (e) {
      console.error('Error loading tachograph demands:', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [canViewAll, user?.auth_id])

  useEffect(() => {
    load()
  }, [load, retryKey])

  // Deep link from the notification bell: /tachograph/demandes?demand=<id>
  useEffect(() => {
    const demandParam = searchParams.get('demand')
    if (!demandParam || loading) return

    const match = rows.find((r) => String(r.id) === String(demandParam))
    if (match) {
      setQueue(demandStatus(match) === 'open' ? 'new' : 'old')
      setViewing(match)
    }

    const next = new URLSearchParams(searchParams)
    next.delete('missing')
    next.delete('demand')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams, loading, rows])

  const kindLabel = useCallback(
    (kind) => t(KIND_KEYS[kind] || KIND_KEYS.reparation),
    [t]
  )

  const kindOptions = useMemo(
    () =>
      Object.entries(KIND_KEYS).map(([value, labelKey]) => ({
        value,
        label: t(labelKey),
      })),
    [t]
  )

  const chantierOptions = useMemo(
    () =>
      [
        ...new Set(
          [
            ...rows.map((r) => (r.chantier || '').trim()),
            (user?.chantier || '').trim(),
          ].filter(Boolean)
        ),
      ]
        .sort((a, b) => a.localeCompare(b))
        .map((c) => ({ value: c, label: c })),
    [rows, user?.chantier]
  )

  const statusCounts = useMemo(() => {
    const counts = { total: 0, open: 0, done: 0, closed: 0, old: 0, recentNew: 0, missingOpOld: 0 }
    for (const row of rows) {
      counts.total += 1
      const s = demandStatus(row)
      if (counts[s] != null) counts[s] += 1
      if (s === 'open') {
        const age = demandAgeDays(row.requested_on)
        if (age != null && age <= 7) counts.recentNew += 1
      } else {
        counts.old += 1
        if (!row.operation_id) counts.missingOpOld += 1
      }
    }
    return counts
  }, [rows])

  const matchesSearchAndSite = useCallback(
    (row, term, site) => {
      if (site && (row.chantier || '').trim() !== site) return false
      if (!term) return true
      const haystack = [
        row.reference,
        row.chantier,
        row.requested_by,
        ...(row.items || []).flatMap((item) => [
          item.vehicle?.code,
          item.vehicle?.registration_plate,
          item.vehicle?.ww_plate,
          kindLabel(item.kind),
        ]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    },
    [kindLabel]
  )

  const newPeriodCounts = useMemo(() => {
    const openRows = rows.filter((r) => demandStatus(r) === 'open')
    return {
      all: openRows.length,
      today: openRows.filter((r) => matchesPeriod(r, 'today')).length,
      '7d': openRows.filter((r) => matchesPeriod(r, '7d')).length,
      '30d': openRows.filter((r) => matchesPeriod(r, '30d')).length,
      older7d: openRows.filter((r) => matchesPeriod(r, 'older7d')).length,
    }
  }, [rows])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((row) => {
      const s = demandStatus(row)
      if (queue === 'new' && s !== 'open') return false
      if (queue === 'old' && s === 'open') return false
      if (queue !== 'new' && status === 'missing_op') {
        if (row.operation_id) return false
      } else if (queue !== 'new' && status && s !== status) {
        return false
      }
      if (!matchesPeriod(row, period)) return false
      return matchesSearchAndSite(row, term, chantierFilter)
    })
  }, [rows, queue, status, period, search, chantierFilter, matchesSearchAndSite])

  const oldSearchMatches = useMemo(() => {
    if (queue !== 'new') return 0
    const term = search.trim().toLowerCase()
    if (!term && !chantierFilter) return 0
    return rows.filter(
      (row) => demandStatus(row) !== 'open' && matchesSearchAndSite(row, term, chantierFilter)
    ).length
  }, [queue, rows, search, chantierFilter, matchesSearchAndSite])

  const switchQueue = (nextQueue, nextStatus = '') => {
    setQueue(nextQueue)
    setStatus(nextStatus)
    setPeriod('')
    setSelectedIds(new Set())
  }

  const matchVehicle = useCallback(
    (value) => {
      const term = String(value || '').trim().toLowerCase()
      if (!term) return null
      return (
        vehicles.find((v) => rankVehicleMatch(v, term) === 0) ||
        null
      )
    },
    [vehicles]
  )

  const updateItem = (index, patch) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }))
  }

  const patchItemVehicle = (index, value) => {
    const match = matchVehicle(value)
    updateItem(index, { vehicle_query: value, vehicle_id: match ? String(match.id) : '' })
  }

  const selectItemVehicle = (index, vehicle) => {
    updateItem(index, {
      vehicle_id: String(vehicle.id),
      vehicle_query: formatVehicleLabel(vehicle),
    })
  }

  const toggleDemandVehicle = (vehicle) => {
    const targetId = String(vehicle.id)
    setForm((prev) => {
      const exists = prev.items.some((item) => String(item.vehicle_id) === targetId)
      if (exists) {
        const remaining = prev.items.filter((item) => String(item.vehicle_id) !== targetId)
        return {
          ...prev,
          items: remaining.length ? remaining : [emptyItem(batchKind)],
        }
      }
      const populated = prev.items.filter((item) => item.vehicle_id || item.vehicle_query.trim())
      return {
        ...prev,
        items: [...populated, emptyItem(batchKind, vehicle)],
      }
    })
  }

  const addManyDemandVehicles = (vehiclesToAdd) => {
    if (!vehiclesToAdd?.length) return
    setForm((prev) => {
      const populated = prev.items.filter((item) => item.vehicle_id || item.vehicle_query.trim())
      const existingIds = new Set(populated.map((item) => String(item.vehicle_id)))
      const additions = vehiclesToAdd
        .filter((v) => !existingIds.has(String(v.id)))
        .map((v) => emptyItem(batchKind, v))
      return {
        ...prev,
        items: [...populated, ...additions],
      }
    })
  }

  const addItem = () =>
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, emptyItem(batchKind)],
    }))

  const removeItem = (index) =>
    setForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== index) : prev.items,
    }))

  const openCreate = useCallback(() => {
    setEditing(null)
    setBatchKind('reparation')
    setForm(emptyForm(user))
    setModalOpen(true)
  }, [user])

  const openEdit = (demand) => {
    const items = [...(demand.items || [])].sort((a, b) => (a.id || 0) - (b.id || 0))
    setEditing(demand)
    setBatchKind(items[0]?.kind || 'reparation')
    setForm({
      requested_on: demand.requested_on || todayISO(),
      requested_by: demand.requested_by || '',
      chantier: demand.chantier || '',
      notes: demand.notes || '',
      items: items.length
        ? items.map((item) => ({
            id: uid(),
            kind: item.kind || 'reparation',
            vehicle_id: item.vehicle_id ? String(item.vehicle_id) : '',
            vehicle_query: item.vehicle ? formatVehicleLabel(item.vehicle) : '',
          }))
        : [emptyItem()],
    })
    setModalOpen(true)
  }

  const closeModal = () => {
    if (saving) return
    setModalOpen(false)
    setEditing(null)
    setBatchKind('reparation')
    setForm(emptyForm(user))
  }

  const handleSave = async () => {
    const items = form.items
      .filter((item) => item.vehicle_id)
      .map((item) => ({ vehicle_id: item.vehicle_id, kind: item.kind }))

    if (!items.length) {
      showToast(t('tachograph.demandItemsRequired'), 'error')
      return
    }
    if (form.items.some((item) => item.vehicle_query && !item.vehicle_id)) {
      showToast(t('tachograph.vehicleNotFound'), 'error')
      return
    }
    if (!form.requested_on) {
      showToast(t('tachograph.requiredFields'), 'error')
      return
    }

    const payload = {
      requested_on: form.requested_on,
      chantier: form.chantier,
      requested_by: form.requested_by,
      notes: form.notes,
      items,
    }

    setSaving(true)
    try {
      if (editing) {
        await tachographApi.updateDemand(editing.id, payload)
      } else {
        await tachographApi.createDemand(payload)
      }
      showToast(t('tachograph.demandSaved'), 'success')
      setModalOpen(false)
      setEditing(null)
      setForm(emptyForm(user))
      load()
    } catch (e) {
      console.error('Error saving tachograph demand:', e)
      showToast(t('tachograph.demandSaveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  // The sheet the worksite keeps. Everything user-facing is translated here so
  // the PDF follows the active UI language.
  const handlePrint = (demand) => {
    try {
      const labels = {
        company: 'SMG Fleet',
        subtitle: t('tachograph.demandPdfSubtitle'),
        date: t('tachograph.demandPdfDate'),
        worksite: t('tachograph.chantier'),
        vehicles: t('tachograph.demandVehicles'),
        requestedBy: t('tachograph.demandRequestedBy'),
        articles: t('tachograph.demandPdfArticles'),
        kind: t('tachograph.demandKindLabel'),
        vehicle: t('tachograph.vehicle'),
        noArticles: t('tachograph.demandPdfNoArticles'),
        notes: t('tachograph.demandPdfNotes'),
        bl: t('tachograph.blNo'),
        bc: t('tachograph.purchaseOrder'),
        signRequester: t('tachograph.demandPdfSignRequester'),
        signReceiver: t('tachograph.demandPdfSignReceiver'),
        generated: t('tachograph.demandPdfGenerated'),
        kindLabel,
      }
      const filename = generateExportFilename(`SMG-Demande-${demand.reference}`, 'pdf')
      downloadFile(generateDemandPdf({ demand, labels }), filename, 'application/pdf')
      showToast(t('tachograph.demandPdfReady'), 'success')
    } catch (e) {
      console.error('Error generating the demand PDF:', e)
      showToast(t('tachograph.demandPdfFailed'), 'error')
    }
  }

  const changeStatus = async (demand, nextStatus) => {
    setBusy(true)
    try {
      await tachographApi.setDemandStatus(demand.id, nextStatus)
      const next = { ...demand, status: nextStatus }
      setRows((prev) => prev.map((row) => (row.id === demand.id ? next : row)))
      setViewing((prev) => (prev && prev.id === demand.id ? next : prev))
      setSelectedIds((prev) => {
        if (!prev.has(demand.id)) return prev
        const copy = new Set(prev)
        copy.delete(demand.id)
        return copy
      })
      showToast(t(STATUS_TOAST_KEYS[nextStatus] || 'tachograph.demandSaveFailed'), 'success')
    } catch (e) {
      console.error('Error updating the demand status:', e)
      showToast(t('tachograph.demandSaveFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const bulkDoneIds = useMemo(
    () =>
      rows
        .filter(
          (r) =>
            selectedIds.has(r.id) && demandStatus(r) === 'open' && canMarkDoneRow(r)
        )
        .map((r) => r.id),
    [rows, selectedIds]
  )

  const bulkClosedIds = useMemo(
    () =>
      rows
        .filter(
          (r) =>
            selectedIds.has(r.id) && demandStatus(r) === 'done' && canMarkClosedRow(r)
        )
        .map((r) => r.id),
    [rows, selectedIds]
  )

  const handleBulkStatus = async (ids, nextStatus) => {
    if (!ids.length) return
    setBusy(true)
    try {
      await tachographApi.bulkSetDemandStatus(ids, nextStatus)
      const idSet = new Set(ids)
      setRows((prev) =>
        prev.map((row) => (idSet.has(row.id) ? { ...row, status: nextStatus } : row))
      )
      setSelectedIds(new Set())
      showToast(
        t(
          nextStatus === 'done'
            ? 'tachograph.demandBulkMarkedDone'
            : 'tachograph.demandBulkMarkedClosed',
          { count: ids.length }
        ),
        'success'
      )
    } catch (e) {
      console.error('Error updating demands status:', e)
      showToast(t('tachograph.demandSaveFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const submitDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await tachographApi.deleteDemand(deleting.id)
      showToast(t('tachograph.demandDeleted'), 'success')
      setDeleting(null)
      setViewing(null)
      load()
    } catch (e) {
      console.error('Error deleting the demand:', e)
      showToast(t('tachograph.demandDeleteFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const statusBadge = (value) => (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        STATUS_CLASSES[value] || STATUS_CLASSES.open
      }`}
    >
      {t(STATUS_KEYS[value] || STATUS_KEYS.open)}
    </span>
  )

  const columns = [
    {
      key: 'reference',
      label: t('tachograph.demandReference'),
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap font-semibold text-foreground">{row.reference}</span>
      ),
    },
    {
      key: 'requested_on',
      label: t('tachograph.demandRequestedOn'),
      sortable: true,
      render: (row) => {
        const age = demandAgeDays(row.requested_on)
        const s = demandStatus(row)
        let ageLabel = null
        if (age != null) {
          if (age <= 0) ageLabel = t('tachograph.demandAgeToday')
          else if (age === 1) ageLabel = t('tachograph.demandAgeYesterday')
          else ageLabel = t('tachograph.demandAgeDaysAgo', { count: age })
        }
        const ageCls =
          s === 'open' && age != null && age <= 7
            ? 'text-brand font-medium'
            : s === 'open' && age != null && age > 7
              ? 'text-warning font-medium'
              : 'text-muted-foreground'
        return (
          <div>
            <span className="whitespace-nowrap tabular-nums text-foreground">
              {formatDate(row.requested_on)}
            </span>
            {ageLabel && (
              <p className={`text-[11px] leading-tight tabular-nums ${ageCls}`}>{ageLabel}</p>
            )}
          </div>
        )
      },
    },
    {
      key: 'vehicle',
      label: t('tachograph.demandVehicles'),
      render: (row) => {
        const list = demandVehicles(row)
        if (!list.length) return <span className="text-muted-foreground">—</span>
        const [first, ...rest] = list
        return (
          <div title={list.map((v) => `${v.code} — ${v.registration_plate}`).join('\n')}>
            <p className="font-medium text-foreground">{first.code}</p>
            <p className="text-[12px] text-muted-foreground">
              {first.registration_plate}
              {rest.length ? (
                <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground">
                  +{rest.length}
                </span>
              ) : null}
            </p>
          </div>
        )
      },
    },
    {
      key: 'kind',
      label: t('tachograph.demandKindLabel'),
      render: (row) => {
        const kinds = [...new Set((row.items || []).map((item) => item.kind || 'reparation'))]
        if (!kinds.length) return <span className="text-muted-foreground">—</span>
        return (
          <div className="flex flex-wrap gap-1">
            {kinds.map((kind) => (
              <span
                key={kind}
                className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary"
              >
                {kindLabel(kind)}
              </span>
            ))}
          </div>
        )
      },
    },
    {
      key: 'chantier',
      label: t('tachograph.chantier'),
      render: (row) =>
        row.chantier ? (
          <span className="text-foreground">{row.chantier}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'requested_by',
      label: t('tachograph.demandRequestedBy'),
      render: (row) =>
        row.requested_by ? (
          <span className="text-foreground">{row.requested_by}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'status',
      label: t('tachograph.demandStatusLabel'),
      render: (row) => statusBadge(demandStatus(row)),
    },
    {
      key: 'actions',
      label: '',
      render: (row) => {
        const s = demandStatus(row)
        const showDoneBtn = s === 'open' && canMarkDoneRow(row)
        const showClosedBtn = s === 'done' && canMarkClosedRow(row)
        return (
          <div className="flex items-center justify-end gap-1">
            {showDoneBtn && (
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation()
                  changeStatus(row, 'done')
                }}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40"
                aria-label={t('tachograph.demandMarkDone')}
                title={t('tachograph.demandMarkDone')}
              >
                <CheckCircle {...SF} className="h-4 w-4" />
              </button>
            )}
            {showClosedBtn && (
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation()
                  changeStatus(row, 'closed')
                }}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-success/10 hover:text-success disabled:opacity-40"
                aria-label={t('tachograph.demandMarkClosed')}
                title={t('tachograph.demandMarkClosed')}
              >
                <CheckCircle {...SF} className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                handlePrint(row)
              }}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={t('tachograph.demandPrint')}
              title={t('tachograph.demandPrint')}
            >
              <Printer {...SF} className="h-4 w-4" />
            </button>
          </div>
        )
      },
    },
  ]

  const getDemandRowActions = (row) => {
    const currentStatus = demandStatus(row)
    const actions = [
      {
        type: 'label',
        label: row.reference,
      },
      {
        id: 'view',
        label: t('tachograph.operationDetails'),
        icon: Eye,
        shortcut: 'Enter',
        onSelect: (r) => setViewing(r),
      },
      {
        id: 'print',
        label: t('tachograph.demandPrint'),
        icon: Printer,
        shortcut: 'P',
        onSelect: (r) => handlePrint(r),
      },
    ]

    const rowCanEdit = canEditRow(row)
    const rowCanDelete = canDeleteRow(row)
    const rowCanMarkDone = currentStatus === 'open' && canMarkDoneRow(row)
    const rowCanMarkClosed = currentStatus === 'done' && canMarkClosedRow(row)

    if (rowCanEdit || (canCreateOperation && !row.operation_id) || rowCanMarkDone || rowCanMarkClosed) {
      actions.push({ type: 'separator' })
    }

    if (rowCanEdit) {
      actions.push({
        id: 'edit',
        label: t('common.edit'),
        icon: Edit,
        shortcut: 'E',
        onSelect: (r) => openEdit(r),
      })
    }

    if (canCreateOperation && !row.operation_id) {
      actions.push({
        id: 'create-operation',
        label: t('tachograph.demandCreateOperation'),
        icon: Truck01,
        shortcut: 'O',
        onSelect: (r) => navigate(`/tachograph?new=1&demand=${r.id}`),
      })
    }

    if (rowCanMarkDone) {
      actions.push({
        id: 'mark-done',
        label: t('tachograph.demandMarkDone'),
        icon: CheckCircle,
        onSelect: (r) => changeStatus(r, 'done'),
      })
    }

    if (rowCanMarkClosed) {
      actions.push({
        id: 'mark-closed',
        label: t('tachograph.demandMarkClosed'),
        icon: CheckCircle,
        onSelect: (r) => changeStatus(r, 'closed'),
      })
    }

    if (rowCanDelete) {
      actions.push({ type: 'separator' })
      actions.push({
        id: 'delete',
        label: t('common.delete'),
        icon: Trash,
        variant: 'destructive',
        shortcut: 'Del',
        keyCode: 'delete',
        onSelect: (r) => setDeleting(r),
      })
    }

    return actions
  }

  const demandShortcuts = [
    {
      key: '/',
      keyLabel: '/',
      label: t('ui.shortcutFocusSearch'),
      onTrigger: () => searchInputRef.current?.focus(),
    },
    ...(canCreate
      ? [
          {
            key: 'n',
            keyLabel: 'N',
            label: t('tachograph.newDemand'),
            onTrigger: () => openCreate(),
          },
        ]
      : []),
  ]

  if (loading) return <PageSpinner message={t('common.loading')} />

  if (error) {
    return (
      <Card>
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <AlertTriangle {...SF} className="h-8 w-8 text-destructive" />
          <p className="text-[15px] font-medium text-foreground">{t('tachograph.demandLoadFailed')}</p>
          <Button variant="outline" onClick={() => setRetryKey((k) => k + 1)}>
            {t('ui.retry')}
          </Button>
        </div>
      </Card>
    )
  }

  const viewedLines = viewing?.items || []

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t('tachograph.demandsTitle')}
          </h1>
          <p className="mt-1 text-[14px] text-muted-foreground">{t('tachograph.demandsSubtitle')}</p>
          {!canViewAll && (
            <p className="mt-1 text-[13px] text-muted-foreground">{t('tachograph.demandsOwnOnly')}</p>
          )}
        </div>
        {canCreate && (
          <Button onClick={openCreate}>
            <Plus {...SF} className="h-4 w-4" />
            {t('tachograph.newDemand')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => switchQueue('new')}
          className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <KpiCard
            title={t('tachograph.demandKpiOpen')}
            value={statusCounts.open}
            icon={Clock}
            iconClassName="bg-warning/10 text-warning"
            className={queue === 'new' ? 'border-brand/50' : 'hover:border-border/80'}
          />
        </button>
        <button
          type="button"
          onClick={() => switchQueue('old', 'done')}
          className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <KpiCard
            title={t('tachograph.demandKpiDone')}
            value={statusCounts.done}
            icon={CheckCircle}
            iconClassName="bg-primary/10 text-primary"
            className={queue === 'old' && status === 'done' ? 'border-brand/50' : 'hover:border-border/80'}
          />
        </button>
        <button
          type="button"
          onClick={() => switchQueue('old', 'closed')}
          className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <KpiCard
            title={t('tachograph.demandKpiClosed')}
            value={statusCounts.closed}
            icon={CheckCircle}
            iconClassName="bg-success/10 text-success"
            className={queue === 'old' && status === 'closed' ? 'border-brand/50' : 'hover:border-border/80'}
          />
        </button>
        <button
          type="button"
          onClick={() => switchQueue('all')}
          className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <KpiCard
            title={t('tachograph.demandKpiTotal')}
            value={statusCounts.total}
            icon={FileCheck01}
            iconClassName="bg-primary/10 text-primary"
            className={queue === 'all' ? 'border-brand/50' : 'hover:border-border/80'}
          />
        </button>
      </div>

      <Card padding={false} className="min-w-0 space-y-3 p-3.5 sm:p-4">
        {/* Primary separation: New incoming queue vs Old processed/completed archive */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div
            className="flex max-w-full overflow-x-auto no-scrollbar sm:inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
            role="tablist"
            aria-label={t('tachograph.demandStatusLabel')}
          >
            {[
              {
                id: 'new',
                label: t('tachograph.demandQueueNew'),
                count: statusCounts.open,
                icon: Clock,
              },
              {
                id: 'old',
                label: t('tachograph.demandQueueOld'),
                count: statusCounts.old,
                icon: Archive,
              },
              {
                id: 'all',
                label: t('tachograph.demandQueueAll'),
                count: statusCounts.total,
                icon: null,
              },
            ].map((tab) => {
              const active = queue === tab.id
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchQueue(tab.id)}
                  className={`flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                    active
                      ? 'bg-brand text-brand-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
                  }`}
                >
                  {Icon && <Icon {...SF} className="h-4 w-4 shrink-0" />}
                  <span>{tab.label}</span>
                  <span
                    className={`tabular-nums text-[12px] ${
                      active ? 'text-brand-foreground/85' : 'text-muted-foreground'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground tabular-nums">
            <span>{t('tachograph.demandCount', { count: filtered.length })}</span>
            {queue === 'new' && statusCounts.recentNew > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground">
                  {t('tachograph.demandRecentCount', { count: statusCounts.recentNew })}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Sub-filters: Recency window for New demands, Status breakdown for Old/All */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {queue === 'new' ? (
            <div
              className="flex max-w-full overflow-x-auto no-scrollbar sm:inline-flex sm:flex-wrap items-center gap-0.5 rounded-lg border border-border bg-muted/30 p-0.5"
              role="group"
              aria-label={t('tachograph.demandPeriodAll')}
            >
              {[
                { value: '', label: t('tachograph.demandPeriodAll'), count: newPeriodCounts.all },
                { value: 'today', label: t('tachograph.demandPeriodToday'), count: newPeriodCounts.today },
                { value: '7d', label: t('tachograph.demandPeriod7d'), count: newPeriodCounts['7d'] },
                { value: '30d', label: t('tachograph.demandPeriod30d'), count: newPeriodCounts['30d'] },
                { value: 'older7d', label: t('tachograph.demandPeriodOlder7d'), count: newPeriodCounts.older7d },
              ].map((opt) => {
                const active = period === opt.value
                return (
                  <button
                    key={opt.value || 'all-dates'}
                    type="button"
                    onClick={() => setPeriod(opt.value)}
                    aria-pressed={active}
                    className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                      active
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="tabular-nums text-[11px] text-muted-foreground">
                      {opt.count}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div
              className="flex max-w-full overflow-x-auto no-scrollbar sm:inline-flex sm:flex-wrap items-center gap-0.5 rounded-lg border border-border bg-muted/30 p-0.5"
              role="group"
              aria-label={t('tachograph.demandStatusLabel')}
            >
              {(queue === 'old'
                ? [
                    { value: '', label: t('tachograph.demandFilterAll'), count: statusCounts.old },
                    { value: 'done', label: t('tachograph.demandStatusDone'), count: statusCounts.done },
                    { value: 'closed', label: t('tachograph.demandStatusClosed'), count: statusCounts.closed },
                    ...(statusCounts.missingOpOld > 0
                      ? [
                          {
                            value: 'missing_op',
                            label: t('tachograph.demandFilterMissingOp'),
                            count: statusCounts.missingOpOld,
                          },
                        ]
                      : []),
                  ]
                : [
                    { value: '', label: t('tachograph.demandFilterAll'), count: statusCounts.total },
                    { value: 'open', label: t('tachograph.demandStatusOpen'), count: statusCounts.open },
                    { value: 'done', label: t('tachograph.demandStatusDone'), count: statusCounts.done },
                    { value: 'closed', label: t('tachograph.demandStatusClosed'), count: statusCounts.closed },
                  ]
              ).map((opt) => {
                const active = status === opt.value
                return (
                  <button
                    key={opt.value || 'all-status'}
                    type="button"
                    onClick={() => setStatus(opt.value)}
                    aria-pressed={active}
                    className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                      active
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="tabular-nums text-[11px] text-muted-foreground">
                      {opt.count}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <SearchInput
              ref={searchInputRef}
              placeholder={t('tachograph.demandSearchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onSearch={(val) => setSearch(val)}
              clearLabel={t('common.close')}
            />
          </div>
          {queue !== 'new' && (
            <div className="w-full sm:w-44">
              <Select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                aria-label={t('tachograph.demandPeriodAll')}
                showAll
                allLabel={t('tachograph.demandPeriodAll')}
                options={[
                  { value: 'today', label: t('tachograph.demandPeriodToday') },
                  { value: '7d', label: t('tachograph.demandPeriod7d') },
                  { value: '30d', label: t('tachograph.demandPeriod30d') },
                  { value: 'older30d', label: t('tachograph.demandPeriodOlder30d') },
                ]}
              />
            </div>
          )}
          {chantierOptions.length > 0 && (
            <div className="w-full sm:w-48">
              <Select
                value={chantierFilter}
                onChange={(e) => setChantierFilter(e.target.value)}
                aria-label={t('tachograph.chantier')}
                showAll
                allLabel={t('tachograph.demandAllChantiers')}
                options={chantierOptions}
              />
            </div>
          )}
        </div>
      </Card>

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
          <span className="text-sm font-medium tabular-nums text-foreground">
            {t('tachograph.demandSelectedCount', { count: selectedIds.size })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {bulkDoneIds.length > 0 && (
              <Button
                size="sm"
                loading={busy}
                onClick={() => handleBulkStatus(bulkDoneIds, 'done')}
              >
                <CheckCircle {...SF} className="h-4 w-4" />
                {t('tachograph.demandBulkMarkDone')}
              </Button>
            )}
            {bulkClosedIds.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                loading={busy}
                onClick={() => handleBulkStatus(bulkClosedIds, 'closed')}
              >
                <CheckCircle {...SF} className="h-4 w-4" />
                {t('tachograph.demandBulkMarkClosed')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setSelectedIds(new Set())}
            >
              <XClose {...SF} className="h-4 w-4" />
              {t('tachograph.demandClearSelection')}
            </Button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
          <p className="text-sm font-medium text-foreground">
            {search.trim() || chantierFilter || period || status
              ? t('tachograph.demandFilteredEmpty')
              : queue === 'new'
                ? t('tachograph.demandNewEmpty')
                : queue === 'old'
                  ? t('tachograph.demandOldEmpty')
                  : t('tachograph.demandEmpty')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {queue === 'new' && period && (
              <Button variant="outline" size="sm" onClick={() => setPeriod('')}>
                {t('tachograph.demandShowAllNew')}
              </Button>
            )}
            {(search.trim() || chantierFilter || status) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch('')
                  setChantierFilter('')
                  setStatus('')
                  setPeriod('')
                }}
              >
                {t('tachograph.demandResetFilters')}
              </Button>
            )}
            {queue === 'new' && oldSearchMatches > 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => switchQueue('old')}
              >
                {t('tachograph.demandViewOldMatches', { count: oldSearchMatches })}
              </Button>
            )}
            {queue === 'new' && !search.trim() && !chantierFilter && !period && statusCounts.old > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => switchQueue('old')}
              >
                {t('tachograph.demandViewOldBtn')}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <Table
          columns={columns}
          data={filtered}
          emptyMessage={t('tachograph.demandEmpty')}
          onRowClick={setViewing}
          selectable={canEditAny || canCreateOperation || canManageOwnDemand}
          selectedKeys={selectedIds}
          onSelectionChange={setSelectedIds}
          getRowActions={getDemandRowActions}
          getRowCopyText={(row) => row.reference}
          shortcuts={demandShortcuts}
        />
      )}

      {/* Create / edit: the request itself — one or more vehicles, and what each needs. */}
      <Modal
        isOpen={modalOpen}
        onClose={closeModal}
        title={editing ? t('tachograph.editDemand') : t('tachograph.newDemand')}
        size="xl"
        scrollable
        headerCls="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-6 sm:py-4"
        bodyCls="p-4 sm:p-6 text-muted-foreground"
        footerCls="flex flex-wrap items-center justify-end gap-2 sm:gap-3 border-t border-border px-4 py-3.5 sm:px-6 sm:py-4"
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSave} loading={saving}>
              {editing ? t('common.update') : t('common.create')}
            </Button>
          </>
        }
      >
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <Input
              label={t('tachograph.demandRequestedOn')}
              type="date"
              required
              value={form.requested_on}
              onChange={(e) => setForm({ ...form, requested_on: e.target.value })}
            />
          </div>
          <div className="min-w-0">
            <Input
              label={t('tachograph.demandRequestedBy')}
              value={form.requested_by}
              onChange={(e) => setForm({ ...form, requested_by: e.target.value })}
              placeholder={t('tachograph.demandRequestedByPlaceholder')}
            />
          </div>
          <div className="min-w-0">
            <Input
              label={t('tachograph.chantier')}
              list="demand-chantiers"
              autoComplete="off"
              value={form.chantier}
              onChange={(e) => setForm({ ...form, chantier: e.target.value })}
              placeholder={t('tachograph.chantierPlaceholder')}
            />
            <datalist id="demand-chantiers">
              {chantierOptions.map((option) => (
                <option key={option.value} value={option.value} />
              ))}
            </datalist>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <Input
              label={t('common.notes')}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={t('common.optionalNotes')}
            />
          </div>

          <div className="min-w-0 border-t border-border pt-4 sm:col-span-2">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label className="block text-[13px] font-medium text-muted-foreground">
                {t('tachograph.demandLines')}
                <span className="ml-1 text-destructive">*</span>
              </label>
              <Button type="button" variant="outline" size="sm" onClick={addItem}>
                <Plus {...SF} className="h-4 w-4" />
                {t('tachograph.demandAddLine')}
              </Button>
            </div>
            <p className="mb-3 text-[12px] text-muted-foreground">{t('tachograph.demandLineHint')}</p>

            {/* Quick multi-vehicle selector: search by code/letters/plate and pick multiple vehicles at once */}
            <div className="mb-3 flex flex-col gap-2 rounded-lg border border-border bg-muted/25 p-3 sm:flex-row sm:items-center">
              <div className="w-full min-w-0 sm:w-44 sm:shrink-0">
                <Select
                  options={kindOptions}
                  value={batchKind}
                  onChange={(e) => setBatchKind(e.target.value)}
                  aria-label={t('tachograph.demandKindLabel')}
                />
              </div>
              <div className="min-w-0 flex-1">
                <VehicleMultiPicker
                  vehicles={vehicles}
                  selectedIds={form.items.map((item) => item.vehicle_id).filter(Boolean)}
                  onToggleVehicle={toggleDemandVehicle}
                  onSelectMany={addManyDemandVehicles}
                  placeholder={t('tachograph.addVehiclesPlaceholder')}
                  ariaLabel={t('tachograph.demandVehicles')}
                  selectedCountText={
                    form.items.filter((item) => item.vehicle_id).length > 0
                      ? t('tachograph.vehiclesSelectedCount', {
                          count: form.items.filter((item) => item.vehicle_id).length,
                        })
                      : ''
                  }
                  addAllMatchingLabel={(count) =>
                    t('tachograph.addAllMatchingVehicles', { count })
                  }
                  noMatchesText={t('tachograph.noVehiclesFound')}
                  doneLabel={t('common.close')}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {form.items.map((item, index) => (
                <div key={item.id || index} className="min-w-0 rounded-lg border border-border bg-muted/15 p-3">
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
                    <div className="flex min-w-0 items-center gap-2 sm:w-44 sm:shrink-0">
                      <div className="min-w-0 flex-1">
                        <Select
                          options={kindOptions}
                          value={item.kind}
                          onChange={(e) => updateItem(index, { kind: e.target.value })}
                          aria-label={t('tachograph.demandKindLabel')}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        disabled={form.items.length === 1}
                        className="flex h-[44px] w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 sm:hidden"
                        aria-label={t('common.delete')}
                        title={t('common.delete')}
                      >
                        <Trash {...SF} className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="min-w-0 flex-1">
                      <VehicleCombobox
                        vehicles={vehicles}
                        value={item.vehicle_query}
                        selectedId={item.vehicle_id}
                        onChange={(val) => patchItemVehicle(index, val)}
                        onSelectVehicle={(v) => selectItemVehicle(index, v)}
                        placeholder={t('tachograph.pickVehicleSearch')}
                        ariaLabel={t('tachograph.vehicle')}
                        notFoundText={t('tachograph.vehicleNotFound')}
                        emptyText={t('tachograph.noVehiclesFound')}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(index)}
                      disabled={form.items.length === 1}
                      className="hidden h-[44px] w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 sm:flex"
                      aria-label={t('common.delete')}
                      title={t('common.delete')}
                    >
                      <Trash {...SF} className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      {/* Detail: what the worksite asked for, and the next step. */}
      <Modal
        isOpen={!!viewing}
        onClose={() => !busy && setViewing(null)}
        title={viewing ? viewing.reference : ''}
        description={viewing ? formatDate(viewing.requested_on) : ''}
        size="xl"
        scrollable
        bodyCls="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 text-muted-foreground"
        footerCls="flex flex-col gap-3 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
        footer={
          viewing ? (
            <>
              {canDeleteRow(viewing) ? (
                <Button
                  variant="dangerOutline"
                  size="sm"
                  onClick={() => setDeleting(viewing)}
                  disabled={busy}
                  className="w-full sm:w-auto"
                >
                  <Trash {...SF} className="h-4 w-4" />
                  {t('common.delete')}
                </Button>
              ) : (
                <span className="hidden sm:block" />
              )}
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handlePrint(viewing)}
                  className="flex-1 sm:flex-none"
                >
                  <Printer {...SF} className="h-4 w-4" />
                  {t('tachograph.demandPrint')}
                </Button>
                {canEditRow(viewing) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const demand = viewing
                      setViewing(null)
                      openEdit(demand)
                    }}
                    className="flex-1 sm:flex-none"
                  >
                    <Edit {...SF} className="h-4 w-4" />
                    {t('common.edit')}
                  </Button>
                )}
                {/* The requester marks the demand processed (Traité)… */}
                {demandStatus(viewing) === 'open' && canMarkDoneRow(viewing) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    onClick={() => changeStatus(viewing, 'done')}
                    className="flex-1 sm:flex-none"
                  >
                    <CheckCircle {...SF} className="h-4 w-4" />
                    {t('tachograph.demandMarkDone')}
                  </Button>
                )}
                {/* …then the fleet manager finalises it (Terminé). */}
                {demandStatus(viewing) === 'done' && canMarkClosedRow(viewing) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy}
                    onClick={() => changeStatus(viewing, 'closed')}
                    className="flex-1 sm:flex-none"
                  >
                    <CheckCircle {...SF} className="h-4 w-4" />
                    {t('tachograph.demandMarkClosed')}
                  </Button>
                )}
              </div>
            </>
          ) : null
        }
      >
        {viewing && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              {statusBadge(demandStatus(viewing))}
              {viewing.operation_id ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  <Truck01 {...SF} className="h-3 w-3" />
                  {t('tachograph.demandOperationDone')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  <Clock {...SF} className="h-3 w-3" />
                  {t('tachograph.demandNoOperation')}
                </span>
              )}
            </div>

            <dl className="grid gap-x-6 gap-y-4 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('tachograph.chantier')}
                </dt>
                <dd className="mt-0.5 text-[14px] font-medium text-foreground">
                  {viewing.chantier || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('tachograph.demandRequestedBy')}
                </dt>
                <dd className="mt-0.5 text-[14px] font-medium text-foreground">
                  {viewing.requested_by || '—'}
                </dd>
              </div>
              {viewing.operation_id ? (
                <>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('tachograph.blNo')}
                    </dt>
                    <dd className="mt-0.5 text-[14px] font-medium text-foreground">
                      {viewing.operation?.reference || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('tachograph.purchaseOrder')}
                    </dt>
                    <dd className="mt-0.5 text-[14px] font-medium text-foreground">
                      {viewing.operation?.purchase_order || '—'}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>

            <section>
              <h4 className="mb-2 text-[13px] font-semibold text-foreground">
                {t('tachograph.demandLines')}
              </h4>
              <div className="overflow-hidden rounded-lg border border-border">
                <table className="min-w-full">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t('tachograph.demandKindLabel')}
                      </th>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t('tachograph.vehicle')}
                      </th>
                    </tr>
                  </thead>
                  <tbody style={{ borderTop: '1px solid hsl(var(--border))' }}>
                    {viewedLines.map((line, index) => (
                      <tr
                        key={line.id ?? index}
                        className="transition-colors hover:bg-slate-200/75 dark:hover:bg-slate-700/70"
                        style={{ borderBottom: '1px solid hsl(var(--border))' }}
                      >
                        <td className="px-3 py-2 text-[14px] text-foreground">
                          {kindLabel(line.kind)}
                        </td>
                        <td className="px-3 py-2 text-[14px] text-foreground">
                          {line.vehicle ? (
                            <span>
                              <span className="font-medium">{line.vehicle.code}</span>
                              <span className="ml-1.5 text-[12px] text-muted-foreground">
                                {line.vehicle.registration_plate}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {viewing.notes ? (
              <section>
                <h4 className="text-[13px] font-semibold text-foreground">{t('common.notes')}</h4>
                <p className="mt-1 whitespace-pre-line break-words text-[14px] text-muted-foreground">
                  {viewing.notes}
                </p>
              </section>
            ) : null}

            {/* No operation yet: hand the demand to the operations book. */}
            {canCreateOperation && !viewing.operation_id && (
              <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-foreground">
                    {t('tachograph.demandNoOperation')}
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    {t('tachograph.demandCreateOperationHint')}
                  </p>
                </div>
                <Button
                  onClick={() => navigate(`/tachograph?new=1&demand=${viewing.id}`)}
                  className="shrink-0"
                >
                  <Truck01 {...SF} className="h-4 w-4" />
                  {t('tachograph.demandCreateOperation')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => !busy && setDeleting(null)}
        onConfirm={submitDelete}
        title={t('tachograph.demandDeleteTitle')}
        message={t('tachograph.demandDeleteConfirm', { reference: deleting?.reference || '' })}
        confirmText={t('common.delete')}
        loading={busy}
      />
    </div>
  )
}
