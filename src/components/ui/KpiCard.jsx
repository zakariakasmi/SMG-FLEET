const SFProps = { strokeWidth: 1.75, fill: 'none' }

export default function KpiCard({ title, value, icon: Icon, iconClassName = '', className = '' }) {
  return (
    <div
      className={`flex min-w-0 items-center justify-between gap-2.5 sm:gap-4 rounded-xl border border-border bg-card p-3.5 sm:p-5 shadow-sm transition-all duration-300 ${className}`}
    >
      <div className="min-w-0 flex-1">
        <p className="mb-1 sm:mb-1.5 truncate text-xs sm:text-sm text-muted-foreground">
          {title}
        </p>
        <p className="text-[24px] sm:text-[32px] font-semibold leading-none tracking-tight tabular-nums text-card-foreground">
          {value}
        </p>
      </div>
      {Icon && (
        <div
          className={`flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl ${iconClassName}`}
        >
          <Icon {...SFProps} className="h-5 w-5 sm:h-6 sm:w-6" />
        </div>
      )}
    </div>
  )
}