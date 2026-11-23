import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { vehicleTypesApi } from '../../services/api'
import { useToast } from '../../context/ToastContext'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import Select from '../ui/Select'
import Input from '../ui/Input'
import AutocompleteInput from '../ui/AutocompleteInput'

const INITIAL_FORM = {
  status: '',
  category: '',
  vehicle_type: '',
  brand: '',
  fuel_type: '',
  puissance_fiscale: '',
  ptac: '',
  notes: '',
}

export default function BulkEditVehiclesModal({
  isOpen,
  onClose,
  selectedVehicles = [],
  selectedCount = 0,
  categories = [],
  vehicleTypes = [],
  fuelTypes = [],
  brandOptions = [],
  onSubmit,
}) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const [form, setForm] = useState(INITIAL_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setForm(INITIAL_FORM)
    }
  }, [isOpen])

  const hasChanges = Boolean(
    form.status ||
    form.category ||
    form.vehicle_type.trim() ||
    form.brand.trim() ||
    form.fuel_type ||
    form.puissance_fiscale.trim() ||
    form.ptac.trim() ||
    form.notes.trim()
  )

  const handleSave = async (e) => {
    e.preventDefault()
    if (!hasChanges || saving) {
      if (!hasChanges) showToast(t('vehicles.bulkEditSelectField'), 'error')
      return
    }

    setSaving(true)
    try {
      const updates = {}

      if (form.status) {
        updates.status = form.status
      }

      if (form.category === '__clear__') {
        updates.category_id = null
      } else if (form.category) {
        updates.category_id = Number(form.category)
      }

      if (form.vehicle_type.trim()) {
        const resolvedType = await vehicleTypesApi.resolveByName(form.vehicle_type.trim())
        if (resolvedType) {
          updates.vehicle_type = resolvedType.name
          updates.type_id = resolvedType.id
        } else {
          updates.vehicle_type = form.vehicle_type.trim()
        }
      }

      if (form.brand.trim()) {
        updates.brand = form.brand.trim()
      }

      if (form.fuel_type) {
        const matchedFuel = fuelTypes.find((f) => f.name === form.fuel_type)
        updates.fuel_type = form.fuel_type
        if (matchedFuel?.id != null) {
          updates.fuel_type_id = matchedFuel.id
        }
      }

      if (form.puissance_fiscale.trim()) {
        const pf = Number(form.puissance_fiscale)
        if (!Number.isFinite(pf) || pf < 0) {
          showToast(t('vehicles.bulkUpdateFailed'), 'error')
          return
        }
        updates.puissance_fiscale = pf
      }

      if (form.ptac.trim()) {
        const ptacVal = Number(form.ptac)
        if (!Number.isFinite(ptacVal) || ptacVal < 0) {
          showToast(t('vehicles.bulkUpdateFailed'), 'error')
          return
        }
        updates.ptac = ptacVal
      }

      if (form.notes.trim()) {
        updates.notes = form.notes.trim()
      }

      await onSubmit(updates)
      onClose()
    } catch (error) {
      console.error('Bulk edit failed:', error)
    } finally {
      setSaving(false)
    }
  }

  const close = () => {
    if (saving) return
    onClose()
  }

  const statusOptions = [
    { value: 'active', label: t('common.active') },
    { value: 'sold', label: t('common.sold') },
  ]

  const categoryOptions = [
    { value: '__clear__', label: t('vehicles.clearCategory') },
    ...categories.map((c) => ({ value: String(c.id), label: c.name })),
  ]

  const fuelTypeOptions = fuelTypes.map((f) => ({ value: f.name, label: f.name }))
  const typeNames = vehicleTypes.map((vt) => (typeof vt === 'string' ? vt : vt.name)).filter(Boolean)

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      size="lg"
      scrollable
      title={t('vehicles.bulkEditTitle', { count: selectedCount })}
      description={t('vehicles.bulkEditSubtitle')}
      footer={
        <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={handleSave} loading={saving} disabled={!hasChanges}>
            {t('vehicles.applyChanges')}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSave} className="space-y-5">
        {selectedVehicles.length > 0 && (
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-muted/30 p-3">
            {selectedVehicles.slice(0, 12).map((v) => (
              <span
                key={v.id}
                className="inline-flex items-center rounded-md bg-card px-2 py-0.5 text-xs font-medium text-foreground ring-1 ring-border"
              >
                {v.code}
              </span>
            ))}
            {selectedVehicles.length > 12 && (
              <span className="inline-flex items-center px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                +{selectedVehicles.length - 12}
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Select
            label={t('common.status')}
            value={form.status}
            onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
            options={statusOptions}
            placeholder={t('vehicles.keepUnchanged')}
            showAll
            allLabel={t('vehicles.keepUnchanged')}
          />

          <Select
            label={t('vehicles.category')}
            value={form.category}
            onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
            options={categoryOptions}
            placeholder={t('vehicles.keepUnchanged')}
            showAll
            allLabel={t('vehicles.keepUnchanged')}
          />

          <AutocompleteInput
            label={t('vehicles.vehicleType')}
            placeholder={t('vehicles.keepUnchanged')}
            options={typeNames}
            value={form.vehicle_type}
            onChange={(val) => setForm((prev) => ({ ...prev, vehicle_type: val }))}
          />

          <AutocompleteInput
            label={t('vehicles.brand')}
            placeholder={t('vehicles.keepUnchanged')}
            options={brandOptions}
            value={form.brand}
            onChange={(val) => setForm((prev) => ({ ...prev, brand: val }))}
          />

          <Select
            label={t('vehicles.fuelType')}
            value={form.fuel_type}
            onChange={(e) => setForm((prev) => ({ ...prev, fuel_type: e.target.value }))}
            options={fuelTypeOptions}
            placeholder={t('vehicles.keepUnchanged')}
            showAll
            allLabel={t('vehicles.keepUnchanged')}
          />

          <Input
            label={t('vehicles.puissanceFiscale')}
            type="number"
            min="0"
            placeholder={t('vehicles.keepUnchanged')}
            value={form.puissance_fiscale}
            onChange={(e) => setForm((prev) => ({ ...prev, puissance_fiscale: e.target.value }))}
          />

          <Input
            label={t('vehicles.ptac')}
            type="number"
            min="0"
            placeholder={t('vehicles.keepUnchanged')}
            value={form.ptac}
            onChange={(e) => setForm((prev) => ({ ...prev, ptac: e.target.value }))}
          />

          <div className="md:col-span-2">
            <label className="mb-2 block text-[13px] font-medium text-muted-foreground">
              {t('common.notes')}
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder={t('vehicles.keepUnchanged')}
              className="w-full rounded-md border border-border bg-background px-3.5 py-2.5 text-[15px] text-foreground shadow-sm transition-all placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
              style={{ fontFamily: 'inherit' }}
            />
          </div>
        </div>
      </form>
    </Modal>
  )
}
