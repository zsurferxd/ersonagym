import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { formatDate, formatDateTime, formatRupiah } from '../utils/formatters'

function buildPeriodText(startDate, endDate) {
  if (startDate && endDate) {
    if (startDate === endDate) return formatDate(startDate)
    return `${formatDate(startDate)} – ${formatDate(endDate)}`
  }
  if (startDate) return `Mulai ${formatDate(startDate)}`
  if (endDate) return `Sampai ${formatDate(endDate)}`
  return 'Semua Tanggal'
}

export function TransactionHistoryPrintSheet({
  open,
  title = 'Laporan Riwayat Transaksi',
  subtitle = '',
  startDate = '',
  endDate = '',
  rows = [],
  printedAt = '',
  onAfterPrint,
}) {
  useEffect(() => {
    if (!open) return undefined
    let cleared = false
    const clear = () => {
      if (cleared) return
      cleared = true
      onAfterPrint?.()
    }
    window.addEventListener('afterprint', clear)
    const printTimer = window.setTimeout(() => {
      window.print()
    }, 60)
    return () => {
      window.clearTimeout(printTimer)
      window.removeEventListener('afterprint', clear)
    }
  }, [open, onAfterPrint])

  const stats = useMemo(() => {
    let totalIncome = 0
    let totalExpense = 0
    let totalDiscount = 0
    const byCategory = new Map()
    const byPayment = { Tunai: 0, QRIS: 0, Transfer: 0 }

    rows.forEach((row) => {
      const amt = Number(row.amount || 0)
      if (row.type === 'expense') {
        totalExpense += amt
      } else {
        totalIncome += amt
        if (row.paymentMethod === 'Tunai') byPayment.Tunai += amt
        else if (row.paymentMethod === 'QRIS') byPayment.QRIS += amt
        else if (row.paymentMethod === 'Transfer') byPayment.Transfer += amt
      }
      totalDiscount += Number(row.discountAmount || 0)
      const catKey = row.type === 'expense' ? `Pengeluaran (${row.category || 'Lainnya'})` : row.category || 'Lainnya'
      const prev = byCategory.get(catKey) || { count: 0, amount: 0, type: row.type }
      byCategory.set(catKey, {
        count: prev.count + 1,
        amount: prev.amount + amt,
        type: row.type,
      })
    })

    return {
      totalIncome,
      totalExpense,
      netTotal: totalIncome - totalExpense,
      totalDiscount,
      hasExpense: totalExpense > 0,
      byCategory: Array.from(byCategory.entries()),
      byPayment,
    }
  }, [rows])

  if (!open) return null

  const periodText = buildPeriodText(startDate, endDate)

  return createPortal(
    <div id="transaction-history-print-sheet" className="hidden font-sans text-abyssal">
      {/* Header */}
      <div className="flex items-start justify-between border-b-2 border-[#0B2B33] pb-2.5 mb-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#475569]">
            COSTA GYM · OPERASIONAL
          </p>
          <h1 className="text-base font-extrabold tracking-tight text-[#0B2B33]">{title}</h1>
          <p className="mt-0.5 text-[10px] text-[#334155]">
            Periode: <span className="font-semibold text-[#0B2B33]">{periodText}</span>
            {subtitle ? ` · ${subtitle}` : ''}
          </p>
        </div>
        <div className="text-right text-[9.5px] text-[#475569] leading-relaxed">
          <p>
            Total Data: <span className="font-mono font-bold text-[#0B2B33]">{rows.length}</span>
          </p>
          <p>Dicetak: {printedAt ? formatDateTime(printedAt) : '-'}</p>
        </div>
      </div>

      {/* Executive Totals */}
      <div
        className={`grid gap-2 mb-3 break-inside-avoid ${
          stats.hasExpense ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        <div className="rounded border border-slate-300 px-2.5 py-2">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569]">
            Total Pemasukan
          </p>
          <p className="mt-0.5 font-mono text-xs font-extrabold text-[#0B2B33] tabular-nums">
            {formatRupiah(stats.totalIncome)}
          </p>
        </div>
        {stats.hasExpense ? (
          <div className="rounded border border-slate-300 px-2.5 py-2">
            <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569]">
              Total Pengeluaran
            </p>
            <p className="mt-0.5 font-mono text-xs font-extrabold text-[#B91C1C] tabular-nums">
              -{formatRupiah(stats.totalExpense)}
            </p>
          </div>
        ) : null}
        <div className="rounded border border-slate-300 bg-slate-50 px-2.5 py-2">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569]">
            {stats.hasExpense ? 'Saldo Bersih' : 'Total Diskon'}
          </p>
          <p className="mt-0.5 font-mono text-xs font-extrabold text-[#047857] tabular-nums">
            {stats.hasExpense
              ? formatRupiah(stats.netTotal)
              : stats.totalDiscount > 0
                ? `-${formatRupiah(stats.totalDiscount)}`
                : 'Rp 0'}
          </p>
        </div>
        <div className="rounded border border-slate-300 px-2.5 py-2">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569]">
            Jumlah Catatan
          </p>
          <p className="mt-0.5 font-mono text-xs font-extrabold text-[#0B2B33] tabular-nums">
            {rows.length} transaksi
          </p>
        </div>
      </div>

      {/* Separated Breakdown: Category vs Payment Method */}
      <div className="grid grid-cols-2 gap-2 mb-3 break-inside-avoid">
        <div className="rounded border border-slate-300 px-2.5 py-2">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569] mb-1">
            Ringkasan Per Kategori
          </p>
          {stats.byCategory.length === 0 ? (
            <p className="text-[9.5px] text-[#64748B]">Tidak ada data.</p>
          ) : (
            <div className="space-y-0.5 text-[9.5px]">
              {stats.byCategory.map(([cat, info]) => (
                <div key={cat} className="flex items-center justify-between gap-2">
                  <span className="text-[#334155] truncate">
                    {cat} ({info.count})
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                      info.type === 'expense' ? 'text-[#B91C1C]' : 'text-[#0B2B33]'
                    }`}
                  >
                    {info.type === 'expense' ? '-' : ''}
                    {formatRupiah(info.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-slate-300 px-2.5 py-2">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#475569] mb-1">
            Metode Pembayaran (Pemasukan)
          </p>
          <div className="grid grid-cols-3 gap-1.5 text-[9.5px]">
            <div>
              <p className="text-[8.5px] text-[#64748B]">Tunai</p>
              <p className="font-mono font-bold text-[#0B2B33] tabular-nums">
                {formatRupiah(stats.byPayment.Tunai)}
              </p>
            </div>
            <div>
              <p className="text-[8.5px] text-[#64748B]">QRIS</p>
              <p className="font-mono font-bold text-[#0B2B33] tabular-nums">
                {formatRupiah(stats.byPayment.QRIS)}
              </p>
            </div>
            <div>
              <p className="text-[8.5px] text-[#64748B]">Transfer</p>
              <p className="font-mono font-bold text-[#0B2B33] tabular-nums">
                {formatRupiah(stats.byPayment.Transfer)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Detailed Table */}
      <table className="w-full border-collapse text-left text-[9.5px]">
        <thead className="table-header-group">
          <tr className="border-y border-[#0B2B33] bg-slate-100 text-[8.5px] font-bold uppercase tracking-wider text-[#334155]">
            <th className="py-1.5 px-1.5 w-6 text-center">No</th>
            <th className="py-1.5 px-1.5 whitespace-nowrap">Waktu</th>
            <th className="py-1.5 px-1.5 whitespace-nowrap">No. Struk</th>
            <th className="py-1.5 px-1.5">Pelanggan / Keterangan &amp; Detail</th>
            <th className="py-1.5 px-1.5 whitespace-nowrap">Kategori</th>
            <th className="py-1.5 px-1.5 whitespace-nowrap">Metode</th>
            <th className="py-1.5 px-1.5 whitespace-nowrap">Staf</th>
            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Nominal</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-4 text-center text-[#64748B]">
                Tidak ada transaksi pada rentang waktu ini.
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr key={row.id || idx} className="break-inside-avoid align-top">
                <td className="py-1.5 px-1.5 text-center font-mono text-[#64748B] tabular-nums">
                  {idx + 1}
                </td>
                <td className="py-1.5 px-1.5 font-mono text-[#334155] tabular-nums whitespace-nowrap">
                  {formatDateTime(row.createdAt)}
                </td>
                <td className="py-1.5 px-1.5 font-mono font-semibold text-[#0B2B33] whitespace-nowrap">
                  {row.receiptNo || '-'}
                </td>
                <td className="py-1.5 px-1.5">
                  <p className="font-semibold text-[#0B2B33] leading-snug">{row.customerOrTitle}</p>
                  {row.itemsSummary ? (
                    <p className="mt-0.5 text-[8.5px] text-[#475569] leading-snug">
                      {row.itemsSummary}
                    </p>
                  ) : null}
                  {Number(row.discountAmount || 0) > 0 ? (
                    <p className="mt-0.5 font-mono text-[8.5px] text-[#047857]">
                      Diskon: -{formatRupiah(row.discountAmount)}
                    </p>
                  ) : null}
                </td>
                <td className="py-1.5 px-1.5 text-[#334155] whitespace-nowrap">{row.category}</td>
                <td className="py-1.5 px-1.5 text-[#334155] whitespace-nowrap">
                  {row.paymentMethod || '-'}
                </td>
                <td className="py-1.5 px-1.5 text-[#475569] whitespace-nowrap">
                  {row.recordedByName || '-'}
                </td>
                <td
                  className={`py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                    row.type === 'expense' ? 'text-[#B91C1C]' : 'text-[#0B2B33]'
                  }`}
                >
                  {row.type === 'expense' ? '-' : stats.hasExpense ? '+' : ''}
                  {formatRupiah(row.amount)}
                </td>
              </tr>
            ))
          )}
        </tbody>
        {rows.length > 0 ? (
          <tfoot>
            <tr className="border-t-2 border-[#0B2B33] bg-slate-50 font-bold text-[10px]">
              <td colSpan={7} className="py-2 px-1.5 text-right uppercase tracking-wider text-[#334155]">
                {stats.hasExpense ? 'Total Bersih' : 'Grand Total'}
              </td>
              <td className="py-2 px-1.5 text-right font-mono font-extrabold text-[#0B2B33] tabular-nums whitespace-nowrap">
                {formatRupiah(stats.hasExpense ? stats.netTotal : stats.totalIncome)}
              </td>
            </tr>
          </tfoot>
        ) : null}
      </table>

      <p className="mt-3 pt-2 border-t border-slate-200 text-[8.5px] text-[#64748B] flex justify-between">
        <span>Dicetak dari Sistem Operasional Costa Gym</span>
        <span>Periode: {periodText}</span>
      </p>
    </div>,
    document.body
  )
}
