import { useMemo } from 'react'
import {
  buildGroupedSections,
  computeColumnTotals,
  formatReportCell,
  formatReportCurrency,
  formatReportNumber,
  isCurrencyReportColumn,
  isNumericReportColumn,
} from '../../utils/customReportPdf'

export default function PrintableReportPreview({
  rows,
  columns,
  summary,
  includeCharges,
  options,
  filterBadges = [],
  labels,
}) {
  const sections = useMemo(
    () => buildGroupedSections(rows, options.groupBy, labels.ungrouped),
    [rows, options.groupBy, labels.ungrouped]
  )

  const { totals, hasAnyTotal } = useMemo(
    () => computeColumnTotals(rows, columns),
    [rows, columns]
  )

  const title = options.title?.trim() || labels.defaultTitle
  const subtitle = options.subtitle?.trim() || ''
  const isCompact = columns.length > 8

  return (
    <div
      id="printable-report-sheet"
      className="rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none sm:p-8"
    >
      {/* Brand Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0073D2] pb-4">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold tracking-wider text-[#0073D2]">SMG FLEET</div>
          <h2 className="mt-1 text-xl font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        </div>
        <div className="text-right text-xs text-slate-500">
          <div>
            {labels.generated}: <span className="font-medium text-slate-700">{new Date().toLocaleDateString('fr-MA')}</span>
          </div>
          {labels.yearText && <div className="mt-0.5">{labels.yearText}</div>}
          <div className="mt-1 text-sm font-semibold text-slate-900">
            {summary.totalVehicles.toLocaleString('fr-MA')} {labels.vehiclesUnit}
          </div>
        </div>
      </div>

      {/* Filter Context */}
      {options.showFilters && filterBadges.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          <span className="font-semibold text-slate-500">{labels.filtersApplied}:</span>
          {filterBadges.map((badge, idx) => (
            <span
              key={idx}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700"
            >
              {badge}
            </span>
          ))}
        </div>
      )}

      {/* Summary KPIs */}
      {options.showSummary && (
        <div
          className={`mt-4 grid gap-3 ${
            includeCharges ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
          }`}
        >
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {labels.kpiVehicles}
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {formatReportNumber(summary.totalVehicles)}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {labels.kpiActiveSold}
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {summary.activeCount} / {summary.soldCount}
            </div>
          </div>
          {includeCharges && (
            <>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {labels.kpiAnnualTotal}
                </div>
                <div className="mt-1 text-lg font-bold text-[#0073D2] tabular-nums">
                  {formatReportCurrency(summary.totalAnnual)}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {labels.kpiMonthlyTotal}
                </div>
                <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                  {formatReportCurrency(summary.totalMonthly)}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Report Table */}
      <div className="mt-5 overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-[#0073D2] text-white">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`border border-[#0073D2] font-semibold ${
                    isCompact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'
                  } ${isNumericReportColumn(col.key) ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((sec, sIdx) => {
              const groupSum = includeCharges
                ? sec.rows.reduce((acc, r) => acc + (Number(r.values?._total) || 0), 0)
                : 0
              return (
                <FragmentRows
                  key={sec.groupLabel ?? `sec-${sIdx}`}
                  section={sec}
                  columns={columns}
                  isCompact={isCompact}
                  includeCharges={includeCharges}
                  groupSum={groupSum}
                />
              )
            })}

            {options.showTotals && hasAnyTotal && rows.length > 0 && (
              <tr className="bg-slate-100 font-bold text-slate-900">
                {columns.map((col, idx) => (
                  <td
                    key={col.key}
                    className={`border border-slate-200 tabular-nums ${
                      isCompact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'
                    } ${isNumericReportColumn(col.key) ? 'text-right' : 'text-left'}`}
                  >
                    {idx === 0
                      ? labels.totalLabel
                      : totals[col.key] !== undefined
                        ? isCurrencyReportColumn(col.key)
                          ? formatReportCurrency(totals[col.key])
                          : formatReportNumber(totals[col.key])
                        : ''}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Notes */}
      {options.notes?.trim() && (
        <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {labels.notesLabel}
          </div>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
            {options.notes.trim()}
          </p>
        </div>
      )}

      {/* Signatures */}
      {options.showSignatures && (
        <div className="mt-8 grid grid-cols-2 gap-8 pt-4">
          {[labels.signPreparedBy, labels.signApprovedBy].map((sigLabel) => (
            <div key={sigLabel}>
              <div className="h-10 border-b border-slate-300" />
              <div className="mt-1.5 text-xs text-slate-500">{sigLabel}</div>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-2.5 text-[11px] text-slate-400">
        <span>SMG Fleet · {title}</span>
        <span>{new Date().toLocaleDateString('fr-MA')}</span>
      </div>
    </div>
  )
}

function FragmentRows({ section, columns, isCompact, includeCharges, groupSum }) {
  return (
    <>
      {section.groupLabel !== null && (
        <tr className="bg-blue-50 text-[#0073D2]">
          <td
            colSpan={columns.length}
            className={`border border-slate-200 font-bold ${
              isCompact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'
            }`}
          >
            <span>
              {section.groupLabel} ({section.rows.length})
            </span>
            {includeCharges && groupSum > 0 && (
              <span className="ml-2 font-semibold text-slate-700">
                — {formatReportCurrency(groupSum)}
              </span>
            )}
          </td>
        </tr>
      )}
      {section.rows.map((row, rIdx) => (
        <tr key={row.id ?? rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
          {columns.map((col) => (
            <td
              key={col.key}
              className={`border border-slate-200 text-slate-800 ${
                isCompact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
              } ${
                isNumericReportColumn(col.key)
                  ? 'text-right tabular-nums whitespace-nowrap'
                  : 'text-left'
              }`}
            >
              {formatReportCell(col.key, row.values?.[col.key])}
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}
