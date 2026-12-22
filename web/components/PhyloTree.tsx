"use client";

import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  ParsedTree,
  TreeNode,
  CladeStat,
  buildColorMap,
  yearToColor,
  treeToNewick,
} from "@/lib/auspice";

type LayoutMode = "rect" | "cladogram" | "radial";
type ColorMode = "clade" | "lineage" | "year" | "month" | "confidence";
type TipStyle = "dots" | "strain" | "accession";

type Props = {
  tree: ParsedTree;
  clades: CladeStat[];
  stateName: string;
  subtype: string;
  selectedClade: string | null;
  onSelectClade: (clade: string | null) => void;
  onClickTip: (tip: TreeNode) => void;
};

function confidenceToColor(c: number | null): string {
  if (c === null) return "#94a3b8";
  const t = Math.max(0, Math.min(1, c));
  // red/amber -> emerald
  if (t >= 0.9) return "#10b981";
  if (t >= 0.75) return "#38bdf8";
  if (t >= 0.5) return "#f59e0b";
  return "#ef4444";
}

export default function PhyloTree({
  tree,
  clades,
  stateName,
  subtype,
  selectedClade,
  onSelectClade,
  onClickTip,
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [size, setSize] = useState({ w: 920, h: 520 });
  const [layout, setLayout] = useState<LayoutMode>("rect");
  const [colorBy, setColorBy] = useState<ColorMode>("clade");
  const [tipStyle, setTipStyle] = useState<TipStyle>("dots");
  const [selectedValue, setSelectedValue] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef({ x: 0, y: 0 });
  const [hoverTip, setHoverTip] = useState<{ tip: TreeNode; x: number; y: number } | null>(null);

  // Keep external clade selection synced when colorBy === "clade"
  useEffect(() => {
    if (colorBy === "clade") setSelectedValue(selectedClade);
  }, [selectedClade, colorBy]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 100 && r.height > 100) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [tree, layout]);

  const cladeColors = useMemo(() => {
    const map: Record<string, string> = {};
    clades.forEach((c) => (map[c.clade] = c.color));
    return map;
  }, [clades]);

  const lineageStats = useMemo(() => {
    const counts = new Map<string, number>();
    tree.leaves.forEach((l) => counts.set(l.lineage, (counts.get(l.lineage) || 0) + 1));
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const cmap = buildColorMap(sorted.map(([k]) => k));
    return sorted.map(([label, n]) => ({ label, n, color: cmap[label] }));
  }, [tree]);

  const yearStats = useMemo(() => {
    const counts = new Map<string, number>();
    tree.leaves.forEach((l) => {
      const y = l.year ? String(l.year) : "Unknown";
      counts.set(y, (counts.get(y) || 0) + 1);
    });
    const sorted = [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    return sorted.map(([label, n]) => ({
      label,
      n,
      color: label === "Unknown" ? "#94a3b8" : yearToColor(Number(label), tree.minYear, tree.maxYear),
    }));
  }, [tree]);

  const monthStats = useMemo(() => {
    const counts = new Map<string, number>();
    tree.leaves.forEach((l) => counts.set(l.month, (counts.get(l.month) || 0) + 1));
    const sorted = [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const cmap = buildColorMap(sorted.map(([k]) => k));
    return sorted.slice(0, 14).map(([label, n]) => ({ label, n, color: cmap[label] }));
  }, [tree]);

  const lineageColors = useMemo(
    () => Object.fromEntries(lineageStats.map((s) => [s.label, s.color])),
    [lineageStats]
  );
  const monthColors = useMemo(
    () => Object.fromEntries(monthStats.map((s) => [s.label, s.color])),
    [monthStats]
  );

  const legendItems = useMemo(() => {
    if (colorBy === "clade") return clades.map((c) => ({ label: c.clade, n: c.n, color: c.color }));
    if (colorBy === "lineage") return lineageStats;
    if (colorBy === "year") return yearStats;
    if (colorBy === "month") return monthStats;
    return [
      { label: "High (≥0.9)", n: tree.leaves.filter((l) => (l.confidence ?? -1) >= 0.9).length, color: "#10b981" },
      { label: "Med (0.75–0.9)", n: tree.leaves.filter((l) => (l.confidence ?? -1) >= 0.75 && (l.confidence ?? -1) < 0.9).length, color: "#38bdf8" },
      { label: "Low (<0.75)", n: tree.leaves.filter((l) => l.confidence !== null && l.confidence < 0.75).length, color: "#f59e0b" },
      { label: "N/A", n: tree.leaves.filter((l) => l.confidence === null).length, color: "#94a3b8" },
    ].filter((x) => x.n > 0);
  }, [colorBy, clades, lineageStats, yearStats, monthStats, tree.leaves]);

  const q = search.trim().toLowerCase();

  const valueOf = (n: TreeNode): string => {
    if (colorBy === "lineage") return n.lineage;
    if (colorBy === "year") return n.year ? String(n.year) : "Unknown";
    if (colorBy === "month") return n.month;
    return n.clade;
  };

  const colorOf = (n: TreeNode) => {
    if (!n.isLeaf && (colorBy === "year" || colorBy === "month" || colorBy === "confidence")) {
      return "#cbd5e1";
    }
    if (colorBy === "year") return yearToColor(n.year, tree.minYear, tree.maxYear);
    if (colorBy === "month") return monthColors[n.month] || "#64748b";
    if (colorBy === "lineage") return lineageColors[n.lineage] || "#64748b";
    if (colorBy === "confidence") return confidenceToColor(n.confidence);
    return cladeColors[n.clade] || "#64748b";
  };

  const isMatch = (n: TreeNode) => {
    if (selectedValue && colorBy !== "confidence") {
      if (n.isLeaf && valueOf(n) !== selectedValue) return false;
      if (!n.isLeaf && colorBy === "clade" && n.clade !== selectedValue) return false;
      if (!n.isLeaf && colorBy === "lineage" && n.lineage !== selectedValue) return false;
    }
    if (!q) return true;
    return (
      n.strain.toLowerCase().includes(q) ||
      n.accession.toLowerCase().includes(q) ||
      n.clade.toLowerCase().includes(q) ||
      n.lineage.toLowerCase().includes(q) ||
      n.month.toLowerCase().includes(q) ||
      (n.year !== null && String(n.year).includes(q))
    );
  };

  const handleSelectLegend = (label: string) => {
    if (colorBy === "confidence") return;
    const next = selectedValue === label ? null : label;
    setSelectedValue(next);
    if (colorBy === "clade") onSelectClade(next);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = viewportRef.current?.getBoundingClientRect();
    // Smooth, gentle delta-proportional zoom (works cleanly on both mouse wheel and trackpad)
    const clamped = Math.max(-120, Math.min(120, e.deltaY));
    const factor = Math.exp(-clamped * 0.0014);
    setZoom((prevZoom) => {
      const nextZoom = Math.max(0.5, Math.min(12, prevZoom * factor));
      if (rect) {
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const ratio = nextZoom / prevZoom;
        setPan((p) => ({
          x: mx - (mx - p.x) * ratio,
          y: my - (my - p.y) * ratio,
        }));
      }
      return nextZoom;
    });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-controls]")) return;
    setDragging(true);
    dragOrigin.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setPan({ x: e.clientX - dragOrigin.current.x, y: e.clientY - dragOrigin.current.y });
  };

  const exportSvg = () => {
    if (!svgRef.current) return;
    const blob = new Blob([svgRef.current.outerHTML], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `swiav_${stateName.replace(/\s+/g, "_")}_${subtype}.svg`;
    a.click();
  };

  const exportNewick = () => {
    const nwk = treeToNewick(tree.root) + ";\n";
    const blob = new Blob([nwk], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `swiav_${stateName.replace(/\s+/g, "_")}_${subtype}.nwk`;
    a.click();
  };

  const W = size.w;
  const H = size.h;
  const padL = 165;
  const padR = tipStyle === "strain" ? 210 : tipStyle === "accession" ? 95 : 40;
  const padT = 20;
  const padB = 44;
  const plotW = Math.max(200, W - padL - padR);
  const plotH = Math.max(200, H - padT - padB);
  const leafCount = Math.max(1, tree.leaves.length);
  const tipRadius = leafCount > 250 ? 2.8 : leafCount > 120 ? 3.5 : 4.2;

  const xOf = (n: TreeNode) => {
    if (layout === "cladogram" && n.isLeaf) return padL + plotW;
    return padL + (n.div / tree.maxDiv) * plotW;
  };
  const yOf = (yIdx: number) => padT + (yIdx / Math.max(1, leafCount - 1)) * plotH;

  const cx = W * 0.54;
  const cy = H * 0.5;
  const R = Math.min(W * 0.4, H * 0.42);
  const angleOf = (yIdx: number) => (yIdx / leafCount) * Math.PI * 2 - Math.PI / 2;
  const radOf = (div: number) => (div / tree.maxDiv) * R;

  return (
    <section className="flex-1 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden shadow-xs min-h-0">
      {/* Header & Dynamic Legend */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="font-bold text-sm text-slate-900">
            Phylogenetic Tree — {stateName} {subtype} (HA Segment)
          </div>
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter accession, strain, clade, year…"
              className="text-xs px-2.5 py-1.5 w-56 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
            />
            <button
              onClick={exportSvg}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              Export SVG
            </button>
            <button
              onClick={exportNewick}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              Export .nwk
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {legendItems.map((item) => {
            const isSel = selectedValue === item.label;
            const dimmed = selectedValue !== null && !isSel;
            return (
              <button
                key={item.label}
                onClick={() => handleSelectLegend(item.label)}
                style={{ backgroundColor: item.color }}
                className={`text-[11px] font-semibold text-white px-2.5 py-0.5 rounded-full cursor-pointer transition-all border-2 ${
                  isSel ? "border-slate-900 scale-105 shadow-xs" : "border-transparent"
                } ${dimmed ? "opacity-35" : "opacity-100 hover:opacity-90"}`}
                title={`Click to isolate ${item.label}`}
              >
                {item.label} <span className="opacity-85">({item.n})</span>
              </button>
            );
          })}
          {selectedValue && (
            <button
              onClick={() => {
                setSelectedValue(null);
                onSelectClade(null);
              }}
              className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 px-2 py-0.5 rounded-full border border-slate-300 bg-slate-50 cursor-pointer"
            >
              Clear filter ×
            </button>
          )}
        </div>
      </div>

      {/* Tree Viewport */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
        className={`flex-1 relative overflow-hidden bg-white select-none ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <div
          data-controls="true"
          className="absolute top-3.5 left-3.5 z-10 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-2.5 w-36 flex flex-col gap-2 shadow-sm text-xs"
        >
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Layout
            </label>
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value as LayoutMode)}
              className="w-full border border-slate-200 rounded-md px-1.5 py-1 text-xs font-semibold bg-white"
            >
              <option value="rect">Rectangular</option>
              <option value="cladogram">Cladogram</option>
              <option value="radial">Radial</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Color By
            </label>
            <select
              value={colorBy}
              onChange={(e) => {
                setColorBy(e.target.value as ColorMode);
                setSelectedValue(null);
                onSelectClade(null);
              }}
              className="w-full border border-slate-200 rounded-md px-1.5 py-1 text-xs font-semibold bg-white"
            >
              <option value="clade">Clade</option>
              <option value="lineage">Lineage</option>
              <option value="year">Collection Year</option>
              <option value="month">Collection Month</option>
              <option value="confidence">Confidence</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Tip Style
            </label>
            <select
              value={tipStyle}
              onChange={(e) => setTipStyle(e.target.value as TipStyle)}
              className="w-full border border-slate-200 rounded-md px-1.5 py-1 text-xs font-semibold bg-white"
            >
              <option value="dots">Dots</option>
              <option value="strain">Strain Labels</option>
              <option value="accession">Accessions</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button
              onClick={() => setZoom((z) => Math.min(12, z * 1.15))}
              className="border border-slate-200 rounded-md py-1 font-bold hover:bg-slate-100 cursor-pointer"
            >
              +
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(0.5, z * 0.87))}
              className="border border-slate-200 rounded-md py-1 font-bold hover:bg-slate-100 cursor-pointer"
            >
              −
            </button>
          </div>
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="w-full border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-md py-1 text-[11px] font-semibold cursor-pointer"
          >
            Reset View
          </button>
        </div>

        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-full block">
          <g transform={`translate(${pan.x},${pan.y}) scale(${zoom})`}>
            {layout === "radial" ? (
              <>
                {[0.25, 0.5, 0.75, 1].map((frac) => (
                  <circle key={frac} cx={cx} cy={cy} r={R * frac} fill="none" stroke="#f1f5f9" strokeWidth={1} />
                ))}
                {tree.nodes.map((n) => {
                  if (!n.parent) return null;
                  const a = angleOf(n.yIdx);
                  const pa = angleOf(n.parent.yIdx);
                  const r1 = radOf(n.parent.div);
                  const r2 = radOf(n.div);
                  const px = cx + r1 * Math.cos(pa);
                  const py = cy + r1 * Math.sin(pa);
                  const x1 = cx + r1 * Math.cos(a);
                  const y1 = cy + r1 * Math.sin(a);
                  const x2 = cx + r2 * Math.cos(a);
                  const y2 = cy + r2 * Math.sin(a);
                  const hit = isMatch(n);
                  const sweep = a > pa ? 1 : 0;
                  return (
                    <path
                      key={n.id}
                      d={`M ${px} ${py} A ${r1} ${r1} 0 0 ${sweep} ${x1} ${y1} L ${x2} ${y2}`}
                      fill="none"
                      stroke={colorOf(n)}
                      strokeWidth={hit ? 1.5 : 0.9}
                      opacity={hit ? 0.9 : 0.14}
                    />
                  );
                })}
                {tree.leaves.map((l) => {
                  const a = angleOf(l.yIdx);
                  const r = radOf(l.div);
                  const lx = cx + r * Math.cos(a);
                  const ly = cy + r * Math.sin(a);
                  const hit = isMatch(l);
                  const deg = (a * 180) / Math.PI;
                  const flip = deg > 90 || deg < -90;
                  const labelText = tipStyle === "accession" ? l.accession : l.strain;
                  const labelSize = leafCount > 250 ? 6.5 : leafCount > 120 ? 8 : 9.5;
                  return (
                    <g
                      key={l.id}
                      className="cursor-pointer"
                      opacity={hit ? 1 : 0.16}
                      onMouseMove={(e) => setHoverTip({ tip: l, x: e.clientX, y: e.clientY })}
                      onMouseLeave={() => setHoverTip(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClickTip(l);
                      }}
                    >
                      {tipStyle === "dots" ? (
                        <circle
                          cx={lx}
                          cy={ly}
                          r={hit ? (q ? tipRadius + 1.2 : tipRadius) : Math.max(1.8, tipRadius - 1.2)}
                          fill={colorOf(l)}
                          stroke="#fff"
                          strokeWidth={0.9}
                        />
                      ) : (
                        <text
                          x={lx}
                          y={ly}
                          dx={flip ? -4 : 4}
                          dy="0.32em"
                          fontSize={labelSize}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          fontWeight={hit && q ? 700 : 500}
                          fill={colorOf(l)}
                          textAnchor={flip ? "end" : "start"}
                          transform={`rotate(${flip ? deg + 180 : deg}, ${lx}, ${ly})`}
                        >
                          {labelText}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            ) : (
              <>
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const x = padL + frac * plotW;
                  return (
                    <g key={frac}>
                      <line x1={x} x2={x} y1={padT} y2={padT + plotH} stroke="#f1f5f9" strokeWidth={1} />
                      <text x={x} y={padT + plotH + 17} textAnchor="middle" fontSize={11} fill="#64748b">
                        {(frac * tree.maxDiv).toFixed(3)}
                      </text>
                    </g>
                  );
                })}
                <text x={padL + plotW / 2} y={H - 8} textAnchor="middle" fontSize={11} fontWeight={600} fill="#475569">
                  Divergence (substitutions / site)
                </text>

                {tree.nodes.map((n) => {
                  if (!n.parent) return null;
                  const x1 = xOf(n.parent);
                  const y1 = yOf(n.parent.yIdx);
                  const x2 = xOf(n);
                  const y2 = yOf(n.yIdx);
                  const hit = isMatch(n);
                  return (
                    <path
                      key={n.id}
                      d={`M ${x1} ${y1} L ${x1} ${y2} L ${x2} ${y2}`}
                      fill="none"
                      stroke={colorOf(n)}
                      strokeWidth={hit ? 1.5 : 0.9}
                      opacity={hit ? 0.9 : 0.14}
                    />
                  );
                })}

                {tree.leaves.map((l) => {
                  const hit = isMatch(l);
                  const lx = xOf(l);
                  const ly = yOf(l.yIdx);
                  const labelText = tipStyle === "accession" ? l.accession : l.strain;
                  const labelSize = leafCount > 350 ? 6 : leafCount > 180 ? 7.5 : 9.5;
                  return (
                    <g
                      key={l.id}
                      className="cursor-pointer"
                      opacity={hit ? 1 : 0.16}
                      onMouseMove={(e) => setHoverTip({ tip: l, x: e.clientX, y: e.clientY })}
                      onMouseLeave={() => setHoverTip(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClickTip(l);
                      }}
                    >
                      {tipStyle === "dots" ? (
                        <circle
                          cx={lx}
                          cy={ly}
                          r={hit ? (q ? tipRadius + 1.2 : tipRadius) : Math.max(1.8, tipRadius - 1.2)}
                          fill={colorOf(l)}
                          stroke="#ffffff"
                          strokeWidth={0.9}
                        />
                      ) : (
                        <text
                          x={lx + 4}
                          y={ly}
                          dy="0.32em"
                          fontSize={labelSize}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          fontWeight={hit && q ? 700 : 500}
                          fill={colorOf(l)}
                        >
                          {labelText}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            )}
          </g>
        </svg>

        {hoverTip && (
          <div
            style={{
              left: Math.min(typeof window !== "undefined" ? window.innerWidth - 310 : 800, hoverTip.x + 14),
              top: Math.min(typeof window !== "undefined" ? window.innerHeight - 175 : 500, hoverTip.y + 14),
            }}
            className="fixed z-50 pointer-events-none bg-slate-900 text-slate-100 px-3 py-2.5 rounded-lg shadow-xl text-xs max-w-[295px] leading-relaxed"
          >
            <div className="font-bold text-sky-400 break-all mb-1">{hoverTip.tip.strain}</div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Accession</span>
              <strong className="text-white font-mono">{hoverTip.tip.accession}</strong>
            </div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Clade (octoFLU)</span>
              <strong className="text-white">{hoverTip.tip.clade}</strong>
            </div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Lineage</span>
              <strong className="text-white">{hoverTip.tip.lineage}</strong>
            </div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Collected</span>
              <strong className="text-white">{hoverTip.tip.date || "Unknown"}</strong>
            </div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Divergence</span>
              <strong className="text-white font-mono">{hoverTip.tip.div.toFixed(5)}</strong>
            </div>
            <div className="mt-1.5 pt-1 border-t border-slate-700 text-[11px] text-emerald-400">
              Click tip to ask AI Assistant about this isolate
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
