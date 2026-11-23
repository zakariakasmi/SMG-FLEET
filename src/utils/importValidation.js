// Column mapping + validation helpers for the import wizard.
// Validation is real: it resolves foreign keys and detects duplicate codes /
// registration plates both inside the file and against the live database.

export const normalizeHeader = (s) =>
  String(s || '')
    .toLowerCase()
    .trim()
    .replace(/['']/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

export const normalizeWord = (s) =>
  normalizeHeader(s)
    .replace(/(^|_)(a|l|la|le|les|de|des|du|en|et|ou|aux|the|of)(_|$)/g, '_')
    .replace(/^_|_$/g, '')

export const isChargeTarget = (target) => typeof target === 'string' && target.startsWith('ct:')
export const chargeTypeIdFromTarget = (target) => Number(target.slice(3))
export const IGNORE_TARGET = '__ignore__'

export const VEHICLE_TARGETS = [
  {
    key: 'code',
    required: true,
    labelKey: 'import.fields.code',
    aliases: ['code', 'code_vehicule', 'vehicle_code', 'identifiant', 'reference', 'numero'],
  },
  {
    key: 'registration_plate',
    required: true,
    labelKey: 'import.fields.registration_plate',
    aliases: ['registration_plate', 'plaque', 'plaque_immatriculation', 'registration', 'matricule', 'plate', 'immatriculation'],
  },
  {
    key: 'ww_plate',
    required: false,
    labelKey: 'import.fields.ww_plate',
    aliases: [
      'ww_plate',
      'ww',
      'plaque_ww',
      'matricule_ww',
      'immatriculation_ww',
      'ww_immatriculation',
      'n_ww',
      'no_ww',
      'num_ww',
      'numero_ww',
    ],
  },
  {
    key: 'chassis_number',
    required: false,
    labelKey: 'import.fields.chassis_number',
    aliases: [
      'chassis_number',
      'chassis',
      'numero_chassis',
      'numero_de_chassis',
      'n_chassis',
      'no_chassis',
      'num_chassis',
      'vin',
      'numero_vin',
      'serie',
      'n_serie',
      'numero_serie',
    ],
  },
  {
    key: 'vehicle_type',
    required: true,
    labelKey: 'import.fields.vehicle_type',
    aliases: ['vehicle_type', 'vehicule_type', 'type', 'type_vehicule', 'type_de_vehicule', 'genre'],
  },
  {
    key: 'brand',
    required: true,
    labelKey: 'import.fields.brand',
    aliases: ['brand', 'marque', 'brand_name'],
  },
  {
    key: 'fuel_type',
    required: true,
    labelKey: 'import.fields.fuel_type',
    aliases: ['fuel_type', 'carburant', 'fuel', 'type_carburant', 'energie'],
  },
  {
    key: 'purchase_date',
    required: false,
    labelKey: 'import.fields.purchase_date',
    aliases: ['purchase_date', 'date_achat', 'date_dachat', 'achat', 'purchase'],
  },
  {
    key: 'category',
    required: true,
    labelKey: 'import.fields.category',
    aliases: ['category', 'categorie', 'cat', 'category_name', 'classe'],
  },
  {
    key: 'status',
    required: false,
    labelKey: 'import.fields.status',
    aliases: ['status', 'statut', 'etat', 'state'],
  },
  {
    key: 'puissance_fiscale',
    required: false,
    labelKey: 'import.fields.puissance_fiscale',
    aliases: ['puissance_fiscale', 'puissance', 'hp', 'chevaux', 'cv', 'fiscal_power', 'puissance_cv'],
  },
  {
    key: 'ptac',
    required: false,
    labelKey: 'import.fields.ptac',
    aliases: ['ptac', 'p_t_a_c', 'tonnage', 'ptac_kg', 'poids_total', 'poids'],
  },
  {
    key: 'notes',
    required: false,
    labelKey: 'import.fields.notes',
    aliases: ['notes', 'commentaire', 'commentaires', 'remarques', 'note'],
  },
]

export const CHARGE_BASE_TARGETS = [
  {
    key: 'code',
    required: true,
    labelKey: 'import.fields.code',
    aliases: ['code', 'code_vehicule', 'vehicle_code', 'identifiant', 'reference', 'numero'],
  },
  {
    key: 'notes',
    required: false,
    labelKey: 'import.fields.notes',
    aliases: ['notes', 'commentaire', 'commentaires', 'remarques', 'note'],
  },
]

const checkAliases = (header, defs) => {
  const normalized = normalizeHeader(header)
  for (const def of defs) {
    if (def.aliases.includes(normalized)) return def
  }
  return null
}

export function autoDetectMapping(headers, importType, chargeTypes) {
  const chargeTypeMap = {}
  ;(chargeTypes || []).forEach((ct) => {
    const key = normalizeWord(ct.name)
    if (key && !chargeTypeMap[key]) chargeTypeMap[key] = ct.id
    const displayKey = normalizeWord(ct.display_name)
    if (displayKey && !chargeTypeMap[displayKey]) chargeTypeMap[displayKey] = ct.id
  })

  return headers.map((header, index) => {
    let target = ''

    if (importType === 'vehicles' || importType === 'vehicle_updates') {
      target = checkAliases(header, VEHICLE_TARGETS)?.key || ''
    } else {
      const base = checkAliases(header, CHARGE_BASE_TARGETS)
      if (base) {
        target = base.key
      } else {
        const chargeTypeId = chargeTypeMap[normalizeWord(header)]
        if (chargeTypeId) target = `ct:${chargeTypeId}`
      }
    }

    return {
      header,
      index,
      target,
      auto: true,
    }
  })
}

// Returns mapping-level problems so the UI can block "Continue".
// Missing fields are the raw target keys; the page translates them.
export function validateMapping(mapping, importType) {
  const problems = []
  const assigned = new Map()

  mapping.forEach((m) => {
    if (!m.target || m.target === IGNORE_TARGET) return
    if (assigned.has(m.target)) {
      problems.push({ type: 'duplicate', target: m.target })
    }
    assigned.set(m.target, m.header)
  })

  if (importType === 'vehicles') {
    const missing = VEHICLE_TARGETS.filter((x) => x.required).filter((x) => !assigned.has(x.key))
    if (missing.length) {
      problems.push({ type: 'missingRequired', targets: missing.map((x) => x.key) })
    }
  } else if (importType === 'vehicle_updates') {
    if (!assigned.has('code') && !assigned.has('registration_plate')) {
      problems.push({ type: 'missingIdentifier' })
    } else if (assigned.size < 2) {
      problems.push({ type: 'needOneUpdateColumn' })
    }
  } else {
    const chargeCount = [...assigned.keys()].filter((k) => isChargeTarget(k)).length
    if (chargeCount === 0) {
      problems.push({ type: 'missingChargeColumn' })
    }
  }

  return problems
}

const valueOf = (row, mapping, target) => {
  const m = (mapping || []).find((x) => x.target === target)
  if (!m) return ''
  const v = row ? row[m.header] : ''
  return v === null || v === undefined ? '' : String(v).trim()
}

export function parseDate(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, mo, d] = value.split('-').map(Number)
    const date = new Date(Date.UTC(y, mo - 1, d))
    if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) {
      return value
    }
    return null
  }
  const m = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (m) {
    const d = Number(m[1])
    const mo = Number(m[2])
    const y = Number(m[3])
    const date = new Date(Date.UTC(y, mo - 1, d))
    if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
    return null
  }
  return null
}

export function parseNumber(value) {
  const s = String(value).replace(/\s/g, '').replace(',', '.')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

const issue = (field, key, extra = {}) => ({ field, key, ...extra })

// Builds one validated vehicle row from a raw file row.
export function buildVehicleRow({ index, row, mapping, refData }) {
  const rowNumber = index + 1
  const issues = []

  const code = valueOf(row, mapping, 'code').toUpperCase()
  const registration_plate = valueOf(row, mapping, 'registration_plate').toUpperCase()
  const ww_plate = valueOf(row, mapping, 'ww_plate').toUpperCase() || null
  const chassis_number = valueOf(row, mapping, 'chassis_number').toUpperCase() || null
  const vehicle_type = valueOf(row, mapping, 'vehicle_type').toLowerCase()
  const brand = valueOf(row, mapping, 'brand')
  // Keep original casing: resolveByName matches case-insensitively, and newly
  // created fuel types should keep the spelling the caller provided.
  const fuel_type = valueOf(row, mapping, 'fuel_type')
  const category = valueOf(row, mapping, 'category')
  const status = valueOf(row, mapping, 'status').toLowerCase() || 'active'
  const notes = valueOf(row, mapping, 'notes') || null

  if (!code) {
    issues.push(issue('code', 'import.errors.required'))
  } else if (!/^[A-Z0-9]+$/.test(code)) {
    issues.push(issue('code', 'import.errors.codeFormat'))
  }
  if (!registration_plate) issues.push(issue('registration_plate', 'import.errors.required'))
  if (!vehicle_type) issues.push(issue('vehicle_type', 'import.errors.required'))
  if (!brand) issues.push(issue('brand', 'import.errors.required'))
  if (!fuel_type) issues.push(issue('fuel_type', 'import.errors.required'))

  let purchase_date = ''
  const rawDate = valueOf(row, mapping, 'purchase_date')
  if (rawDate) {
    const parsed = parseDate(rawDate)
    if (!parsed) {
      issues.push(issue('purchase_date', 'import.errors.invalidDate'))
    } else {
      purchase_date = parsed
    }
  }

  if (!['active', 'sold'].includes(status)) {
    issues.push(issue('status', 'import.errors.invalidStatus'))
  }

  let categoryId = null
  if (!category) {
    issues.push(issue('category', 'import.errors.required'))
  } else if (refData.categoryById.has(category.toLowerCase())) {
    categoryId = refData.categoryById.get(category.toLowerCase())
  } else if (/^\d+$/.test(category) && refData.categoryIds.has(Number(category))) {
    categoryId = Number(category)
  } else {
    issues.push(issue('category', 'import.errors.unknownCategory', { value: category }))
  }

  let puissance_fiscale = null
  const hpRaw = valueOf(row, mapping, 'puissance_fiscale')
  if (hpRaw) {
    const n = parseNumber(hpRaw)
    if (n === null || Number.isNaN(n) || n < 0) {
      issues.push(issue('puissance_fiscale', 'import.errors.invalidNumber'))
    } else {
      puissance_fiscale = Math.round(n)
    }
  }

  let ptac = null
  const ptacRaw = valueOf(row, mapping, 'ptac')
  if (ptacRaw) {
    const n = parseNumber(ptacRaw)
    if (n === null || Number.isNaN(n)) {
      issues.push(issue('ptac', 'import.errors.invalidNumber'))
    } else {
      ptac = n
    }
  }

  return {
    rowNumber,
    code,
    registration_plate,
    category,
    categoryId,
    purchase_date,
    status,
    issues,
    values: {
      code,
      registration_plate,
      ww_plate,
      chassis_number,
      vehicle_type,
      brand,
      fuel_type,
      purchase_date,
      category,
      categoryId,
      status,
      puissance_fiscale,
      ptac,
      notes,
    },
  }
}

// Builds one validated charge row (pivot format: code + amount per charge type).
export function buildChargeRow({ index, row, mapping, refData }) {
  const rowNumber = index + 1
  const issues = []
  const entries = []

  const code = valueOf(row, mapping, 'code').toUpperCase()
  const notes = valueOf(row, mapping, 'notes') || null

  let vehicleId = null
  if (!code) {
    issues.push(issue('code', 'import.errors.required'))
  } else {
    vehicleId = refData.vehicleIdByCode.get(code) || null
    if (!vehicleId) {
      issues.push(issue('code', 'import.errors.vehicleNotFound', { code }))
    }
  }

  mapping.forEach((m) => {
    if (!isChargeTarget(m.target)) return
    const raw = row ? row[m.header] : ''
    const trimmed = raw === null || raw === undefined ? '' : String(raw).trim()
    if (!trimmed) return

    const amount = parseNumber(trimmed)
    if (amount === null || Number.isNaN(amount) || amount <= 0) {
      issues.push(issue('charge', 'import.errors.invalidAmount', { value: trimmed, column: m.header }))
      return
    }
    if (vehicleId) {
      entries.push({
        rowNumber,
        vehicle_id: vehicleId,
        charge_type_id: chargeTypeIdFromTarget(m.target),
        amount,
        notes,
      })
    }
  })

  const noAmountIssues = !issues.some((i) => i.key === 'import.errors.invalidAmount')
  if (code && vehicleId && noAmountIssues && entries.length === 0) {
    issues.push(issue('row', 'import.errors.noCharges'))
  }

  return {
    rowNumber,
    code,
    vehicleId,
    issues,
    values: { code, notes },
    entries,
  }
}

// Builds one partial-update vehicle row (only mapped & non-empty fields are updated).
export function buildVehicleUpdateRow({ index, row, mapping, refData }) {
  const rowNumber = index + 1
  const issues = []
  const mappedTargets = new Set(
    (mapping || []).map((m) => m.target).filter((t) => t && t !== IGNORE_TARGET)
  )

  const matchByCode = mappedTargets.has('code')
  const code = matchByCode ? valueOf(row, mapping, 'code').toUpperCase() : ''
  const rawPlate = mappedTargets.has('registration_plate')
    ? valueOf(row, mapping, 'registration_plate').toUpperCase()
    : ''

  let existing = null
  if (matchByCode) {
    if (!code) {
      issues.push(issue('code', 'import.errors.required'))
    } else if (!/^[A-Z0-9]+$/.test(code)) {
      issues.push(issue('code', 'import.errors.codeFormat'))
    } else {
      existing = refData.vehicleByCode.get(code) || null
      if (!existing) {
        issues.push(issue('code', 'import.errors.vehicleNotFound', { code }))
      }
    }
  } else {
    if (!rawPlate) {
      issues.push(issue('registration_plate', 'import.errors.required'))
    } else {
      existing = refData.vehicleByPlate.get(rawPlate) || null
      if (!existing) {
        issues.push(issue('registration_plate', 'import.errors.vehicleNotFoundByPlate', { value: rawPlate }))
      }
    }
  }

  const updates = {}
  const values = {
    code: existing?.code || code,
    registration_plate: rawPlate || existing?.registration_plate || '',
  }

  if (matchByCode && mappedTargets.has('registration_plate') && rawPlate) {
    updates.registration_plate = rawPlate
    values.registration_plate = rawPlate
  }

  if (mappedTargets.has('ww_plate')) {
    const ww = valueOf(row, mapping, 'ww_plate').toUpperCase()
    if (ww) {
      updates.ww_plate = ww
      values.ww_plate = ww
    }
  }

  if (mappedTargets.has('chassis_number')) {
    const ch = valueOf(row, mapping, 'chassis_number').toUpperCase()
    if (ch) {
      updates.chassis_number = ch
      values.chassis_number = ch
    }
  }

  if (mappedTargets.has('vehicle_type')) {
    const vt = valueOf(row, mapping, 'vehicle_type').toLowerCase()
    if (vt) {
      updates.vehicle_type = vt
      values.vehicle_type = vt
    }
  }

  if (mappedTargets.has('brand')) {
    const br = valueOf(row, mapping, 'brand')
    if (br) {
      updates.brand = br
      values.brand = br
    }
  }

  if (mappedTargets.has('fuel_type')) {
    const ft = valueOf(row, mapping, 'fuel_type')
    if (ft) {
      updates.fuel_type = ft
      values.fuel_type = ft
    }
  }

  if (mappedTargets.has('purchase_date')) {
    const rawDate = valueOf(row, mapping, 'purchase_date')
    if (rawDate) {
      const parsed = parseDate(rawDate)
      if (!parsed) {
        issues.push(issue('purchase_date', 'import.errors.invalidDate'))
      } else {
        updates.purchase_date = parsed
        values.purchase_date = parsed
      }
    }
  }

  if (mappedTargets.has('category')) {
    const cat = valueOf(row, mapping, 'category')
    if (cat) {
      if (refData.categoryById.has(cat.toLowerCase())) {
        updates.category_id = refData.categoryById.get(cat.toLowerCase())
        values.category = cat
      } else if (/^\d+$/.test(cat) && refData.categoryIds.has(Number(cat))) {
        updates.category_id = Number(cat)
        values.category = cat
      } else {
        issues.push(issue('category', 'import.errors.unknownCategory', { value: cat }))
      }
    }
  }

  if (mappedTargets.has('status')) {
    const st = valueOf(row, mapping, 'status').toLowerCase()
    if (st) {
      if (!['active', 'sold'].includes(st)) {
        issues.push(issue('status', 'import.errors.invalidStatus'))
      } else {
        updates.status = st
        values.status = st
      }
    }
  }

  if (mappedTargets.has('puissance_fiscale')) {
    const hpRaw = valueOf(row, mapping, 'puissance_fiscale')
    if (hpRaw) {
      const n = parseNumber(hpRaw)
      if (n === null || Number.isNaN(n) || n < 0) {
        issues.push(issue('puissance_fiscale', 'import.errors.invalidNumber'))
      } else {
        const rounded = Math.round(n)
        updates.puissance_fiscale = rounded
        values.puissance_fiscale = rounded
      }
    }
  }

  if (mappedTargets.has('ptac')) {
    const ptacRaw = valueOf(row, mapping, 'ptac')
    if (ptacRaw) {
      const n = parseNumber(ptacRaw)
      if (n === null || Number.isNaN(n)) {
        issues.push(issue('ptac', 'import.errors.invalidNumber'))
      } else {
        updates.ptac = n
        values.ptac = n
      }
    }
  }

  if (mappedTargets.has('notes')) {
    const notes = valueOf(row, mapping, 'notes')
    if (notes) {
      updates.notes = notes
      values.notes = notes
    }
  }

  if (issues.length === 0 && Object.keys(updates).length === 0) {
    issues.push(issue('row', 'import.errors.noFieldsToUpdate'))
  }

  return {
    rowNumber,
    code: values.code || '',
    registration_plate: values.registration_plate || '',
    rawPlate,
    matchByCode,
    existingId: existing?.id || null,
    issues,
    updates,
    values,
  }
}

// Runs DB-aware duplicate checks and computes the validation summary.
export function buildValidationState({ rawRows, mapping, importType, refData }) {
  const rows = rawRows.map((row, index) => {
    if (importType === 'vehicles') return buildVehicleRow({ index, row, mapping, refData })
    if (importType === 'vehicle_updates') return buildVehicleUpdateRow({ index, row, mapping, refData })
    return buildChargeRow({ index, row, mapping, refData })
  })

  if (importType === 'vehicles') {
    const seenCodes = new Set()
    const seenPlates = new Set()
    rows.forEach((row) => {
      if (row.issues.some((i) => i.key === 'import.errors.required' && i.field === 'code')) return

      if (seenCodes.has(row.code)) {
        row.issues.push(issue('code', 'import.errors.dupCodeInFile'))
      } else {
        seenCodes.add(row.code)
        const existing = refData.vehicleByCode.get(row.code)
        if (existing) {
          row.existingId = existing.id
        }
      }

      if (!row.registration_plate) return
      if (seenPlates.has(row.registration_plate)) {
        row.issues.push(issue('registration_plate', 'import.errors.dupPlateInFile'))
      } else {
        seenPlates.add(row.registration_plate)
        const plateOwner = refData.vehicleByPlate.get(row.registration_plate)
        if (plateOwner && plateOwner.id !== row.existingId) {
          row.issues.push(issue('registration_plate', 'import.errors.dupPlateInDb', { code: plateOwner.code }))
        }
      }
    })
  } else if (importType === 'vehicle_updates') {
    const seenCodes = new Set()
    const seenPlates = new Set()
    rows.forEach((row) => {
      if (row.matchByCode) {
        if (row.code && !row.issues.some((i) => i.field === 'code' && i.key === 'import.errors.required')) {
          if (seenCodes.has(row.code)) {
            row.issues.push(issue('code', 'import.errors.dupCodeInFile'))
          } else {
            seenCodes.add(row.code)
          }
        }
        if (row.rawPlate) {
          if (seenPlates.has(row.rawPlate)) {
            row.issues.push(issue('registration_plate', 'import.errors.dupPlateInFile'))
          } else {
            seenPlates.add(row.rawPlate)
            const plateOwner = refData.vehicleByPlate.get(row.rawPlate)
            if (plateOwner && row.existingId && plateOwner.id !== row.existingId) {
              row.issues.push(issue('registration_plate', 'import.errors.dupPlateInDb', { code: plateOwner.code }))
            }
          }
        }
      } else if (row.rawPlate) {
        if (seenPlates.has(row.rawPlate)) {
          row.issues.push(issue('registration_plate', 'import.errors.dupPlateInFile'))
        } else {
          seenPlates.add(row.rawPlate)
        }
      }
    })
  } else {
    const seenChargeKeys = new Set()
    rows.forEach((row) => {
      if (!row.vehicleId) return
      row.entries = row.entries.filter((entry) => {
        const key = `${entry.vehicle_id}|${entry.charge_type_id}`
        if (seenChargeKeys.has(key)) {
          row.issues.push(issue('charge', 'import.errors.dupCharge'))
          return false
        }
        seenChargeKeys.add(key)
        return true
      })
    })
  }

  rows.forEach((row) => {
    const hasError = row.issues.length > 0
    if (hasError) {
      row.status = 'invalid'
    } else if (importType === 'vehicle_updates' || (importType === 'vehicles' && row.existingId)) {
      row.status = 'update'
    } else {
      row.status = 'valid'
    }
  })

  const summary = {
    total: rows.length,
    valid: rows.filter((r) => r.status === 'valid' || r.status === 'update').length,
    invalid: rows.filter((r) => r.status === 'invalid').length,
    duplicates: rows.filter((r) => r.issues.some((i) => i.key.includes('dup'))).length,
    toAdd: importType === 'vehicles'
      ? rows.filter((r) => r.status === 'valid').length
      : importType === 'vehicle_updates'
        ? 0
        : rows.filter((r) => r.status === 'valid').reduce((n, r) => n + r.entries.length, 0),
    toUpdate: rows.filter((r) => r.status === 'update').length,
    toSkip: rows.filter((r) => r.status === 'invalid').length,
  }

  return { rows, summary }
}