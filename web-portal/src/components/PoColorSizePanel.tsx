import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Plus, Trash2 } from 'lucide-react';
import { isAdminRole, type ErpDataset, type PoColorSize, type UserRole } from '../types/erp';
import { fmtInt } from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { StatusBadge } from './StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  selectedOrderId: string;
  onSelectOrder: (orderId: string) => void;
  onSaveColorSize: (row: Omit<PoColorSize, 'id'>) => void;
  onDeleteColorSize: (id: string) => void;
}

const DEFAULT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

export const PoColorSizePanel: React.FC<Props> = ({
  data,
  role,
  selectedOrderId,
  onSelectOrder,
  onSaveColorSize,
  onDeleteColorSize,
}) => {
  const canWrite = isAdminRole(role) || role === 'planner';
  const [colorInput, setColorInput] = useState('');
  const [sizeInput, setSizeInput] = useState('M');
  const [qtyInput, setQtyInput] = useState(500);

  const selectedOrder = data.orders.find((o) => o.id === selectedOrderId) ?? data.orders[0];
  const rows = useMemo(
    () => (selectedOrder ? data.poColorSizes.filter((r) => r.order_style_id === selectedOrder.id) : []),
    [data.poColorSizes, selectedOrder],
  );

  const totalMatrixQty = rows.reduce((s, r) => s + r.qty, 0);
  const diff = selectedOrder ? totalMatrixQty - selectedOrder.qty : 0;

  const { colors, sizes, cellMap } = useMemo(() => {
    const colorSet = new Set<string>();
    const sizeSet = new Set<string>();
    const map = new Map<string, PoColorSize>();
    rows.forEach((r) => {
      colorSet.add(r.color);
      sizeSet.add(r.size);
      map.set(`${r.color}||${r.size}`, r);
    });
    const orderRank = (sz: string) => {
      const idx = DEFAULT_SIZES.indexOf(sz.toUpperCase());
      return idx === -1 ? 99 : idx;
    };
    return {
      colors: [...colorSet].sort(),
      sizes: [...sizeSet].sort((a, b) => orderRank(a) - orderRank(b) || a.localeCompare(b)),
      cellMap: map,
    };
  }, [rows]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !selectedOrder) return;
    const color = colorInput.trim();
    const size = sizeInput.trim().toUpperCase();
    if (!color || !size || qtyInput <= 0) return;
    onSaveColorSize({
      order_style_id: selectedOrder.id,
      color,
      size,
      qty: Math.round(qtyInput),
    });
    setQtyInput(500);
  };

  const handleExport = () => {
    if (!selectedOrder) return;
    downloadCsv(`po_color_size_${selectedOrder.style_id}_${selectedOrder.po_no}.csv`, [
      ['Color', ...sizes, 'Total'],
      ...colors.map((c) => {
        const rowSum = sizes.reduce((s, sz) => s + (cellMap.get(`${c}||${sz}`)?.qty ?? 0), 0);
        return [c, ...sizes.map((sz) => cellMap.get(`${c}||${sz}`)?.qty ?? 0), rowSum];
      }),
      [
        'TOTAL',
        ...sizes.map((sz) => colors.reduce((s, c) => s + (cellMap.get(`${c}||${sz}`)?.qty ?? 0), 0)),
        totalMatrixQty,
      ],
    ]);
  };

  if (!selectedOrder) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
        No orders available yet.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Selector & Match Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-slate-700">
            Order / PO:
            <select
              value={selectedOrder.id}
              onChange={(e) => onSelectOrder(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-900"
            >
              {data.orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.style_id} ({o.po_no}) — {o.buyer} · {fmtInt(o.qty)} pcs
                </option>
              ))}
            </select>
          </label>
          {diff === 0 && rows.length > 0 ? (
            <StatusBadge label={`Matched: ${fmtInt(totalMatrixQty)} pcs`} tone="success" />
          ) : rows.length === 0 ? (
            <StatusBadge label="No Matrix Yet" tone="neutral" />
          ) : (
            <StatusBadge
              label={`Variance: ${diff > 0 ? '+' : ''}${fmtInt(diff)} pcs`}
              tone={diff > 0 ? 'warning' : 'danger'}
            />
          )}
        </div>
        <button
          type="button"
          disabled={rows.length === 0}
          onClick={handleExport}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" /> Export Matrix CSV
        </button>
      </div>

      {/* Add / Update Row Form */}
      {canWrite && (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm sm:grid-cols-5"
        >
          <label className="block sm:col-span-2">
            <span className="font-semibold text-slate-700">Color</span>
            <input
              list={`colors-${selectedOrder.id}`}
              value={colorInput}
              onChange={(e) => setColorInput(e.target.value)}
              placeholder="e.g. Navy, White, Olive"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              required
            />
            <datalist id={`colors-${selectedOrder.id}`}>
              {selectedOrder.colors
                .split('/')
                .map((c) => c.trim())
                .filter(Boolean)
                .map((c) => (
                  <option key={c} value={c} />
                ))}
            </datalist>
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700">Size</span>
            <input
              list="standard-sizes"
              value={sizeInput}
              onChange={(e) => setSizeInput(e.target.value)}
              placeholder="S / M / L / XL"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 uppercase"
              required
            />
            <datalist id="standard-sizes">
              {DEFAULT_SIZES.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700">Qty (pcs)</span>
            <input
              type="number"
              min={1}
              value={qtyInput}
              onChange={(e) => setQtyInput(Number(e.target.value))}
              className="tnum mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold"
              required
            />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#087F8C] px-3 font-bold text-white hover:bg-[#06636D]"
            >
              <Plus className="h-4 w-4" /> Add / Update
            </button>
          </div>
        </form>
      )}

      {/* Match Banner */}
      {rows.length > 0 && diff !== 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Matrix sum (<strong className="tnum">{fmtInt(totalMatrixQty)} pcs</strong>) differs from PO quantity (
            <strong className="tnum">{fmtInt(selectedOrder.qty)} pcs</strong>) by{' '}
            <strong className="tnum">{diff > 0 ? '+' : ''}{fmtInt(diff)} pcs</strong>.
          </span>
        </div>
      )}
      {rows.length > 0 && diff === 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Color/Size matrix matches total PO quantity ({fmtInt(selectedOrder.qty)} pcs) exactly.</span>
        </div>
      )}

      {/* Matrix Grid */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            Color × Size Matrix — {selectedOrder.style_id} ({selectedOrder.po_no})
          </h3>
          <p className="text-[11px] text-slate-500">
            Adding an existing Color + Size updates its quantity automatically.
          </p>
        </div>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No color/size breakdown added for {selectedOrder.style_id} yet.
          </div>
        ) : (
          <table className="w-full text-center text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Color</th>
                {sizes.map((sz) => (
                  <th key={sz} className="px-3 py-3">
                    {sz}
                  </th>
                ))}
                <th className="px-4 py-3 text-right">Row Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {colors.map((c) => {
                const rowTotal = sizes.reduce((s, sz) => s + (cellMap.get(`${c}||${sz}`)?.qty ?? 0), 0);
                return (
                  <tr key={c} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-left font-bold text-slate-900">{c}</td>
                    {sizes.map((sz) => {
                      const cell = cellMap.get(`${c}||${sz}`);
                      if (!cell) {
                        return (
                          <td key={sz} className="px-3 py-3 text-slate-300">
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={sz} className="px-3 py-3">
                          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                            <span className="tnum font-semibold text-slate-800">{fmtInt(cell.qty)}</span>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => onDeleteColorSize(cell.id)}
                                className="ml-0.5 text-slate-400 hover:text-red-600"
                                title="Delete cell"
                                aria-label={`Delete ${c} ${sz}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="tnum px-4 py-3 text-right font-extrabold text-teal-700">
                      {fmtInt(rowTotal)}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-extrabold text-slate-900">
                <td className="px-4 py-3 text-left uppercase text-[10px] tracking-wider">Size Total</td>
                {sizes.map((sz) => {
                  const colSum = colors.reduce((s, c) => s + (cellMap.get(`${c}||${sz}`)?.qty ?? 0), 0);
                  return (
                    <td key={sz} className="tnum px-3 py-3">
                      {fmtInt(colSum)}
                    </td>
                  );
                })}
                <td className="tnum px-4 py-3 text-right text-teal-800">{fmtInt(totalMatrixQty)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
