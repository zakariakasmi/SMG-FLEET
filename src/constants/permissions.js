export const PERMISSION_SCOPES = [
  { key: 'dashboard', labelKey: 'settings.permDashboard' },
  { key: 'vehicles', labelKey: 'settings.permVehicles' },
  { key: 'addVehicles', labelKey: 'settings.permAddVehicles' },
  { key: 'editVehicles', labelKey: 'settings.permEditVehicles' },
  { key: 'deleteVehicles', labelKey: 'settings.permDeleteVehicles' },
  { key: 'charges', labelKey: 'settings.permCharges' },
  { key: 'addCharges', labelKey: 'settings.permAddCharges' },
  { key: 'editCharges', labelKey: 'settings.permEditCharges' },
  { key: 'deleteCharges', labelKey: 'settings.permDeleteCharges' },
  { key: 'import', labelKey: 'settings.permImport' },
  { key: 'export', labelKey: 'settings.permExport' },
  { key: 'manageTypes', labelKey: 'settings.permManageTypes' },
  // Operations book: the tachograph operations themselves.
  { key: 'tachograph', labelKey: 'settings.permTachograph' },
  { key: 'addTachograph', labelKey: 'settings.permAddTachograph' },
  { key: 'editTachograph', labelKey: 'settings.permEditTachograph' },
  { key: 'deleteTachograph', labelKey: 'settings.permDeleteTachograph' },
  // Demand book: a requester only sends demands and never sees an operation.
  // `addTachographDemands` covers sending, correcting and withdrawing their own
  // demands; `viewAllTachographDemands` is the fleet-manager role that sees
  // every demand instead of only the ones they raised.
  { key: 'tachographDemands', labelKey: 'settings.permTachographDemands' },
  { key: 'addTachographDemands', labelKey: 'settings.permAddTachographDemands' },
  { key: 'viewAllTachographDemands', labelKey: 'settings.permViewAllTachographDemands' },
]

export const ALL_PERMISSION_KEYS = PERMISSION_SCOPES.map((s) => s.key)

export const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_SCOPES.map((s) => [s.key, s.labelKey]),
)

// How the scopes are laid out in legacy group consumers. Every scope in
// PERMISSION_SCOPES appears in exactly one group.
export const PERMISSION_GROUPS = [
  {
    labelKey: 'settings.permGroupGeneral',
    keys: ['dashboard'],
  },
  {
    labelKey: 'settings.permVehicles',
    keys: ['vehicles', 'addVehicles', 'editVehicles', 'deleteVehicles'],
  },
  {
    labelKey: 'settings.permCharges',
    keys: ['charges', 'addCharges', 'editCharges', 'deleteCharges'],
  },
  {
    labelKey: 'settings.permGroupTachographOperations',
    keys: ['tachograph', 'addTachograph', 'editTachograph', 'deleteTachograph'],
  },
  {
    labelKey: 'settings.permGroupDemands',
    keys: ['tachographDemands', 'addTachographDemands', 'viewAllTachographDemands'],
  },
  {
    labelKey: 'settings.permGroupData',
    keys: ['import', 'export', 'manageTypes'],
  },
]

// Structured capability matrix used by PermissionPicker & access summaries.
// Together with PERMISSION_UTILITIES, every key in ALL_PERMISSION_KEYS is
// represented once.
export const PERMISSION_MODULES = [
  {
    id: 'dashboard',
    labelKey: 'settings.permDashboard',
    descKey: 'settings.permModuleDashboardDesc',
    baseKey: 'dashboard',
    actions: [],
  },
  {
    id: 'vehicles',
    labelKey: 'settings.permVehicles',
    descKey: 'settings.permModuleVehiclesDesc',
    baseKey: 'vehicles',
    actions: [
      { key: 'addVehicles', labelKey: 'settings.actionAdd' },
      { key: 'editVehicles', labelKey: 'settings.actionEdit' },
      { key: 'deleteVehicles', labelKey: 'settings.actionDelete', destructive: true },
    ],
  },
  {
    id: 'charges',
    labelKey: 'settings.permCharges',
    descKey: 'settings.permModuleChargesDesc',
    baseKey: 'charges',
    actions: [
      { key: 'addCharges', labelKey: 'settings.actionAdd' },
      { key: 'editCharges', labelKey: 'settings.actionEdit' },
      { key: 'deleteCharges', labelKey: 'settings.actionDelete', destructive: true },
    ],
  },
  {
    id: 'tachograph',
    labelKey: 'settings.permGroupTachographOperations',
    descKey: 'settings.permModuleTachographDesc',
    baseKey: 'tachograph',
    actions: [
      { key: 'addTachograph', labelKey: 'settings.actionAdd' },
      { key: 'editTachograph', labelKey: 'settings.actionEdit' },
      { key: 'deleteTachograph', labelKey: 'settings.actionDelete', destructive: true },
    ],
  },
  {
    id: 'tachographDemands',
    labelKey: 'settings.permGroupDemands',
    descKey: 'settings.permModuleDemandsDesc',
    baseKey: 'tachographDemands',
    actions: [
      { key: 'addTachographDemands', labelKey: 'settings.actionSendOwnDemands' },
      { key: 'viewAllTachographDemands', labelKey: 'settings.actionViewAllDemands' },
    ],
  },
]

export const PERMISSION_UTILITIES = [
  {
    key: 'import',
    labelKey: 'settings.permImport',
    descKey: 'settings.permUtilityImportDesc',
  },
  {
    key: 'export',
    labelKey: 'settings.permExport',
    descKey: 'settings.permUtilityExportDesc',
  },
  {
    key: 'manageTypes',
    labelKey: 'settings.permManageTypes',
    descKey: 'settings.permUtilityManageTypesDesc',
  },
]

export const PERMISSION_PRESETS = [
  {
    id: 'fleetManager',
    labelKey: 'settings.presetFleetManager',
    descKey: 'settings.presetFleetManagerDesc',
    keys: ALL_PERMISSION_KEYS,
  },
  {
    id: 'operations',
    labelKey: 'settings.presetOperations',
    descKey: 'settings.presetOperationsDesc',
    keys: [
      'dashboard',
      'vehicles',
      'addVehicles',
      'editVehicles',
      'charges',
      'addCharges',
      'editCharges',
      'tachograph',
      'addTachograph',
      'editTachograph',
      'tachographDemands',
      'addTachographDemands',
      'export',
    ],
  },
  {
    id: 'requester',
    labelKey: 'settings.presetRequester',
    descKey: 'settings.presetRequesterDesc',
    keys: ['tachographDemands', 'addTachographDemands'],
  },
  {
    id: 'viewer',
    labelKey: 'settings.presetViewer',
    descKey: 'settings.presetViewerDesc',
    keys: [
      'dashboard',
      'vehicles',
      'charges',
      'tachograph',
      'tachographDemands',
      'export',
    ],
  },
]

// Scopes that grant access to the Settings administration tabs (aside from admins).
export const SETTINGS_ACCESS_SCOPES = [
  'manageTypes',
  'addTachograph',
  'editTachograph',
]

// Scopes that open the demand book. Operations users see it too: it is where a
// demand is turned into an operation. Holding the send scope alone is enough —
// being able to raise a demand implies being able to reach the demand book.
export const DEMAND_ACCESS_SCOPES = [
  'tachographDemands',
  'addTachographDemands',
  'tachograph',
  'viewAllTachographDemands',
]

// Parent -> child scope hierarchy. Disabling a parent revokes its children;
// enabling a child automatically enables its parent.
export const PERMISSION_CHILDREN = {
  vehicles: ['addVehicles', 'editVehicles', 'deleteVehicles'],
  charges: ['addCharges', 'editCharges', 'deleteCharges'],
  tachograph: ['addTachograph', 'editTachograph', 'deleteTachograph'],
  tachographDemands: ['addTachographDemands', 'viewAllTachographDemands'],
}

export const PERMISSION_PARENT = Object.fromEntries(
  Object.entries(PERMISSION_CHILDREN).flatMap(([parent, children]) =>
    children.map((child) => [child, parent]),
  ),
)

export function normalizePermissions(permissions) {
  if (!Array.isArray(permissions)) return []
  const validSet = new Set(
    permissions.filter((key) => ALL_PERMISSION_KEYS.includes(key)),
  )
  // Drop orphaned child scopes whose parent scope is not granted.
  for (const [child, parent] of Object.entries(PERMISSION_PARENT)) {
    if (validSet.has(child) && !validSet.has(parent)) {
      validSet.delete(child)
    }
  }
  return ALL_PERMISSION_KEYS.filter((key) => validSet.has(key))
}

export function togglePermissionScope(permissions, key) {
  const current = Array.isArray(permissions) ? permissions : []
  const has = current.includes(key)
  let next
  if (has) {
    const children = PERMISSION_CHILDREN[key] || []
    next = current.filter((k) => k !== key && !children.includes(k))
  } else {
    next = [...current, key]
    const parent = PERMISSION_PARENT[key]
    if (parent && !next.includes(parent)) {
      next.push(parent)
    }
  }
  return normalizePermissions(next)
}

export function detectPermissionPreset(permissions) {
  const normalized = normalizePermissions(permissions)
  const keySignature = normalized.join('|')
  const match = PERMISSION_PRESETS.find(
    (preset) => normalizePermissions(preset.keys).join('|') === keySignature,
  )
  return match ? match.id : null
}

export function applyPermissionPreset(presetId) {
  const preset = PERMISSION_PRESETS.find((item) => item.id === presetId)
  return preset ? normalizePermissions(preset.keys) : []
}

export function summarizePermissions(permissions, t) {
  const normalized = normalizePermissions(permissions)
  const granted = new Set(normalized)
  const presetId = detectPermissionPreset(normalized)
  const preset = presetId
    ? PERMISSION_PRESETS.find((item) => item.id === presetId)
    : null

  const modules = []
  for (const mod of PERMISSION_MODULES) {
    if (!granted.has(mod.baseKey)) continue
    const caps = [t('settings.actionView')]
    for (const action of mod.actions) {
      if (granted.has(action.key)) {
        caps.push(t(action.labelKey))
      }
    }
    modules.push({
      id: mod.id,
      label: t(mod.labelKey),
      capabilities: caps,
    })
  }
  for (const util of PERMISSION_UTILITIES) {
    if (granted.has(util.key)) {
      modules.push({
        id: util.key,
        label: t(util.labelKey),
        capabilities: [t('settings.actionEnabled')],
      })
    }
  }

  let text
  if (normalized.length === 0) {
    text = t('settings.noPermissions')
  } else if (preset) {
    text = `${t(preset.labelKey)} · ${normalized.length}/${ALL_PERMISSION_KEYS.length}`
  } else {
    const names = modules.map((m) => m.label)
    const head = names.slice(0, 2).join(', ')
    const extra = names.length > 2 ? ` +${names.length - 2}` : ''
    text = `${head}${extra} · ${normalized.length}/${ALL_PERMISSION_KEYS.length}`
  }

  return {
    presetId,
    presetLabel: preset ? t(preset.labelKey) : null,
    count: normalized.length,
    total: ALL_PERMISSION_KEYS.length,
    text,
    modules,
  }
}

// Returns the first route the signed-in user is permitted to open.
export function getDefaultRoute(can) {
  if (typeof can !== 'function') return '/settings/account'
  if (can('dashboard')) return '/'
  if (can('vehicles')) return '/vehicles'
  if (can('tachograph')) return '/tachograph'
  if (DEMAND_ACCESS_SCOPES.some((s) => can(s))) return '/tachograph/demandes'
  if (can('import')) return '/import'
  if (can('export')) return '/export'
  if (SETTINGS_ACCESS_SCOPES.some((s) => can(s))) return '/settings'
  return '/settings/account'
}

// Legacy export kept empty: every permission scope in PERMISSION_SCOPES is
// controlled explicitly by the user's permissions list.
export const READ_ONLY_SCOPES = []
