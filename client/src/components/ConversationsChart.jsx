// Stacked column chart: conversations per day, split into "resolved by AI" vs "handed to a human".
// Palette validated with the dataviz validator (blue #257de0 + orange #f47230: CVD ΔE 26.6).
// Orange is < 3:1 on white, so a legend and a table view are always available.
import { Table } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatNumber } from '../lib/format.js';

const SERIES = [
  { key: 'aiResolved', label: 'Resolved by AI', color: '#257de0' },
  { key: 'handoffs', label: 'Handed to a human', color: '#f47230' },
];
const INK = { primary: '#191919', secondary: '#666666', grid: '#e7e7e7', axis: '#c2c2c2', hover: '#f1f5f9' };
const MARGIN = { top: 22, right: 8, bottom: 28, left: 36 };
const PLOT_HEIGHT = 200;
const GAP = 2;

const dayLabel = (date) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Whole-number axis: `{ max, ticks }` with 2–4 even steps, e.g. 28 → 0, 10, 20, 30. */
function niceAxis(value) {
  const rough = Math.max(value / 4, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * magnitude).find((s) => s >= rough && Number.isInteger(s));
  const count = value <= 4 ? 4 : Math.ceil(value / step);
  return { max: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

/** Column segment path: 4px rounded data-end (top), square at the bottom. */
function segmentPath(x, y, w, h, roundTop) {
  const r = roundTop ? Math.min(4, h, w / 2) : 0;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export default function ConversationsChart({ daily }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [showTable]); // the chart container re-mounts when switching back from the table view

  const rows = useMemo(
    () => daily.map((d) => ({ ...d, aiResolved: Math.max(0, d.conversations - d.handoffs), label: dayLabel(d.date) })),
    [daily],
  );
  const total = rows.reduce((sum, r) => sum + r.conversations, 0);
  const { max, ticks } = niceAxis(Math.max(...rows.map((r) => r.conversations), 0));

  const plotWidth = width - MARGIN.left - MARGIN.right;
  const band = plotWidth / Math.max(rows.length, 1);
  const barWidth = Math.max(4, Math.min(24, band * 0.6));
  const y = (v) => MARGIN.top + PLOT_HEIGHT - (v / max) * PLOT_HEIGHT;
  const labelEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(plotWidth / 64))));
  const peakIndex = rows.reduce((best, r, i) => (r.conversations > rows[best].conversations ? i : best), 0);
  const svgHeight = MARGIN.top + PLOT_HEIGHT + MARGIN.bottom;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-xs" style={{ color: INK.secondary }} aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          aria-pressed={showTable}
        >
          <Table className="size-3.5" aria-hidden="true" />
          {showTable ? 'Show chart' : 'View as table'}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-62 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 text-right font-medium">Conversations</th>
                <th className="px-3 py-2 text-right font-medium">Resolved by AI</th>
                <th className="px-3 py-2 text-right font-medium">Handed to a human</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {rows.map((r) => (
                <tr key={r.date}>
                  <td className="px-3 py-1.5">{r.label}</td>
                  <td className="px-3 py-1.5 text-right">{formatNumber(r.conversations)}</td>
                  <td className="px-3 py-1.5 text-right">{formatNumber(r.aiResolved)}</td>
                  <td className="px-3 py-1.5 text-right">{formatNumber(r.handoffs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrapRef} className="relative" onPointerLeave={() => setHover(null)}>
          <svg width={width} height={svgHeight} role="img" aria-label={`Conversations per day, ${formatNumber(total)} in total`} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? INK.axis : INK.grid} strokeWidth="1" />
                <text x={MARGIN.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill={INK.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {formatNumber(t)}
                </text>
              </g>
            ))}

            {rows.map((r, i) => {
              const x0 = MARGIN.left + i * band;
              const x = x0 + (band - barWidth) / 2;
              const aiTop = y(r.aiResolved);
              const aiHeight = MARGIN.top + PLOT_HEIGHT - aiTop;
              const hasHandoffs = r.handoffs > 0;
              const handTop = y(r.conversations);
              const handHeight = Math.max(0, aiTop - handTop - (r.aiResolved > 0 ? GAP : 0));
              return (
                <g key={r.date}>
                  {hover === i && <rect x={x0} y={MARGIN.top} width={band} height={PLOT_HEIGHT} fill={INK.hover} />}
                  {r.aiResolved > 0 && <path d={segmentPath(x, aiTop, barWidth, aiHeight, !hasHandoffs)} fill={SERIES[0].color} />}
                  {hasHandoffs && handHeight > 0 && <path d={segmentPath(x, handTop, barWidth, handHeight, true)} fill={SERIES[1].color} />}
                  {i === peakIndex && r.conversations > 0 && (
                    <text x={x + barWidth / 2} y={handTop - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill={INK.primary}>
                      {formatNumber(r.conversations)}
                    </text>
                  )}
                  {i % labelEvery === 0 && (
                    <text x={x0 + band / 2} y={MARGIN.top + PLOT_HEIGHT + 18} textAnchor="middle" fontSize="11" fill={INK.secondary}>
                      {r.label}
                    </text>
                  )}
                  {/* Hit target: the whole band (bigger than the mark), keyboard focusable. */}
                  <rect
                    x={x0}
                    y={MARGIN.top}
                    width={band}
                    height={PLOT_HEIGHT}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${r.label}: ${r.conversations} conversations, ${r.aiResolved} resolved by AI, ${r.handoffs} handed to a human`}
                    onPointerEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className="outline-none"
                  />
                </g>
              );
            })}
          </svg>

          {hover != null && rows[hover] && (
            <div
              className="pointer-events-none absolute z-10 w-48 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"
              style={{
                left: Math.min(Math.max(MARGIN.left + hover * band + band / 2 - 96, 0), width - 192),
                top: 0,
              }}
            >
              <p className="text-sm font-semibold" style={{ color: INK.primary }}>
                {formatNumber(rows[hover].conversations)} conversations
              </p>
              <p className="mb-1.5" style={{ color: INK.secondary }}>
                {rows[hover].label}
              </p>
              {SERIES.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-2 py-0.5">
                  <span className="flex items-center gap-1.5" style={{ color: INK.secondary }}>
                    <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden="true" />
                    {s.label}
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: INK.primary }}>
                    {formatNumber(rows[hover][s.key])}
                  </span>
                </div>
              ))}
            </div>
          )}

          {total === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-8">
              <p className="rounded-lg bg-white/90 px-3 py-1.5 text-sm text-slate-500">No conversations in this period yet</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
