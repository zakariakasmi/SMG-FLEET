import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  LayoutGrid01,
  Truck01,
  Clock,
  Tool01,
  FileCheck01,
  ChevronDown,
  ChevronUp,
  Download01,
  Upload01,
  XClose,
  LogOut01,
  Settings01,
} from '@untitledui/icons'
import { useAuth } from '../../context/AuthContext'
import { DEMAND_ACCESS_SCOPES, SETTINGS_ACCESS_SCOPES, getDefaultRoute } from '../../constants/permissions'
import { TACHO_ALERTS_CHANGED_EVENT, tachographApi } from '../../services/api'

const SF_PROPS = { strokeWidth: 1.75, fill: 'none' }

export default function Sidebar({ isOpen, onClose }) {
  const { logout, user, can, isAdmin } = useAuth()
  const { t } = useTranslation()
  const location = useLocation()

  const canSeeOperations = can('tachograph')
  const canSeeAllDemands = can('viewAllTachographDemands')
  const canSeeDemands = DEMAND_ACCESS_SCOPES.some((s) => can(s))
  const canSeeTachograph = canSeeOperations || canSeeDemands

  const [opsAlertCount, setOpsAlertCount] = useState(0)
  const [demandsAlertCount, setDemandsAlertCount] = useState(0)

  const loadTachoAlerts = useCallback(async () => {
    if (!canSeeTachograph) {
      setOpsAlertCount(0)
      setDemandsAlertCount(0)
      return
    }
    try {
      const shouldFetchDemands =
        canSeeDemands && (canSeeAllDemands || Boolean(user?.auth_id))
      const [missingDocs, missingOpsDemands] = await Promise.allSettled([
        canSeeOperations ? tachographApi.listMissingDocuments() : Promise.resolve([]),
        shouldFetchDemands
          ? tachographApi.listDemandsMissingOperation(
              canSeeAllDemands ? {} : { createdBy: user?.auth_id }
            )
          : Promise.resolve([]),
      ])
      setOpsAlertCount(
        missingDocs.status === 'fulfilled' ? (missingDocs.value || []).length : 0
      )
      setDemandsAlertCount(
        missingOpsDemands.status === 'fulfilled' ? (missingOpsDemands.value || []).length : 0
      )
    } catch (e) {
      console.error('Error loading tachograph sidebar notifications:', e)
    }
  }, [canSeeTachograph, canSeeOperations, canSeeDemands, canSeeAllDemands, user?.auth_id])

  useEffect(() => {
    loadTachoAlerts()
  }, [loadTachoAlerts, location.pathname])

  useEffect(() => {
    if (!canSeeTachograph) return
    const refresh = () => loadTachoAlerts()
    window.addEventListener('focus', refresh)
    window.addEventListener(TACHO_ALERTS_CHANGED_EVENT, refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener(TACHO_ALERTS_CHANGED_EVENT, refresh)
    }
  }, [canSeeTachograph, loadTachoAlerts])

  const isTachoRoute =
    location.pathname === '/tachograph' || location.pathname.startsWith('/tachograph/')
  const [tachoOpen, setTachoOpen] = useState(true)

  useEffect(() => {
    if (isTachoRoute) {
      setTachoOpen(true)
    }
  }, [isTachoRoute])

  const navItems = [
    { icon: LayoutGrid01, label: t('sidebar.dashboard'), path: '/', scope: 'dashboard' },
    { icon: Truck01, label: t('sidebar.vehicles'), path: '/vehicles', scope: 'vehicles' },
    { icon: Download01, label: t('sidebar.import'), path: '/import', scope: 'import' },
    { icon: Upload01, label: t('sidebar.export'), path: '/export', scope: 'export' },
    {
      icon: Clock,
      label: t('sidebar.tachograph'),
      path: '/tachograph',
      scopes: DEMAND_ACCESS_SCOPES,
      children: [
        {
          icon: Tool01,
          label: t('sidebar.tachographOperations'),
          path: '/tachograph',
          exact: true,
          scope: 'tachograph',
          badgeCount: opsAlertCount,
          badgeTitle: t('tachograph.notifMissingBc'),
        },
        {
          icon: FileCheck01,
          label: t('sidebar.tachographDemands'),
          path: '/tachograph/demandes',
          scopes: DEMAND_ACCESS_SCOPES,
          badgeCount: demandsAlertCount,
          badgeTitle: t('tachograph.notifDemands'),
        },
      ],
    },
  ]
    .map((item) => {
      if (!item.children) return item
      const visibleChildren = item.children.filter(
        (child) =>
          (!child.scope || can(child.scope)) &&
          (!child.scopes || child.scopes.some((s) => can(s)))
      )
      return { ...item, children: visibleChildren }
    })
    .filter((item) => {
      const hasScope =
        (!item.scope || can(item.scope)) &&
        (!item.scopes || item.scopes.some((s) => can(s)))
      if (!hasScope) return false
      if (item.children) return item.children.length > 0
      return true
    })

  const navLinkClass = (active) =>
    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold transition-all ${
      active
        ? 'bg-brand text-brand-foreground shadow-sm hover:bg-brand/95'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
    }`

  const subNavLinkClass = (active) =>
    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] transition-all ${
      active
        ? 'bg-brand text-brand-foreground font-semibold shadow-sm hover:bg-brand/95'
        : 'font-medium text-muted-foreground hover:bg-muted hover:text-foreground'
    }`

  const isSettingsActive =
    location.pathname === '/settings' || location.pathname.startsWith('/settings/')

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/25 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`
          fixed inset-y-0 left-0 z-50 flex w-64 transform flex-col border-r border-border bg-card transition-transform duration-300 ease-in-out
          lg:static lg:z-0 lg:translate-x-0
          ${isOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <Link to={getDefaultRoute(can)} onClick={onClose} className="flex items-center gap-2.5 text-[17px] font-semibold text-card-foreground">
            <img src="/logo.png" alt="SMG Fleet" className="h-7 w-7 rounded-md" />
            <span>SMG Fleet</span>
          </Link>
          <button
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
            onClick={onClose}
            aria-label="Close menu"
          >
            <XClose {...SF_PROPS} className="h-6 w-6" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3">
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground/50">
            {t('sidebar.menu')}
          </p>
          <div className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon

              if (item.children) {
                const groupActive = isTachoRoute
                const totalGroupAlerts = item.children.reduce(
                  (sum, child) => sum + (child.badgeCount || 0),
                  0
                )
                return (
                  <div key={item.path}>
                    <div className="flex items-center gap-1">
                      <Link
                        to={item.children[0].path}
                        onClick={() => {
                          setTachoOpen(true)
                          onClose()
                        }}
                        aria-current={groupActive && !tachoOpen ? 'page' : undefined}
                        className={`flex flex-1 items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold transition-all ${
                          groupActive && !tachoOpen
                            ? 'bg-brand text-brand-foreground shadow-sm hover:bg-brand/95'
                            : groupActive
                              ? 'bg-brand/10 text-brand hover:bg-brand/15'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <Icon {...SF_PROPS} className="h-5 w-5" />
                        <span className="flex-1">{item.label}</span>
                        {!tachoOpen && totalGroupAlerts > 0 && (
                          <span
                            className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${
                              groupActive
                                ? 'bg-white text-destructive'
                                : 'bg-destructive text-destructive-foreground'
                            }`}
                            title={t('tachograph.notifications')}
                          >
                            {totalGroupAlerts > 99 ? '99+' : totalGroupAlerts}
                          </span>
                        )}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setTachoOpen((v) => !v)}
                        aria-expanded={tachoOpen}
                        aria-label={item.label}
                        className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {tachoOpen ? (
                          <ChevronUp {...SF_PROPS} className="h-4 w-4 opacity-70" />
                        ) : (
                          <ChevronDown {...SF_PROPS} className="h-4 w-4 opacity-70" />
                        )}
                      </button>
                    </div>

                    {tachoOpen && (
                      <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2.5">
                        {item.children.map((child) => {
                          const ChildIcon = child.icon
                          const childActive = child.exact
                            ? location.pathname === child.path
                            : location.pathname === child.path ||
                              location.pathname.startsWith(`${child.path}/`)
                          const badgeCount = child.badgeCount || 0

                          return (
                            <Link
                              key={child.path}
                              to={child.path}
                              onClick={onClose}
                              aria-current={childActive ? 'page' : undefined}
                              className={subNavLinkClass(childActive)}
                            >
                              <ChildIcon {...SF_PROPS} className="h-4 w-4 shrink-0" />
                              <span className="flex-1 truncate">{child.label}</span>
                              {badgeCount > 0 && (
                                <span
                                  title={child.badgeTitle}
                                  className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${
                                    childActive
                                      ? 'bg-white text-destructive'
                                      : 'bg-destructive text-destructive-foreground'
                                  }`}
                                >
                                  {badgeCount > 99 ? '99+' : badgeCount}
                                </span>
                              )}
                            </Link>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              }

              const isActive =
                location.pathname === item.path ||
                (item.path !== '/' && location.pathname.startsWith(item.path))

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={onClose}
                  aria-current={isActive ? 'page' : undefined}
                  className={navLinkClass(isActive)}
                >
                  <Icon {...SF_PROPS} className="h-5 w-5" />
                  {item.label}
                </Link>
              )
            })}
          </div>

          {SETTINGS_ACCESS_SCOPES.some((s) => can(s)) && (
            <>
              <div className="my-3 h-px bg-border" />
              <Link
                to="/settings"
                onClick={onClose}
                aria-current={isSettingsActive ? 'page' : undefined}
                className={navLinkClass(isSettingsActive)}
              >
                <Settings01 {...SF_PROPS} className="h-5 w-5" />
                {t('sidebar.settings')}
              </Link>
            </>
          )}
        </nav>

        <div className="space-y-1 border-t border-border p-3">
          {user && (
            <Link
              to="/settings/account"
              onClick={onClose}
              aria-current={location.pathname === '/settings/account' ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 transition-colors ${
                location.pathname === '/settings/account'
                  ? 'bg-brand/15 ring-1 ring-brand/40'
                  : 'bg-muted/60 hover:bg-muted'
              }`}
            >
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-brand text-[15px] font-semibold text-brand-foreground">
                {(user.display_name || user.username || '?').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-foreground">
                  {user.display_name || user.username}
                </p>
                <p className="truncate text-[12px] text-muted-foreground">
                  @{user.username}
                </p>
              </div>
            </Link>
          )}
          <button
            onClick={logout}
            className="flex w-full items-center gap-3 rounded-md border border-destructive/30 px-3 py-2.5 text-[15px] font-semibold text-destructive transition-colors hover:bg-destructive/10"
          >
            <LogOut01 {...SF_PROPS} className="h-5 w-5" />
            {t('sidebar.logout')}
          </button>
        </div>
      </aside>
    </>
  )
}