"use client";

import React, { useEffect, useRef, useState } from "react";
import { TreeAnalytics, TreeNode } from "@/lib/auspice";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  traces?: string[];
  model?: string;
  ms?: number;
  showChart?: boolean;
  highlightClade?: string | null;
};

type Props = {
  analytics: TreeAnalytics;
  clickedTip: TreeNode | null;
  onClearClickedTip: () => void;
  onHighlightClade: (clade: string | null) => void;
};

export default function AiAssistant({
  analytics,
  clickedTip,
  onClearClickedTip,
  onHighlightClade,
}: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  // Reset chat when state/subtype changes with an instant analytical summary
  useEffect(() => {
    const top = analytics.clades[0];
    const second = analytics.clades[1];
    const intro = top
      ? `Loaded **${analytics.totalGenomes} ${analytics.state} ${analytics.subtype}** HA sequences (${analytics.dateSpan}). **${top.clade}** leads at **${top.pct.toFixed(1)}%** (${top.n}/${analytics.totalGenomes}, 95% CI ${(top.ci95[0] * 100).toFixed(1)}–${(top.ci95[1] * 100).toFixed(1)}%)${
          second ? `, followed by **${second.clade}** at ${second.pct.toFixed(1)}% (${second.n})` : ""
        }. Ask me anything about clade shifts, lineages, divergence, or click any tip on the tree.`
      : `Loaded ${analytics.state} ${analytics.subtype}. Ask a question about this tree.`;

    setMessages([
      {
        id: `init_${analytics.state}_${analytics.subtype}`,
        role: "assistant",
        text: intro,
        traces: [
          `auspice_r2_load state="${analytics.state}" subtype="${analytics.subtype}" n=${analytics.totalGenomes}`,
          `wilson_ci95 clades=${analytics.clades.length} span="${analytics.dateSpan}"`,
        ],
        showChart: true,
      },
    ]);
  }, [analytics.state, analytics.subtype, analytics.totalGenomes]);

  // Auto-ask when user clicks a tip on the phylogenetic tree
  useEffect(() => {
    if (!clickedTip) return;
    const q = `Tell me about isolate ${clickedTip.strain} (${clickedTip.accession}) — its clade, lineage, divergence, and how it fits into ${analytics.state} ${analytics.subtype}.`;
    sendQuestion(q, clickedTip);
    onClearClickedTip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clickedTip]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, loading]);

  async function sendQuestion(question: string, tip: TreeNode | null = null) {
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    const userMsg: Message = { id: `u_${Date.now()}`, role: "user", text: trimmed };
    const nextHistory = [...messages, userMsg].map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          history: nextHistory.slice(-6),
          analytics,
          focusedTip: tip
            ? {
                accession: tip.accession,
                strain: tip.strain,
                date: tip.date,
                clade: tip.clade,
                lineage: tip.lineage,
                div: tip.div,
              }
            : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: data.answer,
          traces: data.traces,
          model: data.model,
          ms: data.ms,
          showChart: data.showChart,
          highlightClade: data.highlightClade,
        },
      ]);
      if (data.highlightClade) {
        onHighlightClade(data.highlightClade);
      }
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text: `Could not complete that request: ${e instanceof Error ? e.message : String(e)}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function renderSimpleMarkdown(text: string) {
    // Minimal safe bold/code renderer
    const html = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]">$1</code>')
      .replace(/\n/g, "<br/>");
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }

  const chips = [
    `Which clades shifted most in ${analytics.state} recently?`,
    `Show the latest 5 isolates in ${analytics.state}`,
    `Which isolate has the highest divergence and why?`,
  ];

  return (
    <aside className="bg-white border-l border-slate-200 flex flex-col h-full overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 shrink-0">
        <div className="font-bold text-sm text-slate-900">SPMS AI Assistant</div>
        <div className="text-[11px] text-slate-500 mt-0.5">
          Live Gemini 3.5 Flash-Lite · Grounded in R2 Auspice JSON
        </div>
        <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-md">
          Context: {analytics.state} · {analytics.subtype} · {analytics.totalGenomes} seqs
        </div>
      </div>

      {/* Chat Messages */}
      <div ref={logRef} className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
        {messages.map((m) =>
          m.role === "user" ? (
            <div
              key={m.id}
              className="self-end bg-slate-100 text-slate-900 px-3 py-2 rounded-2xl rounded-br-sm text-xs max-w-[88%] leading-relaxed"
            >
              {m.text}
            </div>
          ) : (
            <div
              key={m.id}
              className="bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-800 leading-relaxed flex flex-col gap-2.5 shadow-2xs"
            >
              {m.traces && m.traces.length > 0 && (
                <div className="font-mono text-[10.5px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex flex-col gap-0.5">
                  {m.traces.map((t, i) => (
                    <div key={i} className="truncate">
                      ✓ {t}
                    </div>
                  ))}
                  {m.model && (
                    <div className="text-emerald-600/80">
                      ✓ {m.model} · {m.ms ? `${(m.ms / 1000).toFixed(2)}s` : "done"}
                    </div>
                  )}
                </div>
              )}

              {renderSimpleMarkdown(m.text)}

              {m.showChart && analytics.clades.length > 0 && (
                <div className="border border-slate-200 rounded-lg p-2.5 bg-slate-50/70 flex flex-col gap-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Clade Share (95% Wilson CI)
                  </div>
                  {analytics.clades.slice(0, 5).map((c) => {
                    const lo = c.ci95[0] * 100;
                    const hi = c.ci95[1] * 100;
                    return (
                      <button
                        key={c.clade}
                        onClick={() => onHighlightClade(c.clade)}
                        className="text-left flex flex-col gap-1 group cursor-pointer"
                        title={`Highlight ${c.clade} on tree`}
                      >
                        <div className="flex justify-between text-[11px] font-semibold">
                          <span className="group-hover:text-blue-600">{c.clade}</span>
                          <span>
                            {c.pct.toFixed(1)}%{" "}
                            <span className="text-slate-500 font-normal">
                              ({c.n} · {lo.toFixed(0)}–{hi.toFixed(0)}%)
                            </span>
                          </span>
                        </div>
                        <div className="relative h-2 bg-slate-200 rounded-full">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.min(100, c.pct)}%`, backgroundColor: c.color }}
                          />
                          <div
                            className="absolute top-[3px] h-[2px] bg-slate-900"
                            style={{ left: `${lo}%`, width: `${Math.max(1, hi - lo)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )
        )}

        {loading && (
          <div className="text-xs text-slate-500 flex items-center gap-2 px-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Analyzing {analytics.state} {analytics.subtype} phylogeny…
          </div>
        )}
      </div>

      {/* Suggestion Chips + Input */}
      <div className="p-3 border-t border-slate-200 bg-slate-50/60 flex flex-col gap-2 shrink-0">
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c}
              onClick={() => sendQuestion(c)}
              disabled={loading}
              className="text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:border-blue-400 hover:text-blue-700 px-2.5 py-1 rounded-full cursor-pointer transition-colors"
            >
              {c}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = input;
            setInput("");
            sendQuestion(val);
          }}
          className="flex items-center gap-2 bg-white border border-slate-200 focus-within:border-blue-500 rounded-xl px-3 py-1.5 shadow-2xs"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${analytics.state} ${analytics.subtype} clades, trends…`}
            className="flex-1 text-xs outline-none bg-transparent"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="w-7 h-7 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs grid place-items-center cursor-pointer"
          >
            →
          </button>
        </form>
        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
          <a
            href="https://github.com/propenster"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors"
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span>Maintained by <strong className="font-semibold text-slate-700">propenster</strong></span>
          </a>
          <a
            href="https://spms.propenster.me"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-600 hover:underline font-medium"
          >
            SPMS ↗
          </a>
        </div>
      </div>
    </aside>
  );
}
