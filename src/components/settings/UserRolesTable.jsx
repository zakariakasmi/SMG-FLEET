import { Fragment, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit01 as Edit,
  Plus,
  SearchSm,
  Shield01 as Shield,
  Trash01 as Trash2,
  User01 as User,
  XClose,
} from '@untitledui/icons'
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_MODULES,
  PERMISSION_UTILITIES,
  normalizePermissions,
  summarizePermissions,
} from '../../constants/permissions'
import { Avatar, AvatarFallback } from '../ui-shadcn/avatar'
import { Button } from '../ui-shadcn/button'
import { Input } from '../ui-shadcn/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui-shadcn/table'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../ui-shadcn/context-menu'

function getInitials(u) {
  const name = (u.display_name || '').trim()
  if (name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
  }
  return ((u.email || u.username || '?')[0] || '?').toUpperCase()
}

function GranularMatrixDetail({ user, t }) {
  const isAdmin = user.role === 'admin'
  const granted = new Set(
    isAdmin ? ALL_PERMISSION_KEYS : normalizePermissions(user.permissions),
  )

  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {PERMISSION_MODULES.map((mod) => {
        const baseOn = granted.has(mod.baseKey)
        return (
          <div key={mod.id} className="space-y-1 border-l border-border/70 pl-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {t(mod.labelKey)}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                  baseOn ? 'text-brand' : 'text-muted-foreground/60'
                }`}
              >
                {baseOn ? (
                  <>
                    <Check className="size-3" strokeWidth={2.5} />
                    <span>{t('settings.actionView')}</span>
                  </>
                ) : (
                  <span>{t('settings.notGranted')}</span>
                )}
              </span>
            </div>

            {mod.actions.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                {mod.actions.map((action) => {
                  const on = granted.has(action.key)
                  let textCls = 'text-muted-foreground/50'
                  if (on && action.destructive) {
                    textCls = 'font-medium text-destructive'
                  } else if (on) {
                    textCls = 'font-medium text-foreground'
                  }
                  return (
                    <span
                      key={action.key}
                      className={`inline-flex items-center gap-1 ${textCls}`}
                    >
                      {on ? (
                        <Check className="size-3 shrink-0" strokeWidth={2.25} />
                      ) : (
                        <span aria-hidden="true" className="text-muted-foreground/40">
                          —
                        </span>
                      )}
                      <span>{t(action.labelKey)}</span>
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}

      <div className="space-y-1 border-l border-border/70 pl-3">
        <span className="block text-xs font-semibold text-foreground">
          {t('settings.toolsUtilitiesLabel')}
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          {PERMISSION_UTILITIES.map((util) => {
            const on = granted.has(util.key)
            return (
              <span
                key={util.key}
                className={`inline-flex items-center gap-1 ${
                  on ? 'font-medium text-foreground' : 'text-muted-foreground/50'
                }`}
              >
                {on ? (
                  <Check className="size-3 shrink-0 text-brand" strokeWidth={2.25} />
                ) : (
                  <span aria-hidden="true" className="text-muted-foreground/40">
                    —
                  </span>
                )}
                <span>{t(util.labelKey)}</span>
              </span>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function UserRolesTable({
  users,
  currentUserId,
  onAdd,
  onEdit,
  onDelete,
  t,
}) {
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [expandedIds, setExpandedIds] = useState(() => new Set())

  const enrichedUsers = useMemo(() => {
    return users.map((u) => {
      const isAdmin = u.role === 'admin'
      const summary = summarizePermissions(u.permissions, t)
      const roleTitle = isAdmin
        ? t('settings.roleAdmin')
        : summary.presetLabel || t('settings.customProfile')
      return {
        user: u,
        isAdmin,
        summary,
        roleTitle,
        displayName: (u.display_name || '').trim() || u.email || u.username || '—',
      }
    })
  }, [users, t])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return enrichedUsers.filter(({ user, isAdmin, summary, roleTitle, displayName }) => {
      if (roleFilter === 'admin' && !isAdmin) return false
      if (roleFilter === 'user' && isAdmin) return false
      if (!q) return true

      const haystack = [
        displayName,
        user.email,
        user.username,
        user.chantier,
        roleTitle,
        ...summary.modules.flatMap((m) => [m.label, ...m.capabilities]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return haystack.includes(q)
    })
  }, [enrichedUsers, search, roleFilter])

  const allExpanded =
    filtered.length > 0 && filtered.every(({ user }) => expandedIds.has(user.id))

  const toggleRow = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAllExpanded = () => {
    if (allExpanded) {
      setExpandedIds(new Set())
    } else {
      setExpandedIds(new Set(filtered.map(({ user }) => user.id)))
    }
  }

  const hasFilters = Boolean(search.trim()) || roleFilter !== 'all'

  return (
    <div className="flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <SearchSm
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('settings.searchUsersPlaceholder')}
              aria-label={t('settings.searchUsersPlaceholder')}
              className="h-9 pl-8 pr-8 text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label={t('common.close')}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <XClose className="size-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label={t('settings.role')}
            className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-1"
          >
            {[
              { id: 'all', label: t('settings.filterAllRoles') },
              { id: 'admin', label: t('settings.filterAdmins') },
              { id: 'user', label: t('settings.filterStandard') },
            ].map((item) => {
              const active = roleFilter === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoleFilter(item.id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <span className="text-xs font-medium tabular-nums text-muted-foreground">
            {hasFilters
              ? t('settings.filteredUserCount', {
                  shown: filtered.length,
                  total: users.length,
                })
              : t('settings.userCount', { count: users.length })}
          </span>

          {filtered.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleAllExpanded}
              className="h-8 whitespace-nowrap text-xs"
            >
              {allExpanded ? (
                <>
                  <ChevronUp className="size-3.5" data-icon="inline-start" />
                  {t('settings.collapseAllPermissions')}
                </>
              ) : (
                <>
                  <ChevronDown className="size-3.5" data-icon="inline-start" />
                  {t('settings.expandAllPermissions')}
                </>
              )}
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            onClick={onAdd}
            className="h-8 whitespace-nowrap bg-brand text-brand-foreground hover:bg-brand/90"
          >
            <Plus className="size-4" data-icon="inline-start" />
            {t('settings.addUser')}
          </Button>
        </div>
      </div>

      {/* Empty or Filtered States */}
      {users.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/50 p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('settings.noUsers')}</p>
          <Button
            type="button"
            size="sm"
            onClick={onAdd}
            className="bg-brand text-brand-foreground hover:bg-brand/90"
          >
            <Plus className="size-4" data-icon="inline-start" />
            {t('settings.addUser')}
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/50 p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('settings.noMatchingUsers')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('')
              setRoleFilter('all')
            }}
          >
            {t('settings.resetFilters')}
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader className="bg-muted/35">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[220px] px-4">{t('settings.userCol')}</TableHead>
                <TableHead className="hidden sm:table-cell w-[170px]">{t('settings.chantierCol')}</TableHead>
                <TableHead className="w-[180px]">{t('settings.roleProfileCol')}</TableHead>
                <TableHead className="hidden md:table-cell min-w-[280px]">
                  {t('settings.granularPermissionsCol')}
                </TableHead>
                <TableHead className="w-[140px] px-4 text-right">
                  {t('common.actions')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map(({ user, isAdmin, summary, roleTitle, displayName }) => {
                const isSelf = Number(user.id) === Number(currentUserId)
                const isExpanded = expandedIds.has(user.id)
                const hasCustomEmailSub =
                  Boolean((user.display_name || '').trim()) && Boolean(user.email)
                const visibleModules = summary.modules.slice(0, 3)
                const remainingCount = Math.max(
                  0,
                  summary.modules.length - visibleModules.length,
                )

                return (
                  <Fragment key={user.id}>
                    <ContextMenu modal={false}>
                      <ContextMenuTrigger asChild>
                        <TableRow className={isExpanded ? 'border-b-0 bg-muted/15' : undefined}>
                          {/* User */}
                          <TableCell className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <Avatar className="size-9 shrink-0">
                                <AvatarFallback className="bg-brand text-xs font-semibold text-brand-foreground">
                                  {getInitials(user)}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {displayName}
                                  </span>
                                  {isSelf && (
                                    <span className="shrink-0 text-xs font-medium text-brand">
                                      · {t('settings.you')}
                                    </span>
                                  )}
                                </div>
                                {hasCustomEmailSub && (
                                  <p className="truncate text-xs text-muted-foreground">
                                    {user.email}
                                  </p>
                                )}
                                {user.chantier && (
                                  <p className="mt-0.5 truncate text-xs text-muted-foreground sm:hidden">
                                    {user.chantier}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* Worksite / Chantier */}
                          <TableCell className="hidden sm:table-cell py-3">
                            {user.chantier ? (
                              <span className="block truncate text-sm font-medium text-foreground" title={user.chantier}>
                                {user.chantier}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>

                          {/* Role & Profile */}
                          <TableCell className="py-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  {isAdmin ? (
                                    <Shield className="size-3.5 shrink-0 text-brand" />
                                  ) : (
                                    <User className="size-3.5 shrink-0 text-muted-foreground" />
                                  )}
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {roleTitle}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                                  {isAdmin
                                    ? `${t('settings.fullAccess')} · ${ALL_PERMISSION_KEYS.length}/${ALL_PERMISSION_KEYS.length}`
                                    : `${t('settings.roleUser')} · ${summary.count}/${summary.total}`}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleRow(user.id)}
                                aria-expanded={isExpanded}
                                aria-label={
                                  isExpanded
                                    ? t('settings.collapseRowPermissions')
                                    : t('settings.expandRowPermissions')
                                }
                                className="inline-flex shrink-0 items-center rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="size-3.5" />
                                ) : (
                                  <ChevronDown className="size-3.5" />
                                )}
                              </button>
                            </div>
                          </TableCell>

                          {/* Granular Permissions */}
                          <TableCell className="hidden py-3 whitespace-normal md:table-cell">
                            {isAdmin ? (
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-xs leading-relaxed text-muted-foreground">
                                  {t('settings.unrestrictedAccessDesc')}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleRow(user.id)}
                                  aria-expanded={isExpanded}
                                  aria-label={
                                    isExpanded
                                      ? t('settings.collapseRowPermissions')
                                      : t('settings.expandRowPermissions')
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="size-3.5" />
                                  ) : (
                                    <ChevronDown className="size-3.5" />
                                  )}
                                </button>
                              </div>
                            ) : summary.modules.length === 0 ? (
                              <span className="text-xs italic text-muted-foreground">
                                {t('settings.noPermissions')}
                              </span>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex flex-col gap-0.5 text-xs leading-snug">
                                  {visibleModules.map((mod) => (
                                    <div key={mod.id} className="flex flex-wrap items-baseline gap-x-1.5">
                                      <span className="font-medium text-foreground">
                                        {mod.label}:
                                      </span>
                                      <span className="text-muted-foreground">
                                        {mod.capabilities.join(' · ')}
                                      </span>
                                    </div>
                                  ))}
                                  {remainingCount > 0 && !isExpanded && (
                                    <button
                                      type="button"
                                      onClick={() => toggleRow(user.id)}
                                      className="mt-0.5 w-fit text-[11px] font-medium text-brand hover:underline"
                                    >
                                      {t('settings.moreModulesCount', { count: remainingCount })}
                                    </button>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => toggleRow(user.id)}
                                  aria-expanded={isExpanded}
                                  aria-label={
                                    isExpanded
                                      ? t('settings.collapseRowPermissions')
                                      : t('settings.expandRowPermissions')
                                  }
                                  title={
                                    isExpanded
                                      ? t('settings.collapseRowPermissions')
                                      : t('settings.expandRowPermissions')
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="size-3.5" />
                                  ) : (
                                    <ChevronDown className="size-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                          </TableCell>

                          {/* Actions: Edit & Delete */}
                          <TableCell className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => onEdit(user)}
                                aria-label={`${t('common.edit')} ${displayName}`}
                                title={t('common.edit')}
                                className="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                              >
                                <Edit className="size-3.5" />
                                <span className="hidden xl:inline">{t('common.edit')}</span>
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => onDelete(user)}
                                aria-label={`${t('common.delete')} ${displayName}`}
                                title={t('common.delete')}
                                className="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                                <span className="hidden xl:inline">{t('common.delete')}</span>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-48">
                        <ContextMenuLabel className="truncate">{displayName}</ContextMenuLabel>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => toggleRow(user.id)}>
                          {isExpanded ? <ChevronUp /> : <ChevronDown />}
                          {isExpanded
                            ? t('settings.collapseRowPermissions')
                            : t('settings.expandRowPermissions')}
                        </ContextMenuItem>
                        <ContextMenuItem onSelect={() => onEdit(user)}>
                          <Edit />
                          {t('common.edit')}
                        </ContextMenuItem>
                        <ContextMenuItem variant="destructive" onSelect={() => onDelete(user)}>
                          <Trash2 />
                          {t('common.delete')}
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>

                    {isExpanded && (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell colSpan={5} className="px-4 py-3.5 whitespace-normal">
                          <GranularMatrixDetail user={user} t={t} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
