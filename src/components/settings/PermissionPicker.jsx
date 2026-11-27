import {
  Check,
  Download01,
  FileCheck01,
  LayoutGrid01,
  Receipt,
  Tag01,
  Tool01,
  Truck01,
  Upload01,
} from '@untitledui/icons'
import { useTranslation } from 'react-i18next'
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_MODULES,
  PERMISSION_PRESETS,
  PERMISSION_UTILITIES,
  applyPermissionPreset,
  detectPermissionPreset,
  normalizePermissions,
  togglePermissionScope,
} from '../../constants/permissions'

const MODULE_ICONS = {
  dashboard: LayoutGrid01,
  vehicles: Truck01,
  charges: Receipt,
  tachograph: Tool01,
  tachographDemands: FileCheck01,
  import: Upload01,
  export: Download01,
  manageTypes: Tag01,
}

function SwitchTrack({ checked }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-brand' : 'bg-input'
      }`}
    >
      <span
        className={`block h-4 w-4 rounded-full bg-background shadow-sm transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </span>
  )
}

export default function PermissionPicker({ value, onChange, onToggle, className = '' }) {
  const { t } = useTranslation()
  const normalized = normalizePermissions(value)
  const granted = new Set(normalized)
  const activePresetId = detectPermissionPreset(normalized)
  const activePreset = activePresetId
    ? PERMISSION_PRESETS.find((p) => p.id === activePresetId)
    : null

  const commit = (nextPermissions) => {
    const clean = normalizePermissions(nextPermissions)
    if (typeof onChange === 'function') {
      onChange(clean)
      return
    }
    if (typeof onToggle === 'function') {
      const nextSet = new Set(clean)
      for (const key of ALL_PERMISSION_KEYS) {
        if (granted.has(key) !== nextSet.has(key)) {
          onToggle(key)
        }
      }
    }
  }

  const allGranted = normalized.length === ALL_PERMISSION_KEYS.length
  const noneGranted = normalized.length === 0

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Quick Role Profiles + Bulk Actions */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold uppercase tracking-wide text-muted-foreground">
              {t('settings.quickProfiles')}
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span className="font-medium text-foreground">
              {activePreset ? t(activePreset.labelKey) : t('settings.customProfile')}
            </span>
            <span className="tabular-nums text-muted-foreground">
              ({normalized.length}/{ALL_PERMISSION_KEYS.length})
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={allGranted}
              onClick={() => commit(ALL_PERMISSION_KEYS)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-brand transition-colors hover:bg-brand/10 disabled:pointer-events-none disabled:opacity-40"
            >
              {t('settings.grantAll')}
            </button>
            <button
              type="button"
              disabled={noneGranted}
              onClick={() => commit([])}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              {t('settings.clearAll')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PERMISSION_PRESETS.map((preset) => {
            const selected = activePresetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => commit(applyPermissionPreset(preset.id))}
                className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                  selected
                    ? 'border-brand bg-brand/10'
                    : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold leading-snug text-foreground">
                    {t(preset.labelKey)}
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {t(preset.descKey)}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    selected
                      ? 'border-brand bg-brand text-brand-foreground'
                      : 'border-border bg-background'
                  }`}
                >
                  {selected && <Check className="size-3" strokeWidth={2.5} />}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Unified Module Capability Matrix */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('settings.modulesSection')}
          </span>
          <span className="hidden text-[11px] font-semibold uppercase tracking-wide text-muted-foreground sm:inline">
            {t('settings.moduleAccessColumn')}
          </span>
        </div>

        <div className="divide-y divide-border">
          {PERMISSION_MODULES.map((mod) => {
            const Icon = MODULE_ICONS[mod.id] || LayoutGrid01
            const baseGranted = granted.has(mod.baseKey)

            return (
              <div
                key={mod.id}
                className={`flex flex-col gap-3 px-4 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                  baseGranted ? 'bg-card' : 'bg-card/60'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      baseGranted
                        ? 'border-brand/30 bg-brand/10 text-brand'
                        : 'border-border bg-muted/40 text-muted-foreground'
                    }`}
                  >
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold leading-snug text-foreground">
                      {t(mod.labelKey)}
                    </p>
                    <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                      {t(mod.descKey)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pl-11 sm:shrink-0 sm:justify-end sm:pl-0">
                  {mod.actions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {mod.actions.map((action) => {
                        const checked = granted.has(action.key)
                        let pillCls
                        if (checked && action.destructive) {
                          pillCls =
                            'border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15'
                        } else if (checked) {
                          pillCls =
                            'border-brand/40 bg-brand/10 text-brand dark:text-sky-300 hover:bg-brand/15'
                        } else if (baseGranted) {
                          pillCls =
                            'border-border bg-background text-foreground/80 hover:bg-muted/60'
                        } else {
                          pillCls =
                            'border-dashed border-border/80 bg-transparent text-muted-foreground/75 hover:border-border hover:text-foreground'
                        }

                        return (
                          <button
                            key={action.key}
                            type="button"
                            aria-pressed={checked}
                            onClick={() =>
                              commit(togglePermissionScope(normalized, action.key))
                            }
                            className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${pillCls}`}
                          >
                            {checked && <Check className="size-3 shrink-0" strokeWidth={2.5} />}
                            <span>{t(action.labelKey)}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    role="switch"
                    aria-checked={baseGranted}
                    aria-label={`${t(mod.labelKey)} — ${t('settings.actionView')}`}
                    onClick={() =>
                      commit(togglePermissionScope(normalized, mod.baseKey))
                    }
                    className="inline-flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <span
                      className={`text-xs font-medium ${
                        baseGranted ? 'text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {t('settings.actionView')}
                    </span>
                    <SwitchTrack checked={baseGranted} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        <div className="border-y border-border bg-muted/40 px-4 py-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('settings.toolsSection')}
          </span>
        </div>

        <div className="divide-y divide-border">
          {PERMISSION_UTILITIES.map((util) => {
            const Icon = MODULE_ICONS[util.key] || Tag01
            const checked = granted.has(util.key)
            return (
              <button
                key={util.key}
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => commit(togglePermissionScope(normalized, util.key))}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      checked
                        ? 'border-brand/30 bg-brand/10 text-brand'
                        : 'border-border bg-muted/40 text-muted-foreground'
                    }`}
                  >
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold leading-snug text-foreground">
                      {t(util.labelKey)}
                    </p>
                    <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                      {t(util.descKey)}
                    </p>
                  </div>
                </div>

                <SwitchTrack checked={checked} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
