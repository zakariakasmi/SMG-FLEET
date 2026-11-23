import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { formatDate, getStatusBadge, getVehicleTypeLabel, getFuelTypeLabel } from './formatters'

// Brand blue matching SMG Fleet PDF exports
const PRIMARY = [0, 115, 210]
const INK = [15, 23, 42]
const MUTED = [100, 116, 139]
const BORDER = [203, 213, 225]
const SUBHEADER_BG = [239, 246, 255]
const TOTAL_BG = [241, 245, 249]

// Standard jsPDF Helvetica cannot render Unicode narrow/non-breaking spaces
// produced by fr-MA Intl.NumberFormat; normalize them to plain ASCII spaces.
export function sanitizePdfText(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[\u00a0\u202f]/g, ' ')
}

export function isNumericReportColumn(colKey) {
  return (
    colKey === 'puissance_fiscale' ||
    colKey === 'ptac' ||
    colKey.startsWith('charge_') ||
    colKey === '_total' ||
    colKey === '_monthly'
  )
}

export function isCurrencyReportColumn(colKey) {
  return colKey.startsWith('charge_') || colKey === '_total' || colKey === '_monthly'
}

export function formatReportCurrency(amount) {
  const num = Number(amount) || 0
  return sanitizePdfText(
    new Intl.NumberFormat('fr-MA', {
      style: 'currency',
      currency: 'MAD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(num)
  )
}

export function formatReportNumber(num) {
  if (num === null || num === undefined || num === '' || Number.isNaN(Number(num))) return '-'
  return sanitizePdfText(new Intl.NumberFormat('fr-MA').format(Number(num)))
}

export function formatReportCell(colKey, rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return '-'
  if (isCurrencyReportColumn(colKey)) {
    return formatReportCurrency(rawValue)
  }
  if (colKey === 'puissance_fiscale' || colKey === 'ptac') {
    return formatReportNumber(rawValue)
  }
  if (colKey === 'purchase_date') {
    return formatDate(rawValue)
  }
  if (colKey === 'status') {
    return getStatusBadge(rawValue).label
  }
  if (colKey === 'vehicle_type') {
    return getVehicleTypeLabel(rawValue)
  }
  if (colKey === 'fuel_type') {
    return getFuelTypeLabel(rawValue)
  }
  return sanitizePdfText(rawValue)
}

export function sortReportRows(rows, sortBy, sortDir = 'asc') {
  if (!sortBy) return rows
  const dir = sortDir === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => {
    const av = a.values?.[sortBy]
    const bv = b.values?.[sortBy]
    const aEmpty = av === null || av === undefined || av === ''
    const bEmpty = bv === null || bv === undefined || bv === ''
    if (aEmpty && bEmpty) return 0
    if (aEmpty) return 1
    if (bEmpty) return -1

    if (isNumericReportColumn(sortBy) || sortBy === 'year') {
      const an = Number(av)
      const bn = Number(bv)
      if (!Number.isNaN(an) && !Number.isNaN(bn)) {
        return (an - bn) * dir
      }
    }

    return (
      String(av).localeCompare(String(bv), undefined, {
        numeric: true,
        sensitivity: 'base',
      }) * dir
    )
  })
}

export function computeColumnTotals(rows, columns) {
  const totals = {}
  let hasAnyTotal = false
  columns.forEach((col) => {
    if (!isNumericReportColumn(col.key)) return
    let sum = 0
    let found = false
    rows.forEach((r) => {
      const raw = r.values?.[col.key]
      if (raw !== null && raw !== undefined && raw !== '' && !Number.isNaN(Number(raw))) {
        sum += Number(raw)
        found = true
      }
    })
    if (found) {
      totals[col.key] = sum
      hasAnyTotal = true
    }
  })
  return { totals, hasAnyTotal }
}

export function getGroupValue(vehicle, groupBy, emptyLabel = '—') {
  if (!groupBy || groupBy === 'none') return ''
  if (groupBy === 'category_name') return vehicle?.category?.name || emptyLabel
  if (groupBy === 'brand') return vehicle?.brand || emptyLabel
  if (groupBy === 'vehicle_type') return vehicle?.vehicle_type ? getVehicleTypeLabel(vehicle.vehicle_type) : emptyLabel
  if (groupBy === 'status') return vehicle?.status ? getStatusBadge(vehicle.status).label : emptyLabel
  return emptyLabel
}

export function buildGroupedSections(rows, groupBy, emptyLabel = '—') {
  if (!groupBy || groupBy === 'none') {
    return [{ groupLabel: null, rows }]
  }
  const map = new Map()
  rows.forEach((r) => {
    const label = getGroupValue(r.vehicle, groupBy, emptyLabel)
    if (!map.has(label)) map.set(label, [])
    map.get(label).push(r)
  })
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map(([groupLabel, groupRows]) => ({ groupLabel, rows: groupRows }))
}

export function computeReportSummary({ rows, rawVehicles, includeCharges, annualMap, monthlyMap }) {
  const totalVehicles = rawVehicles.length
  const activeCount = rawVehicles.filter((v) => v.status === 'active').length
  const soldCount = rawVehicles.filter((v) => v.status === 'sold').length

  let totalAnnual = 0
  let totalMonthly = 0
  if (includeCharges) {
    rawVehicles.forEach((v) => {
      totalAnnual += Number(annualMap?.get(v.id)) || 0
      totalMonthly += Number(monthlyMap?.get(v.id)) || 0
    })
  }

  return {
    totalVehicles,
    rowCount: rows.length,
    activeCount,
    soldCount,
    totalAnnual,
    totalMonthly,
  }
}

export function generateCustomReportPdf({
  rows,
  columns,
  summary,
  includeCharges,
  options,
  filterBadges = [],
  labels,
}) {
  const orientation =
    options.orientation === 'portrait' || options.orientation === 'landscape'
      ? options.orientation
      : columns.length > 6
        ? 'landscape'
        : 'portrait'

  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 12
  const contentWidth = pageWidth - margin * 2

  const title = sanitizePdfText(options.title?.trim() || labels.defaultTitle)
  const subtitle = sanitizePdfText(options.subtitle?.trim() || '')
  const generatedText = sanitizePdfText(
    `${labels.generated}: ${new Date().toLocaleDateString('fr-MA')}`
  )

  // ---- Header ----
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...PRIMARY)
  doc.text('SMG FLEET', margin, 13)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(...INK)
  const titleLines = doc.splitTextToSize(title, contentWidth * 0.68)
  doc.text(titleLines, margin, 19.5)

  let leftY = 19.5 + (titleLines.length - 1) * 5.5
  if (subtitle) {
    leftY += 5
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(...MUTED)
    const subLines = doc.splitTextToSize(subtitle, contentWidth * 0.68)
    doc.text(subLines, margin, leftY)
    leftY += (subLines.length - 1) * 4.2
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...MUTED)
  doc.text(generatedText, pageWidth - margin, 13, { align: 'right' })
  if (labels.yearText) {
    doc.text(sanitizePdfText(labels.yearText), pageWidth - margin, 18, { align: 'right' })
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...INK)
  doc.text(
    sanitizePdfText(`${summary.totalVehicles} ${labels.vehiclesUnit}`),
    pageWidth - margin,
    labels.yearText ? 23 : 18,
    { align: 'right' }
  )

  let y = Math.max(leftY + 4, 27)
  doc.setDrawColor(...PRIMARY)
  doc.setLineWidth(0.6)
  doc.line(margin, y, pageWidth - margin, y)
  y += 5

  // ---- Filter context ----
  if (options.showFilters && filterBadges.length > 0) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    const filterLine = sanitizePdfText(`${labels.filtersApplied}: ${filterBadges.join('  •  ')}`)
    const lines = doc.splitTextToSize(filterLine, contentWidth)
    doc.text(lines, margin, y + 1.5)
    y += lines.length * 4 + 3
  }

  // ---- Summary KPI strip ----
  if (options.showSummary) {
    const kpis = [
      { label: labels.kpiVehicles, value: formatReportNumber(summary.totalVehicles) },
      { label: labels.kpiActiveSold, value: `${summary.activeCount} / ${summary.soldCount}` },
      ...(includeCharges
        ? [
            { label: labels.kpiAnnualTotal, value: formatReportCurrency(summary.totalAnnual) },
            { label: labels.kpiMonthlyTotal, value: formatReportCurrency(summary.totalMonthly) },
          ]
        : []),
    ]
    const gap = 3.5
    const boxW = (contentWidth - gap * (kpis.length - 1)) / kpis.length
    const boxH = 13.5
    kpis.forEach((kpi, idx) => {
      const x = margin + idx * (boxW + gap)
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(...BORDER)
      doc.setLineWidth(0.25)
      doc.roundedRect(x, y, boxW, boxH, 1.5, 1.5, 'FD')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7)
      doc.setTextColor(...MUTED)
      doc.text(sanitizePdfText(kpi.label).toUpperCase(), x + 3, y + 4.8)

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10.5)
      doc.setTextColor(...INK)
      doc.text(sanitizePdfText(kpi.value), x + 3, y + 10.6)
    })
    y += boxH + 5
  }

  // ---- Table ----
  const sections = buildGroupedSections(rows, options.groupBy, labels.ungrouped)
  const { totals, hasAnyTotal } = computeColumnTotals(rows, columns)
  const bodyRows = []

  sections.forEach((sec) => {
    if (sec.groupLabel !== null) {
      let groupTitle = `${sec.groupLabel} (${sec.rows.length})`
      if (includeCharges) {
        const groupSum = sec.rows.reduce((acc, r) => acc + (Number(r.values?._total) || 0), 0)
        if (groupSum > 0) {
          groupTitle += `  —  ${formatReportCurrency(groupSum)}`
        }
      }
      bodyRows.push([
        {
          content: sanitizePdfText(groupTitle),
          colSpan: columns.length,
          styles: {
            fillColor: SUBHEADER_BG,
            textColor: PRIMARY,
            fontStyle: 'bold',
            fontSize: 8.5,
            cellPadding: { top: 2, bottom: 2, left: 2.5, right: 2.5 },
          },
        },
      ])
    }

    sec.rows.forEach((row) => {
      bodyRows.push(
        columns.map((col) => {
          const text = formatReportCell(col.key, row.values?.[col.key])
          if (isNumericReportColumn(col.key)) {
            return { content: text, styles: { halign: 'right' } }
          }
          return text
        })
      )
    })
  })

  if (options.showTotals && hasAnyTotal && rows.length > 0) {
    bodyRows.push(
      columns.map((col, idx) => {
        if (idx === 0) {
          return {
            content: sanitizePdfText(labels.totalLabel),
            styles: { fillColor: TOTAL_BG, textColor: INK, fontStyle: 'bold' },
          }
        }
        if (totals[col.key] !== undefined) {
          const val = isCurrencyReportColumn(col.key)
            ? formatReportCurrency(totals[col.key])
            : formatReportNumber(totals[col.key])
          return {
            content: val,
            styles: { fillColor: TOTAL_BG, textColor: INK, fontStyle: 'bold', halign: 'right' },
          }
        }
        return {
          content: '',
          styles: { fillColor: TOTAL_BG },
        }
      })
    )
  }

  const columnStyles = {}
  columns.forEach((col, idx) => {
    if (isNumericReportColumn(col.key)) {
      columnStyles[idx] = { halign: 'right' }
    }
  })

  autoTable(doc, {
    startY: y,
    head: [
      columns.map((c) =>
        isNumericReportColumn(c.key)
          ? { content: sanitizePdfText(c.label), styles: { halign: 'right' } }
          : sanitizePdfText(c.label)
      ),
    ],
    body: bodyRows,
    theme: 'grid',
    showHead: 'everyPage',
    styles: {
      fontSize: columns.length > 9 ? 7.2 : 8.2,
      cellPadding: columns.length > 9 ? 1.8 : 2.2,
      textColor: INK,
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: PRIMARY,
      textColor: 255,
      fontStyle: 'bold',
      fontSize: columns.length > 9 ? 7.4 : 8.4,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles,
    margin: { top: 14, bottom: 16, left: margin, right: margin },
  })

  y = (doc.lastAutoTable?.finalY || y) + 6

  // ---- Notes ----
  if (options.notes?.trim()) {
    const noteLines = doc.splitTextToSize(sanitizePdfText(options.notes.trim()), contentWidth - 6)
    const boxHeight = 8 + noteLines.length * 4.2
    if (y + boxHeight > pageHeight - 20) {
      doc.addPage()
      y = 16
    }
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(...BORDER)
    doc.setLineWidth(0.25)
    doc.roundedRect(margin, y, contentWidth, boxHeight, 1.5, 1.5, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED)
    doc.text(sanitizePdfText(labels.notesLabel).toUpperCase(), margin + 3, y + 4.8)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...INK)
    doc.text(noteLines, margin + 3, y + 9.4)
    y += boxHeight + 6
  }

  // ---- Signatures ----
  if (options.showSignatures) {
    if (y + 24 > pageHeight - 14) {
      doc.addPage()
      y = 20
    }
    const sigY = Math.max(y + 4, pageHeight - 34)
    const sigW = (contentWidth - 10) / 2
    ;[labels.signPreparedBy, labels.signApprovedBy].forEach((sigLabel, idx) => {
      const x = margin + idx * (sigW + 10)
      doc.setDrawColor(148, 163, 184)
      doc.setLineWidth(0.3)
      doc.line(x, sigY + 11, x + sigW, sigY + 11)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(...MUTED)
      doc.text(sanitizePdfText(sigLabel), x, sigY + 15.5)
    })
  }

  // ---- Page numbers & footer on every page ----
  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED)
    doc.text(sanitizePdfText(`SMG Fleet · ${title}`), margin, pageHeight - 7)
    doc.text(
      sanitizePdfText(`${labels.pageLabel} ${i} / ${pageCount}`),
      pageWidth - margin,
      pageHeight - 7,
      { align: 'right' }
    )
  }

  return doc.output('arraybuffer')
}
