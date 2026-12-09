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
    <div id="transaction-history-print-sheet" className="hidden text-[11px] leading-snug text-black">
      {/* Kop Laporan Resmi */}
      <div className="text-center border-b-[3px] border-double border-black pb-2.5 mb-3">
        <p className="text-[18px] font-bold tracking-[0.18em] uppercase text-black">COSTA GYM</p>
        <h1 className="text-[13px] font-bold uppercase tracking-[0.06em] text-black mt-0.5">
          {title}
        </h1>
        <p className="mt-0.5 text-[10.5px] text-slate-700">
          Periode: <span className="font-bold text-black">{periodText}</span>
          {subtitle ? ` · ${subtitle}` : ''}
        </p>
      </div>

      {/* Metadata Dokumen */}
      <div className="flex items-start justify-between text-[10.5px] mb-3 pb-2 border-b border-slate-400">
        <div>
          <p>
            <span className="text-slate-700">Total Catatan: </span>
            <span className="font-bold text-black tabular-nums">{rows.length} transaksi</span>
          </p>
        </div>
        <div className="text-right">
          <p>
            <span className="text-slate-700">Tanggal Cetak: </span>
            <span className="font-bold text-black tabular-nums">
              {printedAt ? formatDateTime(printedAt) : '-'}
            </span>
          </p>
        </div>
      </div>

      {/* Ringkasan Eksekutif Resmi */}
      <table className="w-full border-collapse border border-black mb-3 text-[10.5px] break-inside-avoid">
        <thead>
          <tr className="bg-slate-100 border-b border-black uppercase text-[9.5px] font-bold text-black">
            <th className="border-r border-black px-2.5 py-1.5 text-left">Total Pemasukan</th>
            {stats.hasExpense ? (
              <th className="border-r border-black px-2.5 py-1.5 text-left">Total Pengeluaran</th>
            ) : null}
            <th className="border-r border-black px-2.5 py-1.5 text-left">
              {stats.hasExpense ? 'Saldo Bersih' : 'Total Diskon'}
            </th>
            <th className="px-2.5 py-1.5 text-left">Jumlah Catatan</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border-r border-black px-2.5 py-2 text-[12.5px] font-bold text-black tabular-nums">
              {formatRupiah(stats.totalIncome)}
            </td>
            {stats.hasExpense ? (
              <td className="border-r border-black px-2.5 py-2 text-[12.5px] font-bold text-red-800 tabular-nums">
                -{formatRupiah(stats.totalExpense)}
              </td>
            ) : null}
            <td className="border-r border-black px-2.5 py-2 text-[12.5px] font-bold text-black tabular-nums">
              {stats.hasExpense
                ? formatRupiah(stats.netTotal)
                : stats.totalDiscount > 0
                  ? `-${formatRupiah(stats.totalDiscount)}`
                  : 'Rp 0'}
            </td>
            <td className="px-2.5 py-2 text-[12.5px] font-bold text-black tabular-nums">
              {rows.length} transaksi
            </td>
          </tr>
        </tbody>
      </table>

      {/* Rincian Kategori & Metode Pembayaran */}
      <table className="w-full border-collapse border border-black mb-3.5 text-[10px] break-inside-avoid">
        <thead>
          <tr className="bg-slate-100 border-b border-black uppercase text-[9px] font-bold text-black">
            <th className="border-r border-black px-2.5 py-1.5 text-left w-1/2">
              Ringkasan Per Kategori
            </th>
            <th className="px-2.5 py-1.5 text-left w-1/2">Metode Pembayaran (Pemasukan)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border-r border-black px-2.5 py-2 align-top">
              {stats.byCategory.length === 0 ? (
                <p className="text-slate-600">Tidak ada data.</p>
              ) : (
                <div className="space-y-0.5">
                  {stats.byCategory.map(([cat, info]) => (
                    <div key={cat} className="flex items-center justify-between gap-2">
                      <span className="text-black">
                        {cat} ({info.count})
                      </span>
                      <span
                        className={`font-bold tabular-nums whitespace-nowrap ${
                          info.type === 'expense' ? 'text-red-800' : 'text-black'
                        }`}
                      >
                        {info.type === 'expense' ? '-' : ''}
                        {formatRupiah(info.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </td>
            <td className="px-2.5 py-2 align-top">
              <div className="space-y-0.5 tabular-nums">
                <div className="flex items-center justify-between">
                  <span>Tunai</span>
                  <span className="font-bold">{formatRupiah(stats.byPayment.Tunai)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>QRIS</span>
                  <span className="font-bold">{formatRupiah(stats.byPayment.QRIS)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Transfer</span>
                  <span className="font-bold">{formatRupiah(stats.byPayment.Transfer)}</span>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Tabel Rincian Transaksi */}
      <table className="w-full border-collapse border border-black text-left text-[10px]">
        <thead>
          <tr className="border-b-2 border-black bg-slate-100 text-[9px] font-bold uppercase text-black">
            <th className="border-r border-slate-700 py-1.5 px-1.5 w-7 text-center">No</th>
            <th className="border-r border-slate-700 py-1.5 px-1.5 whitespace-nowrap">Waktu</th>
            <th className="border-r border-slate-700 py-1.5 px-1.5 whitespace-nowrap">No. Struk</th>
            <th className="border-r border-slate-700 py-1.5 px-1.5">
              Pelanggan / Keterangan &amp; Detail
            </th>
            <th className="border-r border-slate-700 py-1.5 px-1.5 whitespace-nowrap">Kategori</th>
            <th className="border-r border-slate-700 py-1.5 px-1.5 whitespace-nowrap">Metode</th>
            <th className="border-r border-slate-700 py-1.5 px-1.5 whitespace-nowrap">Staf</th>
            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Nominal</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-4 text-center text-slate-600">
                Tidak ada transaksi pada rentang waktu ini.
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr key={row.id || idx} className="border-b border-slate-300 break-inside-avoid align-top">
                <td className="border-r border-slate-300 py-1.5 px-1.5 text-center tabular-nums">
                  {idx + 1}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5 tabular-nums whitespace-nowrap">
                  {formatDateTime(row.createdAt)}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5 font-bold whitespace-nowrap">
                  {row.receiptNo || '-'}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5">
                  <p className="font-bold text-black leading-snug">{row.customerOrTitle}</p>
                  {row.itemsSummary ? (
                    <p className="mt-0.5 text-[9px] text-slate-700 leading-snug">
                      {row.itemsSummary}
                    </p>
                  ) : null}
                  {Number(row.discountAmount || 0) > 0 ? (
                    <p className="mt-0.5 text-[9px] text-slate-700 tabular-nums">
                      Diskon: -{formatRupiah(row.discountAmount)}
                    </p>
                  ) : null}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5 whitespace-nowrap">
                  {row.category}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5 whitespace-nowrap">
                  {row.paymentMethod || '-'}
                </td>
                <td className="border-r border-slate-300 py-1.5 px-1.5 whitespace-nowrap">
                  {row.recordedByName || '-'}
                </td>
                <td
                  className={`py-1.5 px-1.5 text-right font-bold tabular-nums whitespace-nowrap ${
                    row.type === 'expense' ? 'text-red-800' : 'text-black'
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
            <tr className="border-t-2 border-black bg-slate-100 font-bold text-[10.5px]">
              <td colSpan={7} className="border-r border-slate-700 py-2 px-2 text-right uppercase">
                {stats.hasExpense ? 'Total Bersih' : 'Grand Total'}
              </td>
              <td className="py-2 px-1.5 text-right font-bold text-black tabular-nums whitespace-nowrap">
                {formatRupiah(stats.hasExpense ? stats.netTotal : stats.totalIncome)}
              </td>
            </tr>
          </tfoot>
        ) : null}
      </table>

      {/* Kolom Pengesahan & Footer Resmi */}
      <div className="mt-6 flex justify-end break-inside-avoid">
        <div className="w-56 text-center text-[10.5px]">
          <p>Dicetak pada {printedAt ? formatDate(printedAt) : '-'}</p>
          <p className="mt-1">Mengetahui,</p>
          <div className="h-14" />
          <p className="font-bold border-t border-black pt-1">Owner Costa Gym</p>
        </div>
      </div>
      <div className="mt-4 pt-1.5 border-t border-slate-400 text-[9px] text-slate-600 flex justify-between">
        <span>Dokumen Resmi · Sistem Operasional Costa Gym</span>
        <span>Periode: {periodText}</span>
      </div>
    </div>,
    document.body
  )
}
