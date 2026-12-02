import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Plus,
  Edit01 as Edit,
  Trash01 as Trash,
  Eye,
  Tool01,
  Coins01,
  CreditCard01,
  AlertTriangle,
  Building01,
  Download01 as Download,
  FileCheck01,
  Truck01,
  XClose,
  Copy01 as Duplicate,
} from '@untitledui/icons'
import { tachographApi, vehiclesApi } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import { useAuth } from '../../context/AuthContext'
import { formatCurrency, formatDate } from '../../utils/formatters'
import { generateExcel, downloadFile, generateExportFilename } from '../../utils/parsers'
import { todayISO, operationTypeLabel, daysUntil } from '../../utils/tachograph'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import SearchInput from '../../components/ui/SearchInput'
import Select from '../../components/ui/Select'
import Card from '../../components/ui/Card'
import KpiCard from '../../components/ui/KpiCard'
import Table from '../../components/ui/Table'
import Modal, { ConfirmModal } from '../../components/ui/Modal'
import EmptyState from '../../components/ui/EmptyState'
import { PageSpinner } from '../../components/ui/Spinner'
import ArticleCombobox from '../../components/tachograph/ArticleCombobox'
import VehicleCombobox, { formatVehicleLabel } from '../../components/tachograph/VehicleCombobox'
import VehicleMultiPicker from '../../components/tachograph/VehicleMultiPicker'

const SF = { strokeWidth: 1.75, fill: 'none' }

// Line prices are HT and VAT is 20%. The rate is stored on each operation so a
// future change never rewrites past amounts.
const VAT_RATE = 20

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100

const slugifyArticleCode = (name) => {
  const base = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return base || 'operation'
}

const totalsOf = (ht, rate = VAT_RATE) => {
  const amountHT = Number(ht) || 0
  const vat = round2((amountHT * (Number(rate) || 0)) / 100)
  return { ht: amountHT, vat, ttc: round2(amountHT + vat) }
}

// Operations saved before multi-line support have no lines: their header price
// and article stand in for the single line.
const rowLines = (row) =>
  row.items?.length
    ? row.items
    : row.operation_type_id || row.price_paid != null
      ? [{ operation_type_id: row.operation_type_id, price: row.price_paid, operation_type: row.operation_type, vehicle: row.vehicle }]
      : []

const rowHT = (row) => rowLines(row).reduce((sum, line) => sum + (Number(line.price) || 0), 0)

const hasDeliveryNote = (row) => Boolean(String(row.reference || '').trim())
const hasPurchaseOrder = (row) => Boolean(String(row.purchase_order || '').trim())
const hasMissingDocs = (row) => !hasDeliveryNote(row) || !hasPurchaseOrder(row)

// Days elapsed since the operation; a future date counts as zero.
const ageInDays = (row) => Math.max(0, -(daysUntil(row.performed_on) ?? 0))

// "2026-11" -> "Novembre 2026".
const monthLabel = (value, language) => {
  const [y, m] = String(value || '').split('-').map(Number)
  if (!y || !m) return value
  const label = new Date(y, m - 1, 1).toLocaleDateString(language, {
    month: 'long',
    year: 'numeric',
  })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

// An operation can cover several vehicles: one line per vehicle. Lines saved
// before per-line vehicles fall back to the operation's own vehicle.
const rowVehicles = (row) => {
  const seen = new Map()
  for (const line of rowLines(row)) {
    const vehicle = line.vehicle || row.vehicle
    if (vehicle?.id != null && !seen.has(vehicle.id)) seen.set(vehicle.id, vehicle)
  }
  if (!seen.size && row.vehicle) seen.set(row.vehicle.id, row.vehicle)
  return [...seen.values()]
}

let nextLocalId = 1
const uid = () => `k-${nextLocalId++}`

const emptyVehicleArticle = () => ({
  id: uid(),
  operation_type_id: '',
  type_query: '',
  quantity: '1',
  unit_price: '',
  price_auto: false,
})

const emptyVehicleGroup = (vehicle = null) => ({
  id: uid(),
  vehicle_id: vehicle ? String(vehicle.id) : '',
  vehicle_query: vehicle ? formatVehicleLabel(vehicle) : '',
  articles: [emptyVehicleArticle()],
})

const emptyArticleGroup = (preselectedVehicles = []) => ({
  id: uid(),
  operation_type_id: '',
  type_query: '',
  unit_price: '',
  price_auto: false,
  vehicles: preselectedVehicles.map((v) => ({
    id: uid(),
    vehicle_id: String(v.id),
    vehicle_query: formatVehicleLabel(v),
  })),
})

const itemTotal = (item) =>
  round2((Number(item.quantity) || 0) * (Number(item.unit_price) || 0))

// 1 -> "1", 1.5 -> "1.50".
const formatQty = (value) => {
  const qty = Number(value ?? 1)
  if (!Number.isFinite(qty)) return '—'
  return qty % 1 === 0 ? String(qty) : qty.toFixed(2)
}

const flattenVehicleGroups = (vehicleGroups = []) => {
  const out = []
  for (const vg of vehicleGroups) {
    for (const art of vg.articles || []) {
      out.push({
        vehicle_id: vg.vehicle_id || '',
        vehicle_query: vg.vehicle_query || '',
        operation_type_id: art.operation_type_id || '',
        type_query: art.type_query || '',
        quantity: art.quantity ?? '1',
        unit_price: art.unit_price ?? '',
        price_auto: Boolean(art.price_auto),
      })
    }
  }
  return out
}

const flattenArticleGroups = (articleGroups = []) => {
  const out = []
  for (const ag of articleGroups) {
    if (!ag.vehicles?.length) {
      if (ag.operation_type_id || ag.type_query) {
        out.push({
          vehicle_id: '',
          vehicle_query: '',
          operation_type_id: ag.operation_type_id || '',
          type_query: ag.type_query || '',
          quantity: '1',
          unit_price: ag.unit_price ?? '',
          price_auto: Boolean(ag.price_auto),
        })
      }
      continue
    }
    for (const v of ag.vehicles) {
      out.push({
        vehicle_id: v.vehicle_id || '',
        vehicle_query: v.vehicle_query || '',
        operation_type_id: ag.operation_type_id || '',
        type_query: ag.type_query || '',
        quantity: '1',
        unit_price: ag.unit_price ?? '',
        price_auto: Boolean(ag.price_auto),
      })
    }
  }
  return out
}

const buildVehicleGroupsFromFlat = (flatLines = []) => {
  const meaningful = flatLines.filter(
    (l) => l.vehicle_id || l.vehicle_query || l.operation_type_id || l.type_query || l.unit_price !== ''
  )
  if (!meaningful.length) return [emptyVehicleGroup()]

  const grouped = new Map()
  for (const l of meaningful) {
    const key = l.vehicle_id
      ? `id:${l.vehicle_id}`
      : l.vehicle_query
        ? `q:${String(l.vehicle_query).trim().toLowerCase()}`
        : '__none__'
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: uid(),
        vehicle_id: l.vehicle_id || '',
        vehicle_query: l.vehicle_query || '',
        articles: [],
      })
    }
    if (l.operation_type_id || l.type_query || l.unit_price !== '') {
      grouped.get(key).articles.push({
        id: uid(),
        operation_type_id: l.operation_type_id || '',
        type_query: l.type_query || '',
        quantity: l.quantity ?? '1',
        unit_price: l.unit_price ?? '',
        price_auto: Boolean(l.price_auto),
      })
    }
  }

  return [...grouped.values()].map((vg) => ({
    ...vg,
    articles: vg.articles.length ? vg.articles : [emptyVehicleArticle()],
  }))
}

const buildArticleGroupsFromFlat = (flatLines = []) => {
  const meaningful = flatLines.filter(
    (l) => l.vehicle_id || l.vehicle_query || l.operation_type_id || l.type_query || l.unit_price !== ''
  )
  if (!meaningful.length) return [emptyArticleGroup()]

  const grouped = new Map()
  for (const l of meaningful) {
    const key = l.operation_type_id
      ? `id:${l.operation_type_id}`
      : l.type_query
        ? `q:${String(l.type_query).trim().toLowerCase()}`
        : '__none__'
    if (!grouped.has(key)) {
      grouped.set(key, {
        operation_type_id: l.operation_type_id || '',
        type_query: l.type_query || '',
        lines: [],
      })
    }
    grouped.get(key).lines.push(l)
  }

  return [...grouped.values()].map((g) => {
    const vehicleLines = g.lines.filter((l) => l.vehicle_id || l.vehicle_query)
    const firstPriced = g.lines.find((l) => l.unit_price !== '' && l.unit_price != null)
    const unitPrice = firstPriced ? String(firstPriced.unit_price) : ''
    const priceAuto = g.lines.some((l) => l.price_auto)

    return {
      id: uid(),
      operation_type_id: g.operation_type_id,
      type_query: g.type_query,
      unit_price: unitPrice,
      price_auto: priceAuto,
      vehicles: vehicleLines.map((l) => ({
        id: uid(),
        vehicle_id: l.vehicle_id || '',
        vehicle_query: l.vehicle_query || '',
      })),
    }
  })
}

const detectEntryMode = (flatLines = []) => {
  const uniqueVehicles = new Set(flatLines.map((l) => l.vehicle_id).filter(Boolean))
  const uniqueArticles = new Set(flatLines.map((l) => l.operation_type_id).filter(Boolean))
  if (uniqueVehicles.size <= 1) return 'by_vehicle'
  const allQtyOne = flatLines.every((l) => Number(l.quantity ?? 1) === 1)
  const pricesByArticle = new Map()
  for (const l of flatLines) {
    const k = l.operation_type_id || ''
    if (!pricesByArticle.has(k)) pricesByArticle.set(k, new Set())
    pricesByArticle.get(k).add(Number(l.unit_price ?? 0))
  }
  const samePricePerArticle = [...pricesByArticle.values()].every((set) => set.size <= 1)
  if (allQtyOne && samePricePerArticle && (uniqueArticles.size <= 1 || uniqueVehicles.size > uniqueArticles.size)) {
    return 'by_article'
  }
  return 'by_vehicle'
}

const emptyForm = (vehicle = null) => ({
  supplier_id: '',
  performed_on: todayISO(),
  entryMode: 'by_vehicle',
  vehicleGroups: [emptyVehicleGroup(vehicle)],
  articleGroups: [emptyArticleGroup(vehicle ? [vehicle] : [])],
  chantier: '',
  reference: '',
  purchase_order: '',
  notes: '',
  // Set when the form was opened from a demand (bon de demande).
  demand_id: '',
})

export default function TachographOperations() {
  const { t, i18n } = useTranslation()
  const { showToast } = useToast()
  const { can } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const canCreate = can('addTachograph')
  const canEdit = can('editTachograph')
  const canDelete = can('deleteTachograph')
  const canCreateArticle = canCreate || canEdit || can('manageTypes')

  const [rows, setRows] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [types, setTypes] = useState([])
  const [tariffs, setTariffs] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  const [search, setSearch] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [operationTypeId, setOperationTypeId] = useState('')
  const [chantier, setChantier] = useState('')
  const [month, setMonth] = useState('')
  const [year, setYear] = useState('')
  const [docFilter, setDocFilter] = useState('')
  const [viewing, setViewing] = useState(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm())
  // The demand the form was opened from, shown as a banner in the modal.
  const [linkedDemand, setLinkedDemand] = useState(null)
  const [duplicatedFrom, setDuplicatedFrom] = useState(null)
  const demandLinkRef = useRef('')
  const searchInputRef = useRef(null)
  const [saving, setSaving] = useState(false)
  const [creatingArticleTarget, setCreatingArticleTarget] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [deletingBusy, setDeletingBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [operations, supplierRows, typeRows, tariffRows, vehicleRows] = await Promise.all([
        tachographApi.listOperations(),
        tachographApi.listSuppliers(),
        tachographApi.listOperationTypes(),
        tachographApi.listTariffs(),
        vehiclesApi.listKeys(),
      ])
      setRows(operations || [])
      setSuppliers(supplierRows || [])
      setTypes(typeRows || [])
      setTariffs(tariffRows || [])
      setVehicles(vehicleRows || [])
    } catch (e) {
      console.error('Error loading tachograph operations:', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, retryKey])

  const openCreate = useCallback((vehicleId = '') => {
    const vehicle = vehicles.find((v) => String(v.id) === String(vehicleId)) || null
    setEditing(null)
    setLinkedDemand(null)
    setDuplicatedFrom(null)
    demandLinkRef.current = ''
    setForm(emptyForm(vehicle))
    setModalOpen(true)
  }, [vehicles])

  // Deep link from the due page: /tachograph?new=1&vehicle=<id>
  // and from a demand: /tachograph?new=1&demand=<id>. A demand prefills the
  // vehicle, worksite and request, so the operation it becomes is never typed
  // twice. The article itself is always chosen on the operation.
  useEffect(() => {
    if (loading) return
    if (searchParams.get('new') !== '1') return

    const demandId = searchParams.get('demand')
    const vehicleId = searchParams.get('vehicle') || ''

    const next = new URLSearchParams(searchParams)
    next.delete('new')
    next.delete('vehicle')
    next.delete('demand')
    setSearchParams(next, { replace: true })

    if (!demandId) {
      openCreate(vehicleId)
      return
    }
    // Guard against a second fetch for the same demand (params are cleared
    // above, so this only matters if the link is followed twice).
    if (demandLinkRef.current === String(demandId)) return
    demandLinkRef.current = String(demandId)

    // The link is consumed above (the params are cleared), so no cancellation
    // flag: an effect re-run on the cleared params returns before this point and
    // the in-flight fetch must still be allowed to open the form.
    tachographApi
      .getDemand(demandId)
      .then((demand) => {
        if (!demand) return
        const lines = [...(demand.items || [])].sort((a, b) => (a.id || 0) - (b.id || 0))
        const flat = lines.map((line) => ({
          // The precise article is chosen here, not on the demand.
          operation_type_id: '',
          type_query: '',
          vehicle_id: line.vehicle_id ? String(line.vehicle_id) : '',
          vehicle_query: line.vehicle ? formatVehicleLabel(line.vehicle) : '',
          quantity: '1',
          unit_price: '',
          price_auto: false,
        }))
        const uniqueVehicles = new Set(flat.map((l) => l.vehicle_id).filter(Boolean))
        const preferredMode = uniqueVehicles.size > 1 ? 'by_article' : 'by_vehicle'

        setEditing(null)
        setLinkedDemand(demand)
        setDuplicatedFrom(null)
        setForm({
          supplier_id: '',
          performed_on: todayISO(),
          entryMode: preferredMode,
          vehicleGroups: buildVehicleGroupsFromFlat(flat),
          articleGroups: buildArticleGroupsFromFlat(flat),
          chantier: demand.chantier || '',
          reference: '',
          purchase_order: '',
          notes: demand.notes || '',
          demand_id: String(demand.id),
        })
        setModalOpen(true)
      })
      .catch((e) => {
        console.error('Error loading the demand for the operation form:', e)
        showToast(t('tachograph.demandLoadFailed'), 'error')
      })
  }, [loading, searchParams, setSearchParams, openCreate, showToast, t])

  // Deep links from the notification bell:
  // /tachograph?missing=docs|bl|bc&op=<id> or /tachograph?bc=missing|present
  useEffect(() => {
    const missingParam = searchParams.get('missing')
    const bcParam = searchParams.get('bc')
    const opParam = searchParams.get('op')
    if (!missingParam && !bcParam && !opParam) return

    if (missingParam === 'docs') setDocFilter('missing_docs')
    else if (missingParam === 'bl') setDocFilter('missing_bl')
    else if (missingParam === 'bc') setDocFilter('missing_bc')
    else if (bcParam === 'missing') setDocFilter('missing_bc')
    else if (bcParam === 'present') setDocFilter('complete')

    if (opParam && loading) return
    if (opParam) {
      const match = rows.find((r) => String(r.id) === String(opParam))
      if (match) setViewing(match)
    }

    const next = new URLSearchParams(searchParams)
    next.delete('missing')
    next.delete('bc')
    next.delete('op')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams, loading, rows])

  const closeModal = () => {
    if (saving) return
    setModalOpen(false)
    setEditing(null)
    setLinkedDemand(null)
    setDuplicatedFrom(null)
    demandLinkRef.current = ''
    setForm(emptyForm())
  }

  const operationRowToFormLines = (row) => {
    const existing = row.items?.length
      ? [...row.items].sort((a, b) => (a.id || 0) - (b.id || 0))
      : [{ operation_type_id: row.operation_type_id, price: row.price_paid, vehicle: row.vehicle }]
    return existing.map((item) => {
      const v = item.vehicle || row.vehicle
      return {
        operation_type_id: item.operation_type_id ? String(item.operation_type_id) : '',
        type_query: operationTypeLabel(item.operation_type, i18n.language),
        vehicle_id: item.vehicle_id ? String(item.vehicle_id) : row.vehicle_id ? String(row.vehicle_id) : '',
        vehicle_query: v ? formatVehicleLabel(v) : '',
        quantity: item.quantity == null ? '1' : String(Number(item.quantity)),
        unit_price:
          item.unit_price != null
            ? String(Number(item.unit_price))
            : item.price == null
              ? ''
              : String(Number(item.price)),
        price_auto: false,
      }
    })
  }

  const openEdit = (row) => {
    const flat = operationRowToFormLines(row)
    const preferredMode = detectEntryMode(flat)
    setEditing(row)
    setLinkedDemand(row.demand || null)
    setDuplicatedFrom(null)
    setForm({
      supplier_id: String(row.supplier_id),
      performed_on: row.performed_on || todayISO(),
      entryMode: preferredMode,
      vehicleGroups: buildVehicleGroupsFromFlat(flat),
      articleGroups: buildArticleGroupsFromFlat(flat),
      chantier: row.chantier || '',
      reference: row.reference || '',
      purchase_order: row.purchase_order || '',
      notes: row.notes || '',
      demand_id: row.demand_id ? String(row.demand_id) : '',
    })
    setModalOpen(true)
  }

  const openDuplicate = (row) => {
    const flat = operationRowToFormLines(row)
    const preferredMode = detectEntryMode(flat)
    setEditing(null)
    setLinkedDemand(null)
    demandLinkRef.current = ''
    setDuplicatedFrom(
      [row.reference || t('tachograph.noDeliveryNote'), row.supplier?.name, formatDate(row.performed_on)]
        .filter(Boolean)
        .join(' · ')
    )
    setForm({
      supplier_id: row.supplier_id ? String(row.supplier_id) : '',
      performed_on: todayISO(),
      entryMode: preferredMode,
      vehicleGroups: buildVehicleGroupsFromFlat(flat),
      articleGroups: buildArticleGroupsFromFlat(flat),
      chantier: row.chantier || '',
      reference: '',
      purchase_order: '',
      notes: row.notes || '',
      demand_id: '',
    })
    setModalOpen(true)
  }

  // The plate (or the vehicle code) typed in the field resolves to a vehicle id.
  const matchVehicle = useCallback((value) => {
    const term = String(value || '').trim().toLowerCase()
    if (!term) return null
    return (
      vehicles.find((v) => String(v.registration_plate || '').trim().toLowerCase() === term) ||
      vehicles.find((v) => String(v.ww_plate || '').trim().toLowerCase() === term) ||
      vehicles.find((v) => String(v.code || '').trim().toLowerCase() === term) ||
      vehicles.find((v) => formatVehicleLabel(v).toLowerCase() === term) ||
      null
    )
  }, [vehicles])

  // The article is typed, not picked from a select: the label resolves back to
  // the operation type id, in the active language (or its code / FR / EN name).
  const matchOperationType = useCallback(
    (value) => {
      const term = String(value || '').trim().toLowerCase()
      if (!term) return null
      return (
        types.find((ty) => operationTypeLabel(ty, i18n.language).toLowerCase() === term) ||
        types.find((ty) => String(ty.name_fr || '').toLowerCase() === term) ||
        types.find((ty) => String(ty.name_en || '').toLowerCase() === term) ||
        types.find((ty) => String(ty.code || '').toLowerCase() === term) ||
        null
      )
    },
    [types, i18n.language]
  )

  const findTariffPrice = useCallback(
    (supId, typeId) => {
      if (!supId || !typeId) return null
      const match = tariffs.find(
        (tf) =>
          String(tf.supplier_id) === String(supId) &&
          String(tf.operation_type_id) === String(typeId)
      )
      return match && match.price != null ? String(Number(match.price)) : null
    },
    [tariffs]
  )

  const switchEntryMode = (nextMode) => {
    setForm((prev) => {
      if (prev.entryMode === nextMode) return prev
      if (nextMode === 'by_article') {
        const flat = flattenVehicleGroups(prev.vehicleGroups)
        return {
          ...prev,
          entryMode: 'by_article',
          articleGroups: buildArticleGroupsFromFlat(flat),
        }
      }
      const flat = flattenArticleGroups(prev.articleGroups)
      return {
        ...prev,
        entryMode: 'by_vehicle',
        vehicleGroups: buildVehicleGroupsFromFlat(flat),
      }
    })
  }

  const handleSupplierChange = (nextSupplierId) => {
    setForm((prev) => ({
      ...prev,
      supplier_id: nextSupplierId,
      vehicleGroups: prev.vehicleGroups.map((vg) => ({
        ...vg,
        articles: vg.articles.map((art) => {
          if (!art.operation_type_id) return art
          const tariffPrice = findTariffPrice(nextSupplierId, art.operation_type_id)
          if (art.unit_price === '' || art.price_auto) {
            if (tariffPrice !== null) {
              return { ...art, unit_price: tariffPrice, price_auto: true }
            }
            if (art.price_auto) {
              return { ...art, unit_price: '', price_auto: false }
            }
          }
          return art
        }),
      })),
      articleGroups: prev.articleGroups.map((ag) => {
        if (!ag.operation_type_id) return ag
        const tariffPrice = findTariffPrice(nextSupplierId, ag.operation_type_id)
        const canUpdate = ag.unit_price === '' || ag.price_auto
        if (!canUpdate) return ag
        const nextPrice = tariffPrice !== null ? tariffPrice : ag.price_auto ? '' : ag.unit_price
        return {
          ...ag,
          unit_price: nextPrice,
          price_auto: tariffPrice !== null,
        }
      }),
    }))
  }

  // --- By-Vehicle mode handlers ---
  const removeVehicleGroup = (groupIdx) =>
    setForm((prev) => ({
      ...prev,
      vehicleGroups:
        prev.vehicleGroups.length > 1
          ? prev.vehicleGroups.filter((_, idx) => idx !== groupIdx)
          : prev.vehicleGroups,
    }))

  const patchVehicleGroupQuery = (groupIdx, query) => {
    const match = matchVehicle(query)
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, idx) =>
        idx === groupIdx
          ? { ...vg, vehicle_query: query, vehicle_id: match ? String(match.id) : '' }
          : vg
      ),
    }))
  }

  const selectVehicleGroupVehicle = (groupIdx, vehicle) => {
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, idx) =>
        idx === groupIdx
          ? {
              ...vg,
              vehicle_id: String(vehicle.id),
              vehicle_query: formatVehicleLabel(vehicle),
            }
          : vg
      ),
    }))
  }

  const addArticleToVehicleGroup = (groupIdx) =>
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, idx) =>
        idx === groupIdx ? { ...vg, articles: [...vg.articles, emptyVehicleArticle()] } : vg
      ),
    }))

  const removeArticleFromVehicleGroup = (groupIdx, artIdx) =>
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, idx) => {
        if (idx !== groupIdx || vg.articles.length <= 1) return vg
        return { ...vg, articles: vg.articles.filter((_, i) => i !== artIdx) }
      }),
    }))

  const updateVehicleArticle = (groupIdx, artIdx, patch) =>
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, gIdx) =>
        gIdx === groupIdx
          ? {
              ...vg,
              articles: vg.articles.map((art, aIdx) =>
                aIdx === artIdx ? { ...art, ...patch } : art
              ),
            }
          : vg
      ),
    }))

  const patchVehicleArticleQuery = (groupIdx, artIdx, value) => {
    const match = matchOperationType(value)
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, gIdx) => {
        if (gIdx !== groupIdx) return vg
        return {
          ...vg,
          articles: vg.articles.map((art, aIdx) => {
            if (aIdx !== artIdx) return art
            const nextTypeId = match ? String(match.id) : ''
            const tariffPrice = nextTypeId ? findTariffPrice(prev.supplier_id, nextTypeId) : null
            const shouldAutofill =
              tariffPrice !== null && (art.unit_price === '' || art.price_auto)
            return {
              ...art,
              type_query: value,
              operation_type_id: nextTypeId,
              ...(shouldAutofill
                ? { unit_price: tariffPrice, price_auto: true }
                : art.price_auto && nextTypeId !== art.operation_type_id
                  ? { unit_price: '', price_auto: false }
                  : {}),
            }
          }),
        }
      }),
    }))
  }

  const selectVehicleArticle = (groupIdx, artIdx, nextTypeId, label) => {
    setForm((prev) => ({
      ...prev,
      vehicleGroups: prev.vehicleGroups.map((vg, gIdx) => {
        if (gIdx !== groupIdx) return vg
        return {
          ...vg,
          articles: vg.articles.map((art, aIdx) => {
            if (aIdx !== artIdx) return art
            const tariffPrice = nextTypeId ? findTariffPrice(prev.supplier_id, nextTypeId) : null
            const shouldAutofill =
              tariffPrice !== null && (art.unit_price === '' || art.price_auto)
            return {
              ...art,
              type_query: label,
              operation_type_id: String(nextTypeId),
              ...(shouldAutofill
                ? { unit_price: tariffPrice, price_auto: true }
                : art.price_auto && String(nextTypeId) !== art.operation_type_id
                  ? { unit_price: '', price_auto: false }
                  : {}),
            }
          }),
        }
      }),
    }))
  }

  // --- By-Article mode handlers ---
  const addArticleGroup = () =>
    setForm((prev) => ({
      ...prev,
      articleGroups: [...prev.articleGroups, emptyArticleGroup()],
    }))

  const removeArticleGroup = (groupIdx) =>
    setForm((prev) => ({
      ...prev,
      articleGroups:
        prev.articleGroups.length > 1
          ? prev.articleGroups.filter((_, idx) => idx !== groupIdx)
          : prev.articleGroups,
    }))

  const patchArticleGroupQuery = (groupIdx, value) => {
    const match = matchOperationType(value)
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) => {
        if (idx !== groupIdx) return ag
        const nextTypeId = match ? String(match.id) : ''
        const tariffPrice = nextTypeId ? findTariffPrice(prev.supplier_id, nextTypeId) : null
        const shouldAutofill =
          tariffPrice !== null && (ag.unit_price === '' || ag.price_auto)
        const nextPrice = shouldAutofill
          ? tariffPrice
          : ag.price_auto && nextTypeId !== ag.operation_type_id
            ? ''
            : ag.unit_price
        const nextAuto = shouldAutofill
          ? true
          : ag.price_auto && nextTypeId !== ag.operation_type_id
            ? false
            : ag.price_auto

        return {
          ...ag,
          type_query: value,
          operation_type_id: nextTypeId,
          unit_price: nextPrice,
          price_auto: nextAuto,
        }
      }),
    }))
  }

  const selectArticleGroupType = (groupIdx, nextTypeId, label) => {
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) => {
        if (idx !== groupIdx) return ag
        const tariffPrice = nextTypeId ? findTariffPrice(prev.supplier_id, nextTypeId) : null
        const shouldAutofill =
          tariffPrice !== null && (ag.unit_price === '' || ag.price_auto)
        const nextPrice = shouldAutofill
          ? tariffPrice
          : ag.price_auto && String(nextTypeId) !== ag.operation_type_id
            ? ''
            : ag.unit_price
        const nextAuto = shouldAutofill
          ? true
          : ag.price_auto && String(nextTypeId) !== ag.operation_type_id
            ? false
            : ag.price_auto

        return {
          ...ag,
          type_query: label,
          operation_type_id: String(nextTypeId),
          unit_price: nextPrice,
          price_auto: nextAuto,
        }
      }),
    }))
  }

  const updateArticleGroupPrice = (groupIdx, unitPrice) => {
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) =>
        idx === groupIdx ? { ...ag, unit_price: unitPrice, price_auto: false } : ag
      ),
    }))
  }

  const toggleVehicleInArticleGroup = (groupIdx, vehicle) => {
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) => {
        if (idx !== groupIdx) return ag
        const exists = ag.vehicles.some((v) => String(v.vehicle_id) === String(vehicle.id))
        if (exists) {
          return {
            ...ag,
            vehicles: ag.vehicles.filter((v) => String(v.vehicle_id) !== String(vehicle.id)),
          }
        }
        return {
          ...ag,
          vehicles: [
            ...ag.vehicles,
            {
              id: uid(),
              vehicle_id: String(vehicle.id),
              vehicle_query: formatVehicleLabel(vehicle),
            },
          ],
        }
      }),
    }))
  }

  const addManyVehiclesToArticleGroup = (groupIdx, vehiclesToAdd) => {
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) => {
        if (idx !== groupIdx) return ag
        const existingIds = new Set(ag.vehicles.map((v) => String(v.vehicle_id)))
        const additions = vehiclesToAdd
          .filter((v) => !existingIds.has(String(v.id)))
          .map((v) => ({
            id: uid(),
            vehicle_id: String(v.id),
            vehicle_query: formatVehicleLabel(v),
          }))
        return { ...ag, vehicles: [...ag.vehicles, ...additions] }
      }),
    }))
  }

  const removeVehicleFromArticleGroup = (groupIdx, vehicleRowId) => {
    setForm((prev) => ({
      ...prev,
      articleGroups: prev.articleGroups.map((ag, idx) =>
        idx === groupIdx
          ? { ...ag, vehicles: ag.vehicles.filter((v) => v.id !== vehicleRowId) }
          : ag
      ),
    }))
  }

  // --- Inline new article creation ---
  const createArticleRecord = async (rawName) => {
    const trimmed = String(rawName || '').trim()
    if (!trimmed || !canCreateArticle) return null

    const existing = matchOperationType(trimmed)
    if (existing) {
      return {
        record: existing,
        label: operationTypeLabel(existing, i18n.language),
        alreadyExisted: true,
      }
    }

    const taken = new Set(types.map((ty) => ty.code))
    const base = slugifyArticleCode(trimmed)
    let code = base
    let suffix = 2
    while (taken.has(code)) code = `${base}_${suffix++}`

    const created = await tachographApi.createOperationType({
      code,
      name_fr: trimmed,
      name_en: trimmed,
      default_interval_months: null,
      requires_certificate: false,
      sort_order: types.reduce((max, ty) => Math.max(max, Number(ty.sort_order) || 0), 0) + 10,
    })

    setTypes((prev) => [...prev, created])
    return {
      record: created,
      label: operationTypeLabel(created, i18n.language) || trimmed,
      alreadyExisted: false,
    }
  }

  const handleCreateArticleForVehicle = async (groupIdx, artIdx, rawName) => {
    try {
      setCreatingArticleTarget({ mode: 'by_vehicle', groupIdx, artIdx })
      const res = await createArticleRecord(rawName)
      if (!res) return
      selectVehicleArticle(groupIdx, artIdx, res.record.id, res.label)
      if (!res.alreadyExisted) {
        showToast(t('tachograph.articleCreated', { name: res.label }), 'success')
      }
    } catch (e) {
      console.error('Error creating tachograph article:', e)
      showToast(e?.message || t('tachograph.articleCreateFailed'), 'error')
    } finally {
      setCreatingArticleTarget(null)
    }
  }

  const handleCreateArticleForGroup = async (groupIdx, rawName) => {
    try {
      setCreatingArticleTarget({ mode: 'by_article', groupIdx })
      const res = await createArticleRecord(rawName)
      if (!res) return
      selectArticleGroupType(groupIdx, res.record.id, res.label)
      if (!res.alreadyExisted) {
        showToast(t('tachograph.articleCreated', { name: res.label }), 'success')
      }
    } catch (e) {
      console.error('Error creating tachograph article:', e)
      showToast(e?.message || t('tachograph.articleCreateFailed'), 'error')
    } finally {
      setCreatingArticleTarget(null)
    }
  }

  const itemsHT =
    form.entryMode === 'by_vehicle'
      ? flattenVehicleGroups(form.vehicleGroups).reduce((sum, item) => sum + itemTotal(item), 0)
      : form.articleGroups.reduce(
          (sum, ag) => sum + round2((ag.vehicles?.length || 0) * (Number(ag.unit_price) || 0)),
          0
        )
  const formTotals = totalsOf(itemsHT, VAT_RATE)

  // A demand only carries a kind (repair / periodic inspection); the article is
  // chosen on the operation itself.
  const demandKindLabel = (kind) =>
    t(kind === 'visite_periodique' ? 'tachograph.demandKindPeriodic' : 'tachograph.demandKindRepair')

  const handleSave = async () => {
    if (!form.supplier_id || !form.performed_on) {
      showToast(t('tachograph.requiredFields'), 'error')
      return
    }

    let items = []
    if (form.entryMode === 'by_vehicle') {
      if (form.vehicleGroups.some((vg) => vg.vehicle_query && !vg.vehicle_id)) {
        showToast(t('tachograph.vehicleNotFound'), 'error')
        return
      }
      if (form.vehicleGroups.some((vg) => !vg.vehicle_id)) {
        showToast(t('tachograph.lineVehicleRequired'), 'error')
        return
      }
      const allArticles = form.vehicleGroups.flatMap((vg) => vg.articles)
      if (allArticles.some((art) => art.type_query && !art.operation_type_id)) {
        showToast(t('tachograph.articleNotFound'), 'error')
        return
      }
      if (allArticles.some((art) => !art.operation_type_id)) {
        showToast(t('tachograph.articleRequired'), 'error')
        return
      }
      items = flattenVehicleGroups(form.vehicleGroups).map((item) => ({
        operation_type_id: Number(item.operation_type_id),
        vehicle_id: item.vehicle_id,
        quantity: item.quantity,
        unit_price: item.unit_price,
      }))
    } else {
      if (form.articleGroups.some((ag) => ag.type_query && !ag.operation_type_id)) {
        showToast(t('tachograph.articleNotFound'), 'error')
        return
      }
      if (form.articleGroups.some((ag) => !ag.operation_type_id)) {
        showToast(t('tachograph.articleRequired'), 'error')
        return
      }
      if (form.articleGroups.some((ag) => !ag.vehicles.length)) {
        showToast(t('tachograph.articleGroupVehiclesRequired'), 'error')
        return
      }
      items = form.articleGroups.flatMap((ag) =>
        ag.vehicles.map((v) => ({
          operation_type_id: Number(ag.operation_type_id),
          vehicle_id: v.vehicle_id,
          quantity: 1,
          unit_price: ag.unit_price,
        }))
      )
    }

    if (items.length === 0) {
      showToast(t('tachograph.requiredFields'), 'error')
      return
    }
    if (items.some((item) => !item.vehicle_id)) {
      showToast(t('tachograph.lineVehicleRequired'), 'error')
      return
    }
    if (items.some((item) => item.quantity === '' || isNaN(Number(item.quantity)) || Number(item.quantity) <= 0)) {
      showToast(t('tachograph.invalidQuantity'), 'error')
      return
    }
    if (items.some((item) => item.unit_price === '' || isNaN(Number(item.unit_price)) || Number(item.unit_price) < 0)) {
      showToast(t('tachograph.invalidPrice'), 'error')
      return
    }

    const payload = {
      vehicle_id: items[0].vehicle_id,
      supplier_id: form.supplier_id,
      performed_on: form.performed_on,
      chantier: form.chantier,
      vat_rate: VAT_RATE,
      reference: form.reference,
      purchase_order: form.purchase_order,
      notes: form.notes,
      // Only sent when the form came from a demand: a plain edit must not
      // detach an operation from its request.
      ...(form.demand_id ? { demand_id: Number(form.demand_id) } : {}),
      items: items.map((item) => ({
        operation_type_id: item.operation_type_id,
        vehicle_id: Number(item.vehicle_id),
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
      })),
    }

    try {
      setSaving(true)
      if (editing) {
        await tachographApi.updateOperation(editing.id, payload)
      } else {
        await tachographApi.createOperation(payload)
      }
      showToast(t('tachograph.operationSaved'), 'success')
      // Reset directly: closeModal() refuses while `saving` is still true.
      setModalOpen(false)
      setEditing(null)
      setLinkedDemand(null)
      setDuplicatedFrom(null)
      demandLinkRef.current = ''
      setForm(emptyForm())
      load()
    } catch (e) {
      console.error('Error saving tachograph operation:', e)
      showToast(t('tachograph.operationSaveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      setDeletingBusy(true)
      await tachographApi.deleteOperation(deleting.id)
      showToast(t('tachograph.operationDeleted'), 'success')
      setDeleting(null)
      load()
    } catch (e) {
      console.error('Error deleting tachograph operation:', e)
      showToast(t('tachograph.operationDeleteFailed'), 'error')
    } finally {
      setDeletingBusy(false)
    }
  }

  const supplierOptions = useMemo(
    () => suppliers.map((s) => ({ value: String(s.id), label: s.name })),
    [suppliers]
  )
  const typeOptions = useMemo(
    () => types.map((ty) => ({ value: String(ty.id), label: operationTypeLabel(ty, i18n.language) })),
    [types, i18n.language]
  )
  const articleComboOptions = useMemo(
    () =>
      types.map((ty) => ({
        id: String(ty.id),
        label: operationTypeLabel(ty, i18n.language),
        tariffPrice: form.supplier_id ? findTariffPrice(form.supplier_id, ty.id) : null,
      })),
    [types, i18n.language, form.supplier_id, findTariffPrice]
  )
  const years = useMemo(
    () =>
      [...new Set(rows.map((r) => String(r.performed_on || '').slice(0, 4)).filter(Boolean))].sort().reverse(),
    [rows]
  )
  const months = useMemo(
    () =>
      [
        ...new Set(
          rows
            .map((r) => String(r.performed_on || '').slice(0, 7))
            .filter((value) => /^\d{4}-\d{2}$/.test(value))
        ),
      ]
        .filter((value) => !year || value.startsWith(year))
        .sort()
        .reverse()
        .map((value) => ({ value, label: monthLabel(value, i18n.language) })),
    [rows, year, i18n.language]
  )
  const chantierOptions = useMemo(
    () =>
      [...new Set(rows.map((r) => (r.chantier || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b))
        .map((c) => ({ value: c, label: c })),
    [rows]
  )

  const preFiltered = useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (supplierId && String(row.supplier_id) !== supplierId) return false
      if (chantier && (row.chantier || '') !== chantier) return false
      if (operationTypeId) {
        const matchesType =
          String(row.operation_type_id) === operationTypeId ||
          (row.items || []).some((item) => String(item.operation_type_id) === operationTypeId)
        if (!matchesType) return false
      }
      if (year && String(row.performed_on || '').slice(0, 4) !== year) return false
      if (month && String(row.performed_on || '').slice(0, 7) !== month) return false
      if (!term) return true
      const haystack = [
        row.vehicle?.code,
        row.vehicle?.registration_plate,
        row.vehicle?.ww_plate,
        ...(row.items || []).flatMap((item) => [
          item.vehicle?.code,
          item.vehicle?.registration_plate,
          item.vehicle?.ww_plate,
        ]),
        row.supplier?.name,
        row.chantier,
        row.reference,
        row.purchase_order,
        operationTypeLabel(row.operation_type, i18n.language),
        ...(row.items || []).map((item) => operationTypeLabel(item.operation_type, i18n.language)),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [rows, search, supplierId, chantier, operationTypeId, month, year, i18n.language])

  // Counts for the BL/BC quick filter, on everything else already filtered.
  const missingDocsCount = preFiltered.filter(hasMissingDocs).length
  const completeDocsCount = preFiltered.length - missingDocsCount

  const filtered = useMemo(() => {
    if (docFilter === 'missing_docs') return preFiltered.filter(hasMissingDocs)
    if (docFilter === 'missing_bl') return preFiltered.filter((row) => !hasDeliveryNote(row))
    if (docFilter === 'missing_bc') return preFiltered.filter((row) => !hasPurchaseOrder(row))
    if (docFilter === 'complete') return preFiltered.filter((row) => !hasMissingDocs(row))
    return preFiltered
  }, [preFiltered, docFilter])

  const currentYear = String(new Date().getFullYear())
  // The KPI row follows the period picker: chosen month, else chosen year, else
  // the current year. Other filters (supplier, worksite, search) don't move it —
  // the cards stay a period summary of the whole module.
  const periodLabel = month ? monthLabel(month, i18n.language) : year || currentYear
  const kpiRows = useMemo(
    () =>
      rows.filter((r) => {
        const performedOn = String(r.performed_on || '')
        if (month) return performedOn.slice(0, 7) === month
        if (year) return performedOn.slice(0, 4) === year
        return performedOn.startsWith(currentYear)
      }),
    [rows, month, year, currentYear]
  )
  // Supplier cost is tracked HT; TTC is shown next to it for the cash out.
  const periodHT = kpiRows.reduce((sum, r) => sum + rowHT(r), 0)
  const periodSpend = kpiRows.reduce((sum, r) => sum + totalsOf(rowHT(r), r.vat_rate).ttc, 0)
  // Distinct suppliers actually used in the period, not the whole directory.
  const periodSuppliers = new Set(kpiRows.map((r) => r.supplier_id).filter(Boolean)).size

  // Export of exactly what the table shows (one row per article line, so the
  // sheet can be pivoted by vehicle or article). Excel is the format the
  // accounting side already works with.
  const handleExport = () => {
    if (!filtered.length) return
    const lines = filtered.flatMap((row) => {
      const rate = row.vat_rate == null ? VAT_RATE : Number(row.vat_rate)
      return rowLines(row).map((line) => {
        const vehicle = line.vehicle || row.vehicle
        const ht = Number(line.price) || 0
        const quantity = Number(line.quantity ?? 1) || 1
        const vat = round2((ht * rate) / 100)
        return {
          performed_on: formatDate(row.performed_on),
          supplier: row.supplier?.name || '',
          reference: row.reference || '',
          purchase_order: row.purchase_order || '',
          chantier: row.chantier || '',
          vehicle: vehicle?.registration_plate || vehicle?.code || '',
          article: operationTypeLabel(line.operation_type, i18n.language),
          quantity,
          unit_price: round2(line.unit_price != null ? Number(line.unit_price) : ht / quantity),
          amount_ht: ht,
          vat_amount: vat,
          total_ttc: round2(ht + vat),
        }
      })
    })

    const columns = [
      { key: 'performed_on', label: t('tachograph.performedOn') },
      { key: 'supplier', label: t('tachograph.supplier') },
      { key: 'reference', label: t('tachograph.blNo') },
      { key: 'purchase_order', label: t('tachograph.purchaseOrder') },
      { key: 'chantier', label: t('tachograph.chantier') },
      { key: 'vehicle', label: t('tachograph.vehicle') },
      { key: 'article', label: t('tachograph.items') },
      { key: 'quantity', label: t('tachograph.quantity') },
      { key: 'unit_price', label: t('tachograph.unitPriceHT') },
      { key: 'amount_ht', label: t('tachograph.amountHT') },
      { key: 'vat_amount', label: t('tachograph.vat') },
      { key: 'total_ttc', label: t('tachograph.totalTTC') },
    ]

    const filename = generateExportFilename(`SMG-Tachygraphe-${month || year || currentYear}`, 'xlsx')
    downloadFile(
      generateExcel(lines, columns, t('tachograph.operationsTitle')),
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    showToast(t('tachograph.exported', { count: lines.length }), 'success')
  }

  // Full detail of one operation: header facts, every line with its own
  // amounts, and the notes. Shown in a modal opened by clicking a row.
  // The line table needs width, so on phones each line becomes a card.
  const renderDetails = (row) => {
    const lines = rowLines(row)
    const rate = row.vat_rate == null ? VAT_RATE : Number(row.vat_rate)
    const totals = totalsOf(rowHT(row), rate)
    const vehicles = rowVehicles(row)

    const fields = [
      { label: t('tachograph.supplier'), value: row.supplier?.name },
      { label: t('tachograph.performedOn'), value: formatDate(row.performed_on) },
      { label: t('tachograph.chantier'), value: row.chantier },
      { label: t('tachograph.blNo'), value: row.reference, missing: !hasDeliveryNote(row) },
      { label: t('tachograph.purchaseOrder'), value: row.purchase_order, missing: !hasPurchaseOrder(row) },
      { label: t('tachograph.vehicle'), vehicles },
    ]

    return (
      <div className="space-y-6">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-3">
          {fields.map((field) => (
            <div key={field.label} className="min-w-0 bg-card px-4 py-3">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {field.label}
              </dt>
              <dd className="mt-1 text-[14px] font-medium text-foreground">
                {field.missing ? (
                  <span className="inline-flex rounded-full bg-destructive/10 px-2 py-0.5 text-[12px] font-semibold text-destructive">
                    {t('tachograph.bcMissing')}
                  </span>
                ) : field.vehicles ? (
                  field.vehicles.length ? (
                    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {field.vehicles.map((vehicle) => (
                        <span key={vehicle.id} className="whitespace-nowrap">
                          {vehicle.code}
                          <span className="ml-1 font-normal text-muted-foreground">
                            {vehicle.registration_plate}
                          </span>
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="font-normal text-muted-foreground">—</span>
                  )
                ) : field.value ? (
                  <span className="break-words">{field.value}</span>
                ) : (
                  <span className="font-normal text-muted-foreground">—</span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        <section>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h4 className="text-[13px] font-semibold text-foreground">{t('tachograph.items')}</h4>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {(() => {
                const uniqueArticles = new Set(lines.map((l) => l.operation_type_id).filter(Boolean)).size
                const vehicleLabel = t('tachograph.vehicleCount', { count: vehicles.length })
                const articleLabel =
                  uniqueArticles <= 1
                    ? t('tachograph.articleCountSingular')
                    : t('tachograph.articleCount', { n: uniqueArticles })
                return `${vehicleLabel} · ${articleLabel}`
              })()}
            </span>
          </div>

          <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
            <table className="w-full min-w-[620px] text-[13px]">
              <thead className="bg-muted/40">
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-medium">{t('tachograph.items')}</th>
                  <th className="whitespace-nowrap px-3 py-2 font-medium">{t('tachograph.vehicle')}</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('tachograph.quantity')}</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('tachograph.unitPriceHTShort')}</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('tachograph.amountHT')}</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('tachograph.vat')}</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('tachograph.totalTTC')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const lineTotals = totalsOf(line.price, rate)
                  const vehicle = line.vehicle || row.vehicle
                  return (
                    <tr
                      key={line.id ?? index}
                      className="border-t border-border/60 transition-colors hover:bg-slate-200/75 dark:hover:bg-slate-700/70"
                    >
                      <td className="px-3 py-2 text-foreground">
                        {operationTypeLabel(line.operation_type, i18n.language) || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-foreground">
                        {vehicle ? (
                          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                            <span>{vehicle.code}</span>
                            {vehicle.registration_plate && (
                              <span className="text-[12px] text-muted-foreground">
                                {vehicle.registration_plate}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQty(line.quantity)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(Number(line.unit_price ?? line.price ?? 0))}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(lineTotals.ht)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(lineTotals.vat)}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">
                        {formatCurrency(lineTotals.ttc)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-muted/20 font-semibold text-foreground">
                  <td className="px-3 py-2" colSpan={4}>
                    {t('tachograph.itemsTotalHT')}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(totals.ht)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(totals.vat)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(totals.ttc)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="overflow-hidden rounded-lg border border-border md:hidden">
            <ul className="divide-y divide-border">
              {lines.map((line, index) => {
                const lineTotals = totalsOf(line.price, rate)
                const vehicle = line.vehicle || row.vehicle
                return (
                  <li key={line.id ?? index} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground">
                          {operationTypeLabel(line.operation_type, i18n.language) || '—'}
                        </p>
                        <p className="mt-0.5 text-[12px] text-muted-foreground">
                          {vehicle ? `${vehicle.code} · ${vehicle.registration_plate}` : '—'}
                        </p>
                        <p className="mt-1 text-[12px] tabular-nums text-muted-foreground">
                          {formatQty(line.quantity)} ×{' '}
                          {formatCurrency(Number(line.unit_price ?? line.price ?? 0))}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[13px] font-semibold tabular-nums text-foreground">
                          {formatCurrency(lineTotals.ht)}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                          {t('tachograph.totalTTC')} {formatCurrency(lineTotals.ttc)}
                        </p>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
            <dl className="space-y-1 border-t border-border bg-muted/30 px-4 py-3 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t('tachograph.amountHT')}</dt>
                <dd className="tabular-nums text-foreground">{formatCurrency(totals.ht)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t('tachograph.vatWithRate', { rate })}</dt>
                <dd className="tabular-nums text-foreground">{formatCurrency(totals.vat)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 font-semibold">
                <dt className="text-foreground">{t('tachograph.totalTTC')}</dt>
                <dd className="tabular-nums text-foreground">{formatCurrency(totals.ttc)}</dd>
              </div>
            </dl>
          </div>
        </section>

        {row.notes ? (
          <section>
            <h4 className="text-[13px] font-semibold text-foreground">{t('common.notes')}</h4>
            <p className="mt-1 whitespace-pre-line break-words text-[14px] text-muted-foreground">
              {row.notes}
            </p>
          </section>
        ) : null}
      </div>
    )
  }

  const columns = [
    {
      key: 'reference',
      label: t('tachograph.blNo'),
      sortable: true,
      render: (row) => {
        if (hasDeliveryNote(row)) return <span className="font-medium text-foreground">{row.reference}</span>
        const age = ageInDays(row)
        return (
          <span
            title={age > 0 ? t('tachograph.notifDaysLate', { count: age }) : undefined}
            className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive"
          >
            {t('tachograph.bcMissing')}
          </span>
        )
      },
    },
    {
      key: 'purchase_order',
      label: t('tachograph.purchaseOrderShort'),
      sortable: true,
      render: (row) => {
        if (hasPurchaseOrder(row)) return <span className="text-foreground">{row.purchase_order}</span>
        const age = ageInDays(row)
        return (
          <span
            title={age > 0 ? t('tachograph.notifDaysLate', { count: age }) : undefined}
            className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive"
          >
            {t('tachograph.bcMissing')}
          </span>
        )
      },
    },
    {
      key: 'performed_on',
      label: t('tachograph.performedOn'),
      sortable: true,
      render: (row) => formatDate(row.performed_on),
    },
    {
      key: 'vehicle',
      label: t('tachograph.vehicle'),
      render: (row) => {
        const list = rowVehicles(row)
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
      key: 'supplier',
      label: t('tachograph.supplier'),
      render: (row) => row.supplier?.name || <span className="text-muted-foreground">—</span>,
    },
    {
      key: 'chantier',
      label: t('tachograph.chantier'),
      render: (row) =>
        row.chantier ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[12px] font-medium text-foreground">
            {row.chantier}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'items',
      label: t('tachograph.items'),
      render: (row) => {
        const names = [
          ...new Set(
            rowLines(row)
              .map((line) => operationTypeLabel(line.operation_type, i18n.language))
              .filter(Boolean)
          ),
        ]
        if (!names.length) return <span className="text-muted-foreground">—</span>
        if (names.length === 1) return names[0]
        return (
          <span className="text-muted-foreground" title={names.join('\n')}>
            {t('tachograph.articleCount', { n: names.length })}
          </span>
        )
      },
    },
    {
      key: 'price_paid',
      label: t('tachograph.amountHT'),
      sortable: true,
      render: (row) => {
        if (row.price_paid == null && !row.items?.length) {
          return <span className="text-muted-foreground">—</span>
        }
        return <span className="tabular-nums">{formatCurrency(rowHT(row))}</span>
      },
    },
    {
      key: 'total_ttc',
      label: t('tachograph.totalTTC'),
      render: (row) => (
        <span className="font-medium tabular-nums">
          {formatCurrency(totalsOf(rowHT(row), row.vat_rate).ttc)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setViewing(row)
            }}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={t('tachograph.operationDetails')}
            title={t('tachograph.operationDetails')}
          >
            <Eye {...SF} className="h-4 w-4" />
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                openEdit(row)
              }}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={t('common.edit')}
              title={t('common.edit')}
            >
              <Edit {...SF} className="h-4 w-4" />
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                openDuplicate(row)
              }}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={t('tachograph.duplicateOperation')}
              title={t('tachograph.duplicateOperation')}
            >
              <Duplicate {...SF} className="h-4 w-4" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setDeleting(row)
              }}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              aria-label={t('common.delete')}
              title={t('common.delete')}
            >
              <Trash {...SF} className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ]

  const getOperationRowActions = (row) => {
    const actions = [
      {
        type: 'label',
        label: [row.reference || t('tachograph.bcMissing'), row.supplier?.name].filter(Boolean).join(' · '),
      },
      {
        id: 'view',
        label: t('tachograph.operationDetails'),
        icon: Eye,
        shortcut: 'Enter',
        onSelect: (r) => setViewing(r),
      },
    ]

    if (canEdit) {
      actions.push({
        id: 'edit',
        label: t('common.edit'),
        icon: Edit,
        shortcut: 'E',
        onSelect: (r) => openEdit(r),
      })
    }

    if (canCreate) {
      actions.push({
        id: 'duplicate',
        label: t('tachograph.duplicateOperation'),
        icon: Duplicate,
        shortcut: 'D',
        onSelect: (r) => openDuplicate(r),
      })
    }

    if (canDelete) {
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

  const operationShortcuts = [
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
            label: t('tachograph.newOperation'),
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
          <p className="text-[15px] font-medium text-foreground">{t('tachograph.loadFailed')}</p>
          <Button variant="outline" onClick={() => setRetryKey((k) => k + 1)}>
            {t('ui.retry')}
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t('tachograph.operationsTitle')}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleExport} disabled={!filtered.length}>
            <Download {...SF} className="h-4 w-4" />
            {t('common.export')}
          </Button>
          {canCreate && (
            <Button onClick={() => openCreate()}>
              <Plus {...SF} className="h-4 w-4" />
              {t('tachograph.newOperation')}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title={t('tachograph.kpiOperations', { period: periodLabel })}
          value={kpiRows.length}
          icon={Tool01}
          iconClassName="bg-primary/10 text-primary"
        />
        <KpiCard
          title={t('tachograph.kpiSpendHT', { period: periodLabel })}
          value={formatCurrency(periodHT)}
          icon={Coins01}
          iconClassName="bg-primary/10 text-primary"
        />
        <KpiCard
          title={t('tachograph.kpiSpend', { period: periodLabel })}
          value={formatCurrency(periodSpend)}
          icon={CreditCard01}
          iconClassName="bg-primary/10 text-primary"
        />
        <KpiCard
          title={t('tachograph.kpiSuppliers', { period: periodLabel })}
          value={periodSuppliers}
          icon={Building01}
          iconClassName="bg-primary/10 text-primary"
        />
      </div>

      <Card padding={false} className="min-w-0 p-3.5 sm:p-4">
        <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div
            className="flex max-w-full overflow-x-auto no-scrollbar sm:inline-flex sm:flex-wrap items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
            role="group"
            aria-label={t('tachograph.docsFilterLabel')}
          >
            {[
              { value: '', label: t('tachograph.bcFilterAll'), count: preFiltered.length },
              {
                value: 'missing_docs',
                label: t('tachograph.docsFilterMissing'),
                count: missingDocsCount,
                alert: missingDocsCount > 0,
              },
              {
                value: 'complete',
                label: t('tachograph.docsFilterComplete'),
                count: completeDocsCount,
              },
            ].map((option) => {
              const active = docFilter === option.value
              return (
                <button
                  key={option.value || 'all'}
                  type="button"
                  onClick={() => setDocFilter(option.value)}
                  aria-pressed={active}
                  className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                    active
                      ? 'bg-brand text-brand-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {option.label}
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      active
                        ? option.alert
                          ? 'bg-white text-destructive'
                          : 'bg-white/20 text-brand-foreground'
                        : option.alert
                          ? 'bg-destructive/10 text-destructive'
                          : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {option.count}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-[12px] text-muted-foreground">
            {t('tachograph.filteredCount', { count: filtered.length })}
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <SearchInput
            ref={searchInputRef}
            placeholder={t('tachograph.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onSearch={(val) => setSearch(val)}
            clearLabel={t('common.close')}
          />
          <Select
            showAll
            allLabel={t('tachograph.allSuppliers')}
            placeholder={t('tachograph.allSuppliers')}
            options={supplierOptions}
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
          />
          <Select
            showAll
            allLabel={t('tachograph.allChantiers')}
            placeholder={t('tachograph.allChantiers')}
            options={chantierOptions}
            value={chantier}
            onChange={(e) => setChantier(e.target.value)}
          />
          <Select
            showAll
            allLabel={t('tachograph.allOperations')}
            placeholder={t('tachograph.allOperations')}
            options={typeOptions}
            value={operationTypeId}
            onChange={(e) => setOperationTypeId(e.target.value)}
          />
          <Select
            showAll
            allLabel={t('tachograph.allMonths')}
            placeholder={t('tachograph.month')}
            options={months}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
          <Select
            showAll
            allLabel={t('tachograph.allYears')}
            placeholder={t('tachograph.year')}
            options={years.map((y) => ({ value: y, label: y }))}
            value={year}
            onChange={(e) => {
              setYear(e.target.value)
              setMonth('')
            }}
          />
        </div>
      </Card>

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={Tool01}
            title={t('tachograph.noOperations')}
            description={t('tachograph.noOperationsDesc')}
            action={
              canCreate ? (
                <Button onClick={() => openCreate()}>
                  <Plus {...SF} className="h-4 w-4" />
                  {t('tachograph.newOperation')}
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <Table
          columns={columns}
          data={filtered}
          emptyMessage={t('ui.noData')}
          onRowClick={setViewing}
          getRowActions={getOperationRowActions}
          getRowCopyText={(row) => row.reference || row.purchase_order || row.vehicle?.code}
          shortcuts={operationShortcuts}
        />
      )}

      <Modal
        isOpen={modalOpen}
        onClose={closeModal}
        title={
          editing
            ? t('tachograph.editOperation')
            : duplicatedFrom
              ? t('tachograph.duplicateOperationTitle')
              : t('tachograph.newOperation')
        }
        size="xl"
        scrollable
        headerCls="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-6 sm:py-4"
        bodyCls="p-4 sm:p-6"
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
        {duplicatedFrom && (
          <div className="mb-4 flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-3">
            <Duplicate {...SF} className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p className="min-w-0 text-[13px] text-foreground">
              {t('tachograph.duplicateHint', { source: duplicatedFrom })}
            </p>
          </div>
        )}
        {linkedDemand && (
          <div className="mb-4 flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-3">
            <FileCheck01 {...SF} className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0 text-[13px] text-foreground">
              <p className="font-semibold">
                {t('tachograph.demandFromDemand', { reference: linkedDemand.reference })}
              </p>
              {(linkedDemand.items || []).length > 0 && (
                <p className="mt-0.5 text-muted-foreground">
                  {[...new Set((linkedDemand.items || []).map((item) => item.kind))]
                    .map(demandKindLabel)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>
        )}
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Select
            label={t('tachograph.supplier')}
            required
            options={supplierOptions}
            placeholder={t('tachograph.pickSupplier')}
            value={form.supplier_id}
            onChange={(e) => handleSupplierChange(e.target.value)}
          />
          <Input
            label={t('tachograph.performedOn')}
            type="date"
            required
            value={form.performed_on}
            onChange={(e) => setForm({ ...form, performed_on: e.target.value })}
          />
          <div className="min-w-0">
            <Input
              label={t('tachograph.chantier')}
              list="tacho-chantiers"
              autoComplete="off"
              value={form.chantier}
              onChange={(e) => setForm({ ...form, chantier: e.target.value })}
              placeholder={t('tachograph.chantierPlaceholder')}
            />
            <datalist id="tacho-chantiers">
              {chantierOptions.map((option) => (
                <option key={option.value} value={option.value} />
              ))}
            </datalist>
          </div>
          <Input
            label={t('tachograph.deliveryNote')}
            value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })}
            placeholder={t('tachograph.deliveryNotePlaceholder')}
          />
          <Input
            label={t('tachograph.purchaseOrder')}
            value={form.purchase_order}
            onChange={(e) => setForm({ ...form, purchase_order: e.target.value })}
            placeholder={t('tachograph.purchaseOrderPlaceholder')}
          />
          <div className="sm:col-span-2">
            <Input
              label={t('common.notes')}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={t('common.optionalNotes')}
            />
          </div>

          <div className="sm:col-span-2 border-t border-border pt-4">
            <div className="mb-4 space-y-2.5">
              <label className="block text-[14px] font-semibold text-foreground">
                {t('tachograph.items')}
                <span className="ml-1 text-destructive">*</span>
              </label>

              <div
                role="group"
                aria-label={t('tachograph.entryModeLabel')}
                className="grid grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/50 p-1.5 sm:grid-cols-2"
              >
                <button
                  type="button"
                  onClick={() => switchEntryMode('by_vehicle')}
                  aria-pressed={form.entryMode === 'by_vehicle'}
                  className={`flex min-h-[44px] sm:min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 sm:px-4 py-2 text-[13px] sm:text-[15px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                    form.entryMode === 'by_vehicle'
                      ? 'bg-brand text-brand-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
                  }`}
                >
                  <Truck01 {...SF} className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span className="truncate">{t('tachograph.modeByVehicle')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchEntryMode('by_article')}
                  aria-pressed={form.entryMode === 'by_article'}
                  className={`flex min-h-[44px] sm:min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 sm:px-4 py-2 text-[13px] sm:text-[15px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                    form.entryMode === 'by_article'
                      ? 'bg-brand text-brand-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
                  }`}
                >
                  <Tool01 {...SF} className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span className="truncate">{t('tachograph.modeByArticle')}</span>
                </button>
              </div>

              <p className="text-[13px] text-muted-foreground">
                {form.entryMode === 'by_vehicle'
                  ? t('tachograph.modeByVehicleHint')
                  : t('tachograph.modeByArticleHint')}
              </p>
            </div>

            {form.entryMode === 'by_vehicle' ? (
              <div className="space-y-3">
                {form.vehicleGroups.map((vg, groupIdx) => {
                  const groupHT = vg.articles.reduce((sum, art) => sum + itemTotal(art), 0)
                  const showGroupSubtotal = form.vehicleGroups.length > 1
                  return (
                    <div
                      key={vg.id}
                      className="rounded-lg border border-border bg-muted/15 p-3.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="min-w-0 flex-1">
                          <VehicleCombobox
                            vehicles={vehicles}
                            value={vg.vehicle_query}
                            selectedId={vg.vehicle_id}
                            onChange={(val) => patchVehicleGroupQuery(groupIdx, val)}
                            onSelectVehicle={(v) => selectVehicleGroupVehicle(groupIdx, v)}
                            placeholder={t('tachograph.pickVehicleSearch')}
                            ariaLabel={t('tachograph.vehicle')}
                            notFoundText={t('tachograph.vehicleNotFound')}
                            emptyText={t('tachograph.noVehiclesFound')}
                          />
                        </div>
                        {showGroupSubtotal && (
                          <div className="flex shrink-0 items-center gap-2 pt-1">
                            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                              {formatCurrency(groupHT)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeVehicleGroup(groupIdx)}
                              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              aria-label={t('common.delete')}
                              title={t('common.delete')}
                            >
                              <Trash {...SF} className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
                        <div className="hidden gap-2 px-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground sm:grid sm:grid-cols-[minmax(0,1fr)_4.75rem_7.25rem_6.25rem_2rem]">
                          <span>{t('tachograph.items')}</span>
                          <span className="text-right">{t('tachograph.quantity')}</span>
                          <span className="text-right">{t('tachograph.unitPriceHTShort')}</span>
                          <span className="text-right">{t('tachograph.lineTotal')}</span>
                          <span />
                        </div>

                        {vg.articles.map((art, artIdx) => {
                          const isCreating =
                            creatingArticleTarget?.mode === 'by_vehicle' &&
                            creatingArticleTarget.groupIdx === groupIdx &&
                            creatingArticleTarget.artIdx === artIdx
                          return (
                            <div
                              key={art.id}
                              className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_4.75rem_7.25rem_6.25rem_2rem] sm:items-start"
                            >
                              <ArticleCombobox
                                value={art.type_query}
                                selectedId={art.operation_type_id}
                                options={articleComboOptions}
                                onChange={(val) => patchVehicleArticleQuery(groupIdx, artIdx, val)}
                                onSelectOption={(opt) =>
                                  selectVehicleArticle(groupIdx, artIdx, opt.id, opt.label)
                                }
                                onCreateArticle={(name) =>
                                  handleCreateArticleForVehicle(groupIdx, artIdx, name)
                                }
                                canCreate={canCreateArticle}
                                creating={isCreating}
                                placeholder={t('tachograph.pickOperation')}
                                ariaLabel={t('tachograph.items')}
                                notFoundText={t('tachograph.articleNotFound')}
                                notFoundShortText={t('tachograph.articleNotFoundShort')}
                                createLabel={(name) => t('tachograph.createArticleInline', { name })}
                                creatingLabel={t('tachograph.creatingArticle')}
                                formatPrice={formatCurrency}
                              />
                              <Input
                                type="number"
                                min="0.01"
                                step="0.01"
                                className="text-right tabular-nums"
                                value={art.quantity}
                                onChange={(e) =>
                                  updateVehicleArticle(groupIdx, artIdx, { quantity: e.target.value })
                                }
                                placeholder={t('tachograph.quantity')}
                                aria-label={t('tachograph.quantity')}
                              />
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                className="text-right tabular-nums"
                                value={art.unit_price}
                                onChange={(e) =>
                                  updateVehicleArticle(groupIdx, artIdx, {
                                    unit_price: e.target.value,
                                    price_auto: false,
                                  })
                                }
                                placeholder={t('tachograph.unitPriceHTShort')}
                                aria-label={t('tachograph.unitPriceHT')}
                              />
                              <div className="flex h-[42px] items-center justify-end text-sm font-semibold tabular-nums text-foreground">
                                {formatCurrency(itemTotal(art))}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeArticleFromVehicleGroup(groupIdx, artIdx)}
                                disabled={vg.articles.length === 1}
                                className="flex h-[42px] w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                                aria-label={t('common.delete')}
                                title={t('common.delete')}
                              >
                                <XClose {...SF} className="h-4 w-4" />
                              </button>
                            </div>
                          )
                        })}

                        <div className="pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => addArticleToVehicleGroup(groupIdx)}
                          >
                            <Plus {...SF} className="h-3.5 w-3.5" />
                            {t('tachograph.addArticleToVehicle')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="space-y-3">
                {form.articleGroups.map((ag, groupIdx) => {
                  const isCreating =
                    creatingArticleTarget?.mode === 'by_article' &&
                    creatingArticleTarget.groupIdx === groupIdx
                  const unitPriceNum = Number(ag.unit_price) || 0
                  const groupHT = round2(ag.vehicles.length * unitPriceNum)
                  const selectedVehicleIds = ag.vehicles.map((v) => v.vehicle_id)
                  const showRemoveGroup = form.articleGroups.length > 1

                  return (
                    <div
                      key={ag.id}
                      className="rounded-lg border border-border bg-muted/15 p-3.5"
                    >
                      <div
                        className={`hidden gap-2.5 px-0.5 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground sm:grid ${
                          showRemoveGroup
                            ? 'sm:grid-cols-[minmax(0,1fr)_9.5rem_2.25rem]'
                            : 'sm:grid-cols-[minmax(0,1fr)_9.5rem]'
                        }`}
                      >
                        <span>{t('tachograph.items')}</span>
                        <span className="text-right">{t('tachograph.unitPriceHT')}</span>
                        {showRemoveGroup && <span />}
                      </div>

                      <div
                        className={`grid gap-2.5 sm:items-start ${
                          showRemoveGroup
                            ? 'sm:grid-cols-[minmax(0,1fr)_9.5rem_2.25rem]'
                            : 'sm:grid-cols-[minmax(0,1fr)_9.5rem]'
                        }`}
                      >
                        <ArticleCombobox
                          value={ag.type_query}
                          selectedId={ag.operation_type_id}
                          options={articleComboOptions}
                          onChange={(val) => patchArticleGroupQuery(groupIdx, val)}
                          onSelectOption={(opt) =>
                            selectArticleGroupType(groupIdx, opt.id, opt.label)
                          }
                          onCreateArticle={(name) => handleCreateArticleForGroup(groupIdx, name)}
                          canCreate={canCreateArticle}
                          creating={isCreating}
                          placeholder={t('tachograph.pickOperation')}
                          ariaLabel={t('tachograph.items')}
                          notFoundText={t('tachograph.articleNotFound')}
                          notFoundShortText={t('tachograph.articleNotFoundShort')}
                          createLabel={(name) => t('tachograph.createArticleInline', { name })}
                          creatingLabel={t('tachograph.creatingArticle')}
                          formatPrice={formatCurrency}
                        />
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          className="text-right tabular-nums"
                          value={ag.unit_price}
                          onChange={(e) => updateArticleGroupPrice(groupIdx, e.target.value)}
                          placeholder={t('tachograph.unitPriceHTShort')}
                          aria-label={t('tachograph.unitPriceHT')}
                        />
                        {showRemoveGroup && (
                          <button
                            type="button"
                            onClick={() => removeArticleGroup(groupIdx)}
                            className="flex h-[42px] w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            aria-label={t('common.delete')}
                            title={t('common.delete')}
                          >
                            <Trash {...SF} className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
                        <VehicleMultiPicker
                          vehicles={vehicles}
                          selectedIds={selectedVehicleIds}
                          onToggleVehicle={(v) => toggleVehicleInArticleGroup(groupIdx, v)}
                          onSelectMany={(list) => addManyVehiclesToArticleGroup(groupIdx, list)}
                          placeholder={t('tachograph.addVehiclesPlaceholder')}
                          ariaLabel={t('tachograph.vehicle')}
                          selectedCountText={
                            ag.vehicles.length > 0
                              ? t('tachograph.vehiclesSelectedCount', { count: ag.vehicles.length })
                              : ''
                          }
                          addAllMatchingLabel={(count) =>
                            t('tachograph.addAllMatchingVehicles', { count })
                          }
                          noMatchesText={t('tachograph.noVehiclesFound')}
                          doneLabel={t('common.close')}
                        />

                        {ag.vehicles.length === 0 ? (
                          <p className="py-2 text-center text-[12px] text-muted-foreground">
                            {t('tachograph.noVehiclesInArticleGroup')}
                          </p>
                        ) : (
                          <>
                            <div className="grid gap-1.5 sm:grid-cols-2">
                              {ag.vehicles.map((vRow) => (
                                <div
                                  key={vRow.id}
                                  className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background px-3 py-2"
                                >
                                  <span className="min-w-0 truncate text-sm font-medium text-foreground">
                                    {vRow.vehicle_query}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeVehicleFromArticleGroup(groupIdx, vRow.id)}
                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                    aria-label={t('common.delete')}
                                    title={t('common.delete')}
                                  >
                                    <XClose {...SF} className="h-4 w-4" />
                                  </button>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-end px-1 pt-0.5 text-[13px] tabular-nums text-muted-foreground">
                              <span>
                                {ag.vehicles.length} × {formatCurrency(unitPriceNum)} ={' '}
                                <span className="font-semibold text-foreground">
                                  {formatCurrency(groupHT)}
                                </span>
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}

                <div className="flex justify-start">
                  <Button type="button" variant="outline" size="sm" onClick={addArticleGroup}>
                    <Plus {...SF} className="h-4 w-4" />
                    {t('tachograph.addArticleGroup')}
                  </Button>
                </div>
              </div>
            )}

            <div className="mt-4 space-y-1.5 border-t border-border pt-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('tachograph.totalHT')}</span>
                <span className="tabular-nums text-foreground">{formatCurrency(formTotals.ht)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('tachograph.vatWithRate', { rate: VAT_RATE })}</span>
                <span className="tabular-nums text-foreground">{formatCurrency(formTotals.vat)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="text-foreground">{t('tachograph.totalTTC')}</span>
                <span className="tabular-nums text-foreground">{formatCurrency(formTotals.ttc)}</span>
              </div>
            </div>
          </div>

        </div>
      </Modal>

      {/* Read-only detail of one operation, opened by clicking a row. A modal
          keeps the list compact and shows every line at a glance. */}
      <Modal
        isOpen={!!viewing}
        onClose={() => setViewing(null)}
        title={t('tachograph.operationDetails')}
        description={
          viewing
            ? [viewing.reference, formatDate(viewing.performed_on)].filter(Boolean).join(' · ')
            : undefined
        }
        size="xl"
        scrollable
        headerCls="flex items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6"
        bodyCls="p-5 sm:p-6"
        footerCls="flex items-center justify-end gap-3 border-t border-border px-5 py-4 sm:px-6"
        footer={
          <>
            <Button variant="outline" onClick={() => setViewing(null)}>
              {t('common.close')}
            </Button>
            {canCreate && viewing && (
              <Button
                variant="outline"
                onClick={() => {
                  const row = viewing
                  setViewing(null)
                  openDuplicate(row)
                }}
              >
                <Duplicate {...SF} className="h-4 w-4" />
                {t('tachograph.duplicateOperation')}
              </Button>
            )}
            {canEdit && viewing && (
              <Button
                onClick={() => {
                  const row = viewing
                  setViewing(null)
                  openEdit(row)
                }}
              >
                <Edit {...SF} className="h-4 w-4" />
                {t('common.edit')}
              </Button>
            )}
          </>
        }
      >
        {viewing ? renderDetails(viewing) : null}
      </Modal>

      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title={t('tachograph.deleteOperation')}
        message={t('tachograph.deleteOperationConfirm', {
          vehicle: deleting?.vehicle ? `${deleting.vehicle.code} — ${deleting.vehicle.registration_plate}` : '—',
        })}
        loading={deletingBusy}
      />
    </div>
  )
}
