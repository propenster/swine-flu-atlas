"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AuspiceJson,
  ManifestEntry,
  ParsedTree,
  TreeNode,
  computeAnalytics,
  parseAuspiceJson,
} from "@/lib/auspice";
import PhyloTree from "@/components/PhyloTree";
import AiAssistant from "@/components/AiAssistant";

const R2_BASE_URL =
  process.env.NEXT_PUBLIC_R2_BASE_URL ||
  "https://pub-ca1ade7624504f70b2f2bbe90cdb1c73.r2.dev";

export default function FluAtlasDashboard() {
  const [manifest, setManifest] = useState<ManifestEntry[]>([]);
  const [selectedState, setSelectedState] = useState<string>("Oklahoma");
  const [subtype, setSubtype] = useState<string>("H1");
  const [tree, setTree] = useState<ParsedTree | null>(null);
  const [loadingTree, setLoadingTree] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedClade, setSelectedClade] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState<boolean>(true);
  const [clickedTip, setClickedTip] = useState<TreeNode | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Read initial URL params (?state=...&subtype=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const st = params.get("state");
    const sub = params.get("subtype");
    if (st) setSelectedState(st);
    if (sub && /^H\d+$/i.test(sub)) setSubtype(sub.toUpperCase());
  }, []);

  // Load R2 manifest.json
  useEffect(() => {
    fetch(`${R2_BASE_URL}/manifest.json`)
      .then((r) => r.json())
      .then((data: ManifestEntry[]) => {
        if (Array.isArray(data) && data.length > 0) {
          setManifest(data);
          setSelectedState((prev) =>
            data.some((d) => d.state === prev) ? prev : data[0].state
          );
        }
      })
      .catch(() => {});
  }, []);

  // Sync URL query params
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("state", selectedState);
    url.searchParams.set("subtype", subtype);
    window.history.replaceState(null, "", url.toString());
  }, [selectedState, subtype]);

  // Fetch real Auspice v2 JSON from Cloudflare R2
  useEffect(() => {
    let cancelled = false;
    setLoadingTree(true);
    setError(null);
    setSelectedClade(null);

    const safeState = selectedState.replace(/ /g, "_");
    fetch(`${R2_BASE_URL}/auspice_${safeState}_${subtype}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch R2 dataset (HTTP ${r.status})`);
        return r.json();
      })
      .then((json: AuspiceJson) => {
        if (!cancelled) {
          setTree(parseAuspiceJson(json));
          setLoadingTree(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setLoadingTree(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedState, subtype]);

  const analytics = useMemo(() => {
    if (!tree) return null;
    return computeAnalytics(tree, selectedState, subtype);
  }, [tree, selectedState, subtype]);

  const currentEntry = manifest.find((m) => m.state === selectedState);
  const availableStates = manifest.length
    ? manifest.map((m) => m.state)
    : ["Iowa", "Minnesota", "Illinois", "Indiana", "Nebraska", "Missouri", "Ohio", "Kansas", "Oklahoma"];
  const availableSubtypes = currentEntry?.subtypes ?? ["H1", "H3"];

  const copyShareLink = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="h-screen flex flex-col bg-[#f6f8fb] text-slate-900">
      {/* Top Navigation Bar */}
      <header className="h-16 bg-slate-900 text-slate-100 px-5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="https://propenster.me"
            target="_blank"
            rel="noopener noreferrer"
            className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-emerald-400 text-slate-950 font-extrabold text-base grid place-items-center shrink-0"
            title="Propenster Labs"
          >
            P
          </a>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-sm sm:text-base tracking-tight truncate">
                US Swine Influenza HA Tracker
              </h1>
              <span className="hidden md:inline-block font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                flu.propenster.me
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              octoFLU + Nextstrain Augur phylogeny · Updated {tree?.updated ?? "…"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            value={selectedState}
            onChange={(e) => setSelectedState(e.target.value)}
            aria-label="Select US State"
            className="bg-slate-800 text-slate-100 border border-slate-700 hover:border-sky-400 rounded-lg px-3.5 py-2 text-sm font-semibold outline-none cursor-pointer"
          >
            {availableStates.map((st) => (
              <option key={st} value={st}>
                State: {st}
              </option>
            ))}
          </select>

          <div className="inline-flex bg-slate-800 border border-slate-700 rounded-lg p-0.5">
            {availableSubtypes.map((s) => {
              const enabled = availableSubtypes.includes(s);
              return (
                <button
                  key={s}
                  disabled={!enabled}
                  onClick={() => setSubtype(s)}
                  className={`px-3.5 py-1.5 rounded-md text-sm font-bold transition-colors cursor-pointer ${
                    subtype === s
                      ? "bg-blue-600 text-white"
                      : enabled
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 cursor-not-allowed"
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>

          <button
            onClick={copyShareLink}
            className="hidden sm:inline-flex items-center gap-1.5 bg-slate-800 hover:border-sky-400 border border-slate-700 text-slate-200 rounded-lg px-3.5 py-2 text-sm font-semibold cursor-pointer"
          >
            {copied ? "Copied ✓" : "Share Link"}
          </button>

          <button
            onClick={() => setChatOpen((o) => !o)}
            className="bg-gradient-to-r from-sky-400 to-emerald-400 hover:brightness-105 text-slate-950 font-bold rounded-lg px-3.5 py-2 text-sm cursor-pointer"
          >
            {chatOpen ? "Hide SPMS AI" : "Ask SPMS AI"}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div
        className="flex-1 grid min-h-0 transition-all duration-200"
        style={{ gridTemplateColumns: chatOpen ? "1fr 400px" : "1fr 0px" }}
      >
        {/* Left: KPIs + Native SVG Tree */}
        <main className="flex flex-col p-4 gap-3.5 min-w-0 min-h-0 overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
            <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Sequences
              </div>
              <div className="text-base font-bold mt-0.5">
                {analytics ? `${analytics.totalGenomes.toLocaleString()} Sequences` : "…"}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Dominant Clade
              </div>
              <div className="text-base font-bold mt-0.5 flex items-center gap-1.5 truncate">
                {analytics?.clades[0] ? (
                  <>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: analytics.clades[0].color }}
                    />
                    <span className="truncate">
                      {analytics.clades[0].clade} ({Math.round(analytics.clades[0].pct)}%)
                    </span>
                  </>
                ) : (
                  "—"
                )}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Date Span
              </div>
              <div className="text-base font-bold mt-0.5">
                {analytics?.dateSpan ?? "…"}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Subtype
              </div>
              <div className="text-base font-bold mt-0.5">{subtype} (octoFLU)</div>
            </div>
          </div>

          {loadingTree ? (
            <div className="flex-1 bg-white border border-slate-200 rounded-xl grid place-items-center text-sm text-slate-500">
              Loading {selectedState} {subtype} phylogeny from Cloudflare R2…
            </div>
          ) : error ? (
            <div className="flex-1 bg-white border border-red-200 rounded-xl grid place-items-center text-sm text-red-600 p-6">
              {error}
            </div>
          ) : tree && analytics ? (
            <PhyloTree
              tree={tree}
              clades={analytics.clades}
              stateName={selectedState}
              subtype={subtype}
              selectedClade={selectedClade}
              onSelectClade={setSelectedClade}
              onClickTip={(tip) => {
                setChatOpen(true);
                setClickedTip(tip);
              }}
            />
          ) : null}
        </main>

        {/* Right: Collapsible AI Assistant */}
        <div className="min-h-0 overflow-hidden">
          {chatOpen && analytics && (
            <AiAssistant
              analytics={analytics}
              clickedTip={clickedTip}
              onClearClickedTip={() => setClickedTip(null)}
              onHighlightClade={setSelectedClade}
            />
          )}
        </div>
      </div>
    </div>
  );
}
