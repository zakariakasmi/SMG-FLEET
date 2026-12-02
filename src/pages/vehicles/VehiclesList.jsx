import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Upload01 as Upload, Download01 as Download, Eye, FilterFunnel01 as SlidersHorizontal, Truck01 as Truck, ChevronDown, ChevronUp, XClose, Edit01 as Edit, Trash01 as Trash, CurrencyDollar as Dollar, Clock, Columns01, Copy01 as Duplicate, ArrowUpRight, LayersTwo01 } from '@untitledui/icons'
import { useTranslation } from 'react-i18next'
import { vehiclesApi, categoriesApi, vehicleTypesApi, fuelTypesApi } from '../../services/api'
import { formatNumber, formatCurrency, formatDate, getStatusBadge, getVehicleTypeLabel, getFuelTypeLabel } from '../../utils/formatters'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import SearchInput from '../../components/ui/SearchInput'
import Select from '../../components/ui/Select'
import Table from '../../components/ui/Table'
import EmptyState from '../../components/ui/EmptyState'
import ErrorState from '../../components/ui/ErrorState'
import { ConfirmModal } from '../../components/ui/Modal'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '../../components/ui-shadcn/dropdown-menu'
import { useAuth } from '../../context/AuthContext'
import { useYear } from '../../context/YearContext'
import { useToast } from '../../context/ToastContext'
import VehicleDrawer from '../../components/vehicles/VehicleDrawer'
import EditVehicleModal from '../../components/vehicles/EditVehicleModal'
import EditVehicleChargesModal from '../../components/vehicles/EditVehicleChargesModal'
import BulkEditVehiclesModal from '../../components/vehicles/BulkEditVehiclesModal'

const SF = { strokeWidth: 1.75, fill: 'none' }
const PAGE_SIZE = 10
const COLUMNS_STORAGE_KEY = 'smg-vehicles-visible-columns'
const COLUMNS_ORDER_STORAGE_KEY = 'smg-vehicles-column-order'
const DEFAULT_VISIBLE_COLUMN_KEYS = [
  'code',
  'registration_plate',
  'ww_plate',
  'chassis_number',
  'vehicle_type',
  'brand',
  'category_name',
  'puissance_fiscale',
  'ptac',
  'total_charges',
  'status',
  'view',
]

function loadSavedColumnKeys() {
  try {
    const raw = localStorage.getItem(COLUMNS_STORAGE_KEY)
    if (!raw) return DEFAULT_VISIBLE_COLUMN_KEYS
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_VISIBLE_COLUMN_KEYS
    return parsed.includes('code') ? parsed : ['code', ...parsed]
  } catch {
    return DEFAULT_VISIBLE_COLUMN_KEYS
  }
}

function loadSavedColumnOrder() {
  try {
    const raw = localStorage.getItem(COLUMNS_ORDER_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const listCache = { key: '', vehicles: [], total: 0 }
const listScroll = { saved: null }
const makeListKey = (p) =>
  JSON.stringify([p.year, p.search, p.status, p.type, p.brand, p.category, p.hp, p.tonnage, p.sort, p.dir, p.page])

export default function VehiclesList() {
  const { t } = useTranslation()
  const { can } = useAuth()
  const { selectedYear } = useYear()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const canEditVehicles = can('editVehicles')
  const canAddVehicles = can('addVehicles')
  const canDeleteVehicles = can('deleteVehicles')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestSeq = useRef(0)

  const liveSearch = searchParams.get('search') || ''
  const statusFilter = searchParams.get('status') || ''
  const typeFilter = searchParams.get('type') || ''
  const brandFilter = searchParams.get('brand') || ''
  const categoryFilter = searchParams.get('category') || ''
  const hpFilter = searchParams.get('hp') || ''
  const tonnageFilter = searchParams.get('tonnage') || ''
  const canViewCharges = can('charges')
  const canEditCharges = canViewCharges && can('editCharges')
  const canAddTachograph = can('addTachograph')
  const canSelectRows = canEditVehicles || canDeleteVehicles
  const rawSortBy = searchParams.get('sort') || 'id'
  const sortBy = !canViewCharges && rawSortBy === 'total_charges' ? 'id' : rawSortBy
  const rawSortDir = searchParams.get('dir')
  const sortDir = rawSortDir === 'desc' ? 'desc' : rawSortDir === 'asc' ? 'asc' : sortBy === 'id' ? 'desc' : 'asc'
  const pageParam = parseInt(searchParams.get('page') || '1', 10)
  const currentPage = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam

  const listKey = makeListKey({
    year: selectedYear,
    search: liveSearch,
    status: statusFilter,
    type: typeFilter,
    brand: brandFilter,
    category: categoryFilter,
    hp: hpFilter,
    tonnage: tonnageFilter,
    sort: sortBy,
    dir: sortDir,
    page: currentPage,
  })
  const cachedSnapshot = listCache.key === listKey ? listCache : null
  const hasCached = Boolean(cachedSnapshot)

  const [vehicles, setVehicles] = useState(hasCached ? cachedSnapshot.vehicles : [])
  const [total, setTotal] = useState(hasCached ? cachedSnapshot.total : 0)
  const [loading, setLoading] = useState(!hasCached)
  const [error, setError] = useState(false)
  const [categories, setCategories] = useState([])
  const [typeOptions, setTypeOptions] = useState([])
  const [brandOptions, setBrandOptions] = useState([])
  const [vehicleTypeItems, setVehicleTypeItems] = useState([])
  const [fuelTypeItems, setFuelTypeItems] = useState([])
  const [drawerVehicle, setDrawerVehicle] = useState(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [selectedMap, setSelectedMap] = useState(() => new Map())
  const [selectingAll, setSelectingAll] = useState(false)
  const [bulkUpdating, setBulkUpdating] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [editModalVehicle, setEditModalVehicle] = useState(null)
  const [editChargesVehicle, setEditChargesVehicle] = useState(null)
  const [bulkEditOpen, setBulkEditOpen] = useState(false)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [singleDeleteVehicle, setSingleDeleteVehicle] = useState(null)
  const [singleDeleting, setSingleDeleting] = useState(false)
  const [visibleColumnKeys, setVisibleColumnKeys] = useState(loadSavedColumnKeys)
  const [columnOrderKeys, setColumnOrderKeys] = useState(loadSavedColumnOrder)
  const [draggedColKey, setDraggedColKey] = useState(null)
  const [dragOverColKey, setDragOverColKey] = useState(null)
  const searchInputRef = useRef(null)

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams)
    Object.entries(updates).forEach(([key, value]) => {
      if (value) {
        next.set(key, value)
      } else {
        next.delete(key)
      }
    })
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    categoriesApi
      .list()
      .then((data) => setCategories(data || []))
      .catch((err) => console.error('Error loading categories:', err))
  }, [])

  useEffect(() => {
    vehiclesApi
      .listOptions()
      .then((opts) => {
        setTypeOptions(opts.types || [])
        setBrandOptions(opts.brands || [])
      })
      .catch((err) => console.error('Error loading filter options:', err))

    vehicleTypesApi
      .list()
      .then((data) => setVehicleTypeItems(data || []))
      .catch((err) => console.error('Error loading vehicle types:', err))

    fuelTypesApi
      .list()
      .then((data) => setFuelTypeItems(data || []))
      .catch((err) => console.error('Error loading fuel types:', err))
  }, [])

  useEffect(() => {
    const seq = ++requestSeq.current
    const key = makeListKey({
      year: selectedYear,
      search: liveSearch,
      status: statusFilter,
      type: typeFilter,
      brand: brandFilter,
      category: categoryFilter,
      hp: hpFilter,
      tonnage: tonnageFilter,
      sort: sortBy,
      dir: sortDir,
      page: currentPage,
    })
    const snap = listCache.key === key ? listCache : null
    if (!snap) {
      setLoading(true)
      setError(false)
    }
    const filters = {
      year: selectedYear,
      search: liveSearch,
      status: statusFilter,
      type: typeFilter,
      brand: brandFilter,
      categoryId: categoryFilter,
      hp: hpFilter,
      tonnage: tonnageFilter,
      sortBy,
      sortDir,
      page: currentPage,
      pageSize: PAGE_SIZE,
    }
    vehiclesApi
      .search(filters)
      .then(({ data, count }) => {
        if (seq !== requestSeq.current) return
        listCache.key = key
        listCache.vehicles = data || []
        listCache.total = count || 0
        setVehicles(data || [])
        setTotal(count || 0)
        if (count > 0 && Math.ceil(count / PAGE_SIZE) < currentPage) {
          updateParams({ page: '' })
        }
      })
      .catch((err) => {
        if (seq !== requestSeq.current) return
        console.error('Error loading vehicles:', err)
        if (!snap) {
          setError(true)
          setVehicles([])
          setTotal(0)
        }
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false)
      })
  }, [liveSearch, statusFilter, typeFilter, brandFilter, categoryFilter, hpFilter, tonnageFilter, sortBy, sortDir, currentPage, retryKey, refreshKey, selectedYear])

  useEffect(() => {
    const main = document.querySelector('main')
    const onScroll = () => {
      if (main) listScroll.saved = main.scrollTop
    }
    if (main) main.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (main) main.removeEventListener('scroll', onScroll)
    }
  }, [])

  const scrollTargetRef = useRef(null)

  useEffect(() => {
    if (listScroll.saved == null) return
    scrollTargetRef.current = listScroll.saved
    const main = document.querySelector('main')
    if (!main) return
    requestAnimationFrame(() => {
      main.scrollTop = scrollTargetRef.current
    })
  }, [])

  useEffect(() => {
    if (loading) return
    const main = document.querySelector('main')
    if (!main || scrollTargetRef.current == null) return
    const target = scrollTargetRef.current
    scrollTargetRef.current = null
    requestAnimationFrame(() => {
      main.scrollTop = target
    })
  }, [loading])

  const hasActiveFilters = Boolean(
    liveSearch || statusFilter || typeFilter || brandFilter || categoryFilter || hpFilter || tonnageFilter
  )

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages)

  const toggleSort = (columnKey) => {
    if (sortBy === columnKey) {
      updateParams({ dir: sortDir === 'asc' ? 'desc' : 'asc', page: '' })
    } else {
      updateParams({ sort: columnKey, dir: 'asc', page: '' })
    }
  }

  const handlePageChange = (page) => {
    if (page < 1 || page > totalPages) return
    updateParams({ page: page > 1 ? String(page) : '' })
  }

  useEffect(() => {
    setSelectedIds(new Set())
    setSelectedMap(new Map())
  }, [liveSearch, statusFilter, typeFilter, brandFilter, categoryFilter, hpFilter, tonnageFilter, selectedYear])

  useEffect(() => {
    if (selectedIds.size === 0 || vehicles.length === 0) return
    setSelectedMap((prev) => {
      let changed = false
      const next = new Map(prev)
      for (const v of vehicles) {
        if (selectedIds.has(v.id)) {
          const existing = next.get(v.id)
          if (!existing || !existing.registration_plate || existing !== v) {
            next.set(v.id, v)
            changed = true
          }
        }
      }
      return changed ? next : prev
    })
  }, [vehicles, selectedIds])

  const handleSelectionChange = (nextSet) => {
    setSelectedIds(nextSet)
    setSelectedMap((prev) => {
      const next = new Map()
      const byId = new Map(vehicles.map((v) => [v.id, v]))
      for (const id of nextSet) {
        const currentRow = byId.get(id)
        if (currentRow) {
          next.set(id, currentRow)
        } else if (prev.has(id)) {
          next.set(id, prev.get(id))
        }
      }
      return next
    })
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
    setSelectedMap(new Map())
  }

  const handleSelectAllMatching = async () => {
    if (selectingAll) return
    setSelectingAll(true)
    try {
      const allMatching = await vehiclesApi.searchIds({
        year: selectedYear,
        search: liveSearch,
        status: statusFilter,
        type: typeFilter,
        brand: brandFilter,
        categoryId: categoryFilter,
        hp: hpFilter,
        tonnage: tonnageFilter,
      })
      const nextIds = new Set(allMatching.map((r) => r.id))
      const byId = new Map(vehicles.map((v) => [v.id, v]))
      const nextMap = new Map()
      for (const item of allMatching) {
        nextMap.set(item.id, byId.get(item.id) || selectedMap.get(item.id) || item)
      }
      setSelectedIds(nextIds)
      setSelectedMap(nextMap)
    } catch (err) {
      console.error('Error selecting all matching vehicles:', err)
      showToast(err?.message || t('vehicles.selectAllFailed'), 'error')
    } finally {
      setSelectingAll(false)
    }
  }

  const openDrawer = (vehicle) => {
    setDrawerVehicle(vehicle)
    setDrawerOpen(true)
  }

  const openSingleEdit = async (vehicle) => {
    if (!vehicle) return
    if (vehicle.registration_plate) {
      setEditModalVehicle(vehicle)
      return
    }
    try {
      const full = await vehiclesApi.getByCode(vehicle.code)
      setEditModalVehicle(full)
    } catch (err) {
      console.error('Error loading vehicle for edit:', err)
      showToast(t('vehicles.failedToLoadVehicle'), 'error')
    }
  }

  const openSingleEditCharges = async (vehicle) => {
    if (!vehicle) return
    if (vehicle.registration_plate) {
      setEditChargesVehicle(vehicle)
      return
    }
    try {
      const full = await vehiclesApi.getByCode(vehicle.code)
      setEditChargesVehicle(full)
    } catch (err) {
      console.error('Error loading vehicle for charges:', err)
      showToast(t('vehicles.failedToLoadVehicle'), 'error')
    }
  }

  const selectedVehicles = Array.from(selectedIds)
    .map((id) => vehicles.find((v) => v.id === id) || selectedMap.get(id))
    .filter(Boolean)
  const singleSelectedVehicle = selectedIds.size === 1 ? selectedVehicles[0] || null : null

  const handleBulkUpdate = async (updates) => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0 || bulkUpdating) return
    setBulkUpdating(true)
    try {
      const updatedRows = await vehiclesApi.bulkUpdate(ids, updates)
      listCache.key = ''
      clearSelection()
      setRefreshKey((k) => k + 1)
      if (drawerVehicle && updatedRows.length > 0) {
        const match = updatedRows.find((r) => r.id === drawerVehicle.id)
        if (match) {
          setDrawerVehicle((prev) => (prev ? { ...prev, ...match } : prev))
        }
      }
      showToast(t('vehicles.bulkUpdated', { count: ids.length }), 'success')
    } catch (err) {
      console.error('Error updating selected vehicles:', err)
      showToast(err?.message || t('vehicles.bulkUpdateFailed'), 'error')
      throw err
    } finally {
      setBulkUpdating(false)
    }
  }

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0 || bulkDeleting) return
    setBulkDeleting(true)
    try {
      await vehiclesApi.bulkDelete(ids)
      listCache.key = ''
      clearSelection()
      if (drawerVehicle && ids.includes(drawerVehicle.id)) {
        setDrawerOpen(false)
        setDrawerVehicle(null)
      }
      setBulkDeleteOpen(false)
      setRefreshKey((k) => k + 1)
      showToast(t('vehicles.bulkDeleted', { count: ids.length }), 'success')
    } catch (err) {
      console.error('Error deleting selected vehicles:', err)
      showToast(err?.message || t('vehicles.bulkDeleteFailed'), 'error')
    } finally {
      setBulkDeleting(false)
    }
  }

  const handleSingleStatusChange = async (vehicle, status) => {
    if (!vehicle || vehicle.status === status || bulkUpdating) return
    setBulkUpdating(true)
    try {
      await vehiclesApi.bulkUpdate([vehicle.id], { status })
      listCache.key = ''
      setRefreshKey((k) => k + 1)
      if (drawerVehicle?.id === vehicle.id) {
        setDrawerVehicle((prev) => (prev ? { ...prev, status } : prev))
      }
      showToast(t('vehicles.vehicleUpdated'), 'success')
    } catch (err) {
      console.error('Error updating vehicle status:', err)
      showToast(err?.message || t('vehicles.failedToSave'), 'error')
    } finally {
      setBulkUpdating(false)
    }
  }

  const handleSingleDelete = async () => {
    if (!singleDeleteVehicle || singleDeleting) return
    setSingleDeleting(true)
    try {
      await vehiclesApi.delete(singleDeleteVehicle.id)
      listCache.key = ''
      setSelectedIds((prev) => {
        if (!prev.has(singleDeleteVehicle.id)) return prev
        const next = new Set(prev)
        next.delete(singleDeleteVehicle.id)
        return next
      })
      if (drawerVehicle?.id === singleDeleteVehicle.id) {
        setDrawerOpen(false)
        setDrawerVehicle(null)
      }
      setSingleDeleteVehicle(null)
      setRefreshKey((k) => k + 1)
      showToast(t('vehicles.vehicleDeleted'), 'success')
    } catch (err) {
      console.error('Error deleting vehicle:', err)
      showToast(err?.message || t('vehicles.failedToDelete'), 'error')
    } finally {
      setSingleDeleting(false)
    }
  }

  const allColumns = [
    {
      key: 'code',
      label: t('vehicles.code'),
      sortable: true,
      locked: true,
      render: (row) => (
        <span className="font-medium text-primary">{row.code}</span>
      ),
    },
    {
      key: 'registration_plate',
      label: t('vehicles.regPlate'),
      sortable: true,
    },
    {
      key: 'ww_plate',
      label: t('vehicles.wwPlate'),
      sortable: true,
      render: (row) => row.ww_plate || '-',
    },
    {
      key: 'chassis_number',
      label: t('vehicles.chassisNumber'),
      sortable: true,
      render: (row) => row.chassis_number || '-',
    },
    {
      key: 'vehicle_type',
      label: t('vehicles.vehicleType'),
      sortable: true,
      render: (row) => getVehicleTypeLabel(row.vehicle_type),
    },
    {
      key: 'brand',
      label: t('vehicles.brand'),
      sortable: true,
    },
    {
      key: 'fuel_type',
      label: t('vehicles.fuelType'),
      sortable: true,
      render: (row) => (row.fuel_type ? getFuelTypeLabel(row.fuel_type) : '-'),
    },
    {
      key: 'category_name',
      label: t('vehicles.category'),
      sortable: true,
      render: (row) => row.category_name || '-',
    },
    {
      key: 'puissance_fiscale',
      label: t('vehicles.puissanceFiscale'),
      sortable: true,
      render: (row) => formatNumber(row.puissance_fiscale),
    },
    {
      key: 'ptac',
      label: t('vehicles.ptac'),
      sortable: true,
      render: (row) => formatNumber(row.ptac),
    },
    {
      key: 'purchase_date',
      label: t('columns.purchaseDate'),
      sortable: true,
      render: (row) => formatDate(row.purchase_date),
    },
    ...(canViewCharges
      ? [
          {
            key: 'total_charges',
            label: t('vehicles.annualCharges'),
            sortable: true,
            render: (row) => formatCurrency(row.total_charges),
          },
        ]
      : []),
    {
      key: 'status',
      label: t('common.status'),
      sortable: true,
      render: (row) => {
        const badge = getStatusBadge(row.status)
        return (
          <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${badge.className}`}>
            {badge.label}
          </span>
        )
      },
    },
    {
      key: 'notes',
      label: t('columns.notes'),
      sortable: false,
      render: (row) => (
        <span className="block max-w-[220px] truncate" title={row.notes || ''}>
          {row.notes || '-'}
        </span>
      ),
    },
    {
      key: 'view',
      label: t('vehicles.view'),
      render: (row) => (
        <span
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          onClick={(e) => {
            e.stopPropagation()
            navigate(`/vehicles/${row.code}`)
          }}
        >
          <Eye {...SF} className="w-4 h-4" />
          {t('common.view')}
        </span>
      ),
    },
  ]

  const visibleColumnSet = new Set(visibleColumnKeys)
  visibleColumnSet.add('code')

  const colMap = new Map(allColumns.map((col) => [col.key, col]))
  const orderedAllColumns = [
    ...columnOrderKeys.map((key) => colMap.get(key)).filter(Boolean),
    ...allColumns.filter((col) => !columnOrderKeys.includes(col.key)),
  ]
  const columns = orderedAllColumns.filter((col) => visibleColumnSet.has(col.key))

  const persistVisibleColumns = (nextKeys) => {
    const validKeySet = new Set(allColumns.map((c) => c.key))
    const normalized = orderedAllColumns
      .map((c) => c.key)
      .filter((key) => key === 'code' || (validKeySet.has(key) && nextKeys.includes(key)))
    setVisibleColumnKeys(normalized)
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // ignore storage errors
    }
  }

  const persistColumnOrder = (nextOrderKeys) => {
    setColumnOrderKeys(nextOrderKeys)
    try {
      if (nextOrderKeys.length === 0) {
        localStorage.removeItem(COLUMNS_ORDER_STORAGE_KEY)
      } else {
        localStorage.setItem(COLUMNS_ORDER_STORAGE_KEY, JSON.stringify(nextOrderKeys))
      }
    } catch {
      // ignore storage errors
    }
  }

  const moveColumn = (key, delta) => {
    const current = orderedAllColumns.map((c) => c.key)
    const idx = current.indexOf(key)
    const targetIdx = idx + delta
    if (idx === -1 || targetIdx < 0 || targetIdx >= current.length) return
    const next = [...current]
    const [moved] = next.splice(idx, 1)
    next.splice(targetIdx, 0, moved)
    persistColumnOrder(next)
  }

  const reorderColumn = (fromKey, toKey) => {
    if (!fromKey || !toKey || fromKey === toKey) return
    const current = orderedAllColumns.map((c) => c.key)
    const fromIdx = current.indexOf(fromKey)
    const toIdx = current.indexOf(toKey)
    if (fromIdx === -1 || toIdx === -1) return
    const next = [...current]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    persistColumnOrder(next)
  }

  const toggleColumnVisibility = (key, checked) => {
    if (key === 'code') return
    const next = new Set(visibleColumnSet)
    if (checked) {
      next.add(key)
    } else {
      next.delete(key)
      if (sortBy === key) {
        updateParams({ sort: '', dir: '' })
      }
    }
    persistVisibleColumns([...next])
  }

  const showAllColumns = () => {
    persistVisibleColumns(orderedAllColumns.map((c) => c.key))
  }

  const resetColumns = () => {
    if (sortBy !== 'id' && !DEFAULT_VISIBLE_COLUMN_KEYS.includes(sortBy)) {
      updateParams({ sort: '', dir: '' })
    }
    persistColumnOrder([])
    setVisibleColumnKeys(DEFAULT_VISIBLE_COLUMN_KEYS)
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(DEFAULT_VISIBLE_COLUMN_KEYS))
    } catch {
      // ignore storage errors
    }
  }

  const getVehicleRowActions = (row) => {
    const isInBulkSelection = selectedIds.size > 1 && selectedIds.has(row.id)
    const actions = [
      {
        type: 'label',
        label: [row.code, row.registration_plate].filter(Boolean).join(' · '),
      },
      {
        id: 'view',
        label: t('vehicles.viewDetails'),
        icon: Eye,
        shortcut: 'Enter',
        onSelect: (r) => openDrawer(r),
      },
      {
        id: 'open-page',
        label: t('ui.openFullPage'),
        icon: ArrowUpRight,
        shortcut: 'O',
        onSelect: (r) => navigate(`/vehicles/${r.code}`),
      },
    ]

    if (canEditVehicles || canAddVehicles || canEditCharges || canAddTachograph) {
      actions.push({ type: 'separator' })
    }

    if (canEditVehicles) {
      actions.push({
        id: 'edit',
        label: t('vehicles.editVehicle'),
        icon: Edit,
        shortcut: 'E',
        onSelect: (r) => openSingleEdit(r),
      })
    }
    if (canAddVehicles) {
      actions.push({
        id: 'duplicate',
        label: t('vehicles.duplicate'),
        icon: Duplicate,
        shortcut: 'D',
        onSelect: (r) => navigate(`/vehicles/new?clone=${r.id}`),
      })
    }
    if (canEditCharges) {
      actions.push({
        id: 'edit-charges',
        label: t('vehicles.editCharges'),
        icon: Dollar,
        shortcut: 'G',
        onSelect: (r) => openSingleEditCharges(r),
      })
    }
    if (canAddTachograph) {
      actions.push({
        id: 'log-tacho',
        label: t('tachograph.logRevision'),
        icon: Clock,
        shortcut: 'T',
        onSelect: (r) => navigate(`/tachograph?new=1&vehicle=${r.id}`),
      })
    }
    if (canEditVehicles) {
      actions.push({
        id: 'change-status',
        label: t('vehicles.changeStatus'),
        icon: LayersTwo01,
        children: [
          {
            id: 'status-active',
            label: t('common.active'),
            disabled: row.status === 'active' || bulkUpdating,
            onSelect: (r) => handleSingleStatusChange(r, 'active'),
          },
          {
            id: 'status-sold',
            label: t('common.sold'),
            disabled: row.status === 'sold' || bulkUpdating,
            onSelect: (r) => handleSingleStatusChange(r, 'sold'),
          },
        ],
      })
    }

    if (canDeleteVehicles) {
      actions.push({ type: 'separator' })
      actions.push({
        id: 'delete',
        label: isInBulkSelection
          ? `${t('common.delete')} (${selectedIds.size})`
          : t('common.delete'),
        icon: Trash,
        variant: 'destructive',
        shortcut: 'Del',
        keyCode: 'delete',
        onSelect: (r) => {
          if (selectedIds.size > 1 && selectedIds.has(r.id)) {
            setBulkDeleteOpen(true)
          } else {
            setSingleDeleteVehicle(r)
          }
        },
      })
    }

    return actions
  }

  const tableShortcuts = [
    {
      key: '/',
      keyLabel: '/',
      label: t('ui.shortcutFocusSearch'),
      onTrigger: () => searchInputRef.current?.focus(),
    },
    ...(canAddVehicles
      ? [
          {
            key: 'n',
            keyLabel: 'N',
            label: t('vehicles.addVehicle'),
            onTrigger: () => navigate('/vehicles/new'),
          },
        ]
      : []),
  ]

  let body
  if (!loading && error) {
    body = (
      <div className="rounded-md p-4 border border-border bg-card">
        <ErrorState
          title={t('vehicles.failedToLoad')}
          description={t('ui.errorLoadDesc')}
          onRetry={() => setRetryKey((k) => k + 1)}
        />
      </div>
    )
  } else if (!loading && total === 0 && !hasActiveFilters) {
    body = (
      <EmptyState
        title={t('vehicles.noVehiclesFound')}
        description={t('vehicles.noVehiclesDesc')}
        action={
          <div className="flex gap-2">
            {can('addVehicles') && (
              <Button onClick={() => navigate('/vehicles/new')}>
                {t('vehicles.addVehicle')}
              </Button>
            )}
            {can('import') && (
              <Button variant="secondary" onClick={() => navigate('/import')}>
                {t('common.import')}
              </Button>
            )}
          </div>
        }
      />
    )
  } else {
    body = (
      <Table
        columns={columns}
        data={vehicles}
        loading={loading}
        skeletonRows={6}
        onRowClick={openDrawer}
        selectedRowKey={drawerOpen ? drawerVehicle?.id : null}
        getRowKey={(row) => row.id}
        selectable={canSelectRows}
        selectedKeys={selectedIds}
        onSelectionChange={handleSelectionChange}
        pagination={total > PAGE_SIZE}
        currentPage={safePage}
        totalPages={totalPages}
        onPageChange={handlePageChange}
        sortColumn={sortBy}
        sortDirection={sortDir}
        onSortChange={toggleSort}
        getRowActions={getVehicleRowActions}
        getRowCopyText={(row) => row.code || row.registration_plate}
        shortcuts={tableShortcuts}
        emptyMessage={hasActiveFilters ? t('vehicles.noVehiclesSearch') : t('ui.noData')}
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center bg-primary/10 text-primary"
          >
            <Truck {...SF} className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">{t('vehicles.title')}</h1>
            <p className="text-sm mt-0.5 text-muted-foreground">{t('vehicles.subtitle')}</p>
          </div>
        </div>

        <div className="flex gap-2">
          {can('import') && (
            <Button variant="secondary" onClick={() => navigate('/import')}>
              <Upload {...SF} className="w-4 h-4 mr-2" />
              {t('common.import')}
            </Button>
          )}
          {can('export') && (
            <Button variant="secondary" onClick={() => navigate('/export')}>
              <Download {...SF} className="w-4 h-4 mr-2" />
              {t('common.export')}
            </Button>
          )}
          {can('addVehicles') && (
            <Button onClick={() => navigate('/vehicles/new')}>
              <Plus {...SF} className="w-4 h-4 mr-2" />
              {t('vehicles.addVehicle')}
            </Button>
          )}
        </div>
      </div>

      {/* Search + Filters */}
      <div className="rounded-lg p-4 border border-border bg-card">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <SearchInput
              ref={searchInputRef}
              placeholder={t('vehicles.searchPlaceholder')}
              value={liveSearch}
              onChange={(e) => updateParams({ search: e.target.value, page: '' })}
              onSearch={(val) => {
                if (val !== liveSearch) {
                  updateParams({ search: val, page: '' })
                }
              }}
              clearLabel={t('common.close')}
            />
          </div>
          <div className="sm:w-44">
            <Select
              value={statusFilter}
              onChange={(e) => updateParams({ status: e.target.value, page: '' })}
              options={[
                { value: 'active', label: t('common.active') },
                { value: 'sold', label: t('common.sold') },
              ]}
              placeholder={t('common.status')}
              showAll
              allLabel={t('common.all')}
            />
          </div>
          <Button variant="secondary" onClick={() => setShowFilters(!showFilters)}>
            <SlidersHorizontal {...SF} className="w-4 h-4 mr-2" />
            {t('common.filters')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">
                <Columns01 {...SF} className="w-4 h-4 mr-1.5" />
                {t('vehicles.columnsBtn')}
                <span className="ml-1 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {columns.length}/{allColumns.length}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel className="flex items-center justify-between">
                <span>{t('vehicles.selectColumns')}</span>
                <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                  {columns.length}/{allColumns.length}
                </span>
              </DropdownMenuLabel>
              <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">
                {t('vehicles.columnsOrderHint')}
              </p>
              <DropdownMenuSeparator />
              <div className="max-h-80 overflow-y-auto px-1 py-1 space-y-0.5">
                {orderedAllColumns.map((col, idx) => {
                  const isVisible = visibleColumnSet.has(col.key)
                  const isDragOver = dragOverColKey === col.key && draggedColKey !== col.key
                  return (
                    <div
                      key={col.key}
                      draggable
                      onDragStart={(e) => {
                        setDraggedColKey(col.key)
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', col.key)
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        if (dragOverColKey !== col.key) setDragOverColKey(col.key)
                      }}
                      onDragLeave={() => {
                        if (dragOverColKey === col.key) setDragOverColKey(null)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        const sourceKey = draggedColKey || e.dataTransfer.getData('text/plain')
                        reorderColumn(sourceKey, col.key)
                        setDraggedColKey(null)
                        setDragOverColKey(null)
                      }}
                      onDragEnd={() => {
                        setDraggedColKey(null)
                        setDragOverColKey(null)
                      }}
                      className={`flex items-center gap-1.5 rounded-sm px-1.5 py-1 transition-colors hover:bg-muted/70 ${
                        isDragOver ? 'border-t-2 border-primary bg-primary/5' : ''
                      } ${draggedColKey === col.key ? 'opacity-50' : ''}`}
                    >
                      <span
                        className="cursor-grab text-muted-foreground/60 hover:text-muted-foreground active:cursor-grabbing"
                        aria-hidden="true"
                      >
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                          <circle cx="3.5" cy="2.5" r="1" />
                          <circle cx="8.5" cy="2.5" r="1" />
                          <circle cx="3.5" cy="6" r="1" />
                          <circle cx="8.5" cy="6" r="1" />
                          <circle cx="3.5" cy="9.5" r="1" />
                          <circle cx="8.5" cy="9.5" r="1" />
                        </svg>
                      </span>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isVisible}
                          disabled={Boolean(col.locked)}
                          onChange={(e) => toggleColumnVisibility(col.key, e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-input accent-primary disabled:opacity-50"
                        />
                        <span className="truncate text-[13px] font-medium text-foreground">
                          {col.label}
                        </span>
                      </label>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation()
                            moveColumn(col.key, -1)
                          }}
                          title={t('vehicles.moveColumnUp')}
                          aria-label={t('vehicles.moveColumnUp')}
                          className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ChevronUp {...SF} className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === orderedAllColumns.length - 1}
                          onClick={(e) => {
                            e.stopPropagation()
                            moveColumn(col.key, 1)
                          }}
                          title={t('vehicles.moveColumnDown')}
                          aria-label={t('vehicles.moveColumnDown')}
                          className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ChevronDown {...SF} className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault()
                  showAllColumns()
                }}
              >
                {t('vehicles.showAllColumns')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault()
                  resetColumns()
                }}
              >
                {t('vehicles.resetColumns')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {(sortBy !== 'id' || sortDir !== 'desc') && (
            <Button
              variant="secondary"
              onClick={() => updateParams({ sort: '', dir: '', page: '' })}
              title={t('vehicles.sortByLatest')}
            >
              <Clock {...SF} className="w-4 h-4 mr-1.5" />
              {t('vehicles.sortByLatest')}
            </Button>
          )}
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3 pt-3 border-t border-border">
            <Select
              value={typeFilter}
              onChange={(e) => updateParams({ type: e.target.value, page: '' })}
              options={typeOptions.map((type) => ({ value: type, label: getVehicleTypeLabel(type) }))}
              placeholder={t('vehicles.vehicleType')}
              showAll
              allLabel={t('common.all')}
            />
            <Select
              value={brandFilter}
              onChange={(e) => updateParams({ brand: e.target.value, page: '' })}
              options={brandOptions.map((brand) => ({ value: brand, label: brand }))}
              placeholder={t('vehicles.brand')}
              showAll
              allLabel={t('common.all')}
            />
            <Select
              value={categoryFilter}
              onChange={(e) => updateParams({ category: e.target.value, page: '' })}
              options={categories.map((category) => ({ value: category.id, label: category.name }))}
              placeholder={t('vehicles.category')}
              showAll
              allLabel={t('common.all')}
            />
            <Input
              type="number"
              placeholder={t('vehicles.puissanceFiscale')}
              value={hpFilter}
              onChange={(e) => updateParams({ hp: e.target.value, page: '' })}
            />
            <Input
              type="number"
              placeholder={t('vehicles.ptac')}
              value={tonnageFilter}
              onChange={(e) => updateParams({ tonnage: e.target.value, page: '' })}
            />
          </div>
        )}
      </div>

      {/* Bulk / Quick Actions Bar */}
      {canSelectRows && selectedIds.size > 0 && (
        <div
          aria-label={t('vehicles.bulkActions')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 px-4 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="inline-flex items-center rounded-md bg-primary/10 px-2.5 py-1 text-sm font-semibold text-primary">
              {t('vehicles.selectedCount', { count: selectedIds.size })}
            </span>
            {total > selectedIds.size && (
              <button
                type="button"
                disabled={bulkUpdating || bulkDeleting || selectingAll}
                onClick={handleSelectAllMatching}
                className="inline-flex items-center rounded-md bg-card px-2.5 py-1 text-xs font-semibold text-primary ring-1 ring-primary/25 transition-colors hover:bg-primary/10 disabled:opacity-50"
              >
                {t('vehicles.selectAllMatching', { count: total })}
              </button>
            )}
            <button
              type="button"
              disabled={bulkUpdating || bulkDeleting || selectingAll}
              onClick={clearSelection}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <XClose {...SF} className="w-3.5 h-3.5" />
              {t('vehicles.clearSelection')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" disabled={bulkUpdating || bulkDeleting || selectingAll}>
                  {t('vehicles.bulkActions')}
                  <ChevronDown {...SF} className="w-4 h-4 ml-1.5 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>
                  {t('vehicles.selectedCount', { count: selectedIds.size })}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />

                {singleSelectedVehicle && (
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => openDrawer(singleSelectedVehicle)}>
                      <Eye {...SF} className="w-4 h-4 text-muted-foreground" />
                      {t('vehicles.viewDetails')}
                    </DropdownMenuItem>
                    {canEditVehicles && (
                      <DropdownMenuItem onClick={() => openSingleEdit(singleSelectedVehicle)}>
                        <Edit {...SF} className="w-4 h-4 text-muted-foreground" />
                        {t('vehicles.editVehicle')}
                      </DropdownMenuItem>
                    )}
                    {canAddVehicles && (
                      <DropdownMenuItem
                        onClick={() => navigate(`/vehicles/new?clone=${singleSelectedVehicle.id}`)}
                      >
                        <Duplicate {...SF} className="w-4 h-4 text-muted-foreground" />
                        {t('vehicles.duplicate')}
                      </DropdownMenuItem>
                    )}
                    {canEditCharges && (
                      <DropdownMenuItem onClick={() => openSingleEditCharges(singleSelectedVehicle)}>
                        <Dollar {...SF} className="w-4 h-4 text-muted-foreground" />
                        {t('vehicles.editCharges')}
                      </DropdownMenuItem>
                    )}
                    {canAddTachograph && (
                      <DropdownMenuItem
                        onClick={() => navigate(`/tachograph?new=1&vehicle=${singleSelectedVehicle.id}`)}
                      >
                        <Clock {...SF} className="w-4 h-4 text-muted-foreground" />
                        {t('tachograph.logRevision')}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                )}

                {selectedIds.size > 1 && canEditVehicles && (
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => setBulkEditOpen(true)}>
                      <Edit {...SF} className="w-4 h-4 text-muted-foreground" />
                      {t('vehicles.bulkEdit')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                )}

                {canEditVehicles && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger disabled={bulkUpdating}>
                          {t('vehicles.changeStatus')}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-48">
                          <DropdownMenuItem
                            disabled={bulkUpdating}
                            onClick={() => handleBulkUpdate({ status: 'active' })}
                          >
                            <span className="h-2 w-2 rounded-full bg-success" />
                            {t('common.active')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={bulkUpdating}
                            onClick={() => handleBulkUpdate({ status: 'sold' })}
                          >
                            <span className="h-2 w-2 rounded-full bg-muted-foreground" />
                            {t('common.sold')}
                          </DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger disabled={bulkUpdating}>
                          {t('vehicles.changeCategory')}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-56">
                          {categories.length === 0 ? (
                            <DropdownMenuItem disabled>{t('vehicles.noCategories')}</DropdownMenuItem>
                          ) : (
                            categories.map((category) => (
                              <DropdownMenuItem
                                key={category.id}
                                disabled={bulkUpdating}
                                onClick={() => handleBulkUpdate({ category_id: category.id })}
                              >
                                <span className="truncate">{category.name}</span>
                              </DropdownMenuItem>
                            ))
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            disabled={bulkUpdating}
                            onClick={() => handleBulkUpdate({ category_id: null })}
                            className="text-muted-foreground"
                          >
                            {t('vehicles.clearCategory')}
                          </DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger disabled={bulkUpdating}>
                          {t('vehicles.changeVehicleType')}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-56">
                          {vehicleTypeItems.length === 0 ? (
                            <DropdownMenuItem disabled>{t('vehicles.noOptions')}</DropdownMenuItem>
                          ) : (
                            vehicleTypeItems.map((vt) => (
                              <DropdownMenuItem
                                key={vt.id}
                                disabled={bulkUpdating}
                                onClick={() =>
                                  handleBulkUpdate({ vehicle_type: vt.name, type_id: vt.id })
                                }
                              >
                                <span className="truncate">{getVehicleTypeLabel(vt.name)}</span>
                              </DropdownMenuItem>
                            ))
                          )}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger disabled={bulkUpdating}>
                          {t('vehicles.changeFuelType')}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-48">
                          {fuelTypeItems.length === 0 ? (
                            <DropdownMenuItem disabled>{t('vehicles.noOptions')}</DropdownMenuItem>
                          ) : (
                            fuelTypeItems.map((ft) => (
                              <DropdownMenuItem
                                key={ft.id}
                                disabled={bulkUpdating}
                                onClick={() =>
                                  handleBulkUpdate({ fuel_type: ft.name, fuel_type_id: ft.id })
                                }
                              >
                                <span className="truncate">{ft.name}</span>
                              </DropdownMenuItem>
                            ))
                          )}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger disabled={bulkUpdating}>
                          {t('vehicles.changeBrand')}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-52">
                          {brandOptions.length === 0 ? (
                            <DropdownMenuItem disabled>{t('vehicles.noOptions')}</DropdownMenuItem>
                          ) : (
                            brandOptions.map((brand) => (
                              <DropdownMenuItem
                                key={brand}
                                disabled={bulkUpdating}
                                onClick={() => handleBulkUpdate({ brand })}
                              >
                                <span className="truncate">{brand}</span>
                              </DropdownMenuItem>
                            ))
                          )}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    </DropdownMenuGroup>
                  </>
                )}

                {canDeleteVehicles && (
                  <>
                    {(singleSelectedVehicle || canEditVehicles) && <DropdownMenuSeparator />}
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={bulkUpdating || bulkDeleting}
                      onClick={() => setBulkDeleteOpen(true)}
                    >
                      <Trash {...SF} className="w-4 h-4" />
                      {t('common.delete')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}

      {/* Table */}
      {body}

      {/* Detail Drawer */}
      <VehicleDrawer
        vehicle={drawerVehicle}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false)
          setDrawerVehicle(null)
        }}
        onChanged={() => {
          listCache.key = ''
          setRefreshKey((k) => k + 1)
        }}
      />

      {/* Single Edit Modal (Quick Action) */}
      {canEditVehicles && (
        <EditVehicleModal
          isOpen={Boolean(editModalVehicle)}
          onClose={() => setEditModalVehicle(null)}
          vehicle={editModalVehicle}
          onSuccess={() => {
            listCache.key = ''
            setRefreshKey((k) => k + 1)
          }}
        />
      )}

      {/* Single Edit Charges Modal (Quick Action) */}
      {canEditCharges && (
        <EditVehicleChargesModal
          isOpen={Boolean(editChargesVehicle)}
          onClose={() => setEditChargesVehicle(null)}
          vehicle={editChargesVehicle}
          onSuccess={() => {
            listCache.key = ''
            setRefreshKey((k) => k + 1)
          }}
        />
      )}

      {/* Bulk Edit Modal (Quick Action) */}
      {canEditVehicles && (
        <BulkEditVehiclesModal
          isOpen={bulkEditOpen}
          onClose={() => setBulkEditOpen(false)}
          selectedVehicles={selectedVehicles}
          selectedCount={selectedIds.size}
          categories={categories}
          vehicleTypes={vehicleTypeItems}
          fuelTypes={fuelTypeItems}
          brandOptions={brandOptions}
          onSubmit={handleBulkUpdate}
        />
      )}

      {/* Bulk Delete Confirmation (Quick Action) */}
      {canDeleteVehicles && (
        <ConfirmModal
          isOpen={bulkDeleteOpen}
          onClose={() => !bulkDeleting && setBulkDeleteOpen(false)}
          onConfirm={handleBulkDelete}
          title={t('vehicles.bulkDeleteTitle')}
          message={
            singleSelectedVehicle
              ? t('vehicles.deleteVehicleConfirm', { code: singleSelectedVehicle.code })
              : t('vehicles.bulkDeleteConfirm', { count: selectedIds.size })
          }
          confirmText={t('common.delete')}
          loading={bulkDeleting}
        />
      )}

      {/* Single Delete Confirmation (Context Menu / Keyboard Shortcut) */}
      {canDeleteVehicles && (
        <ConfirmModal
          isOpen={Boolean(singleDeleteVehicle)}
          onClose={() => !singleDeleting && setSingleDeleteVehicle(null)}
          onConfirm={handleSingleDelete}
          title={t('vehicles.deleteVehicle')}
          message={t('vehicles.deleteVehicleConfirm', { code: singleDeleteVehicle?.code || '' })}
          confirmText={t('common.delete')}
          loading={singleDeleting}
        />
      )}
    </div>
  )
}