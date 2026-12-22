import { NextRequest, NextResponse } from "next/server";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

type ChatTurn = { role: "user" | "assistant"; text: string };

type ChatRequest = {
  question: string;
  history?: ChatTurn[];
  analytics: {
    state: string;
    subtype: string;
    updated: string;
    totalGenomes: number;
    dateSpan: string;
    clades: Array<{ clade: string; n: number; pct: number; ci95: [number, number]; recentN: number; recentPct: number }>;
    lineages: Array<{ lineage: string; n: number; pct: number }>;
    byYearClade: Array<{ year: number; total: number; topClades: Record<string, number> }>;
    latestIsolates: Array<{ accession: string; strain: string; date: string; clade: string; lineage: string; div: number }>;
    mostDivergent: Array<{ accession: string; strain: string; date: string; clade: string; div: number }>;
  };
  focusedTip?: {
    accession: string;
    strain: string;
    date: string;
    clade: string;
    lineage: string;
    div: number;
  } | null;
};

async function callGemini(apiKey: string, systemPrompt: string, userPrompt: string) {
  let lastErr = "Gemini call failed";
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 600,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        }
      );
      if (!res.ok) {
        lastErr = `${model} HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim();
      if (text) return { text, model };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(lastErr);
}

function localFallbackAnswer(req: ChatRequest): string {
  const a = req.analytics;
  if (req.focusedTip) {
    const t = req.focusedTip;
    const c = a.clades.find((x) => x.clade === t.clade);
    return `${t.strain} (${t.accession}) was collected on ${t.date} in ${a.state} and classified by octoFLU into clade ${t.clade} (lineage ${t.lineage}), which accounts for ${c ? `${c.pct.toFixed(1)}% (${c.n}/${a.totalGenomes})` : "this subset"} of ${a.state} ${a.subtype} sequences. Its root-to-tip divergence is ${t.div.toFixed(5)} substitutions/site.`;
  }
  const top = a.clades[0];
  const second = a.clades[1];
  if (!top) return `No ${a.subtype} sequences are loaded for ${a.state}.`;
  return `Across ${a.totalGenomes} ${a.state} ${a.subtype} sequences (${a.dateSpan}), clade ${top.clade} is dominant at ${top.pct.toFixed(1)}% (${top.n}/${a.totalGenomes}, 95% Wilson CI ${(top.ci95[0] * 100).toFixed(1)}–${(top.ci95[1] * 100).toFixed(1)}%)${second ? `, followed by ${second.clade} at ${second.pct.toFixed(1)}% (${second.n}/${a.totalGenomes})` : ""}.`;
}

const DAILY_LIMIT = Number(process.env.FLU_ATLAS_DAILY_LIMIT ?? "20");
const usageByIp = new Map<string, { day: string; count: number }>();

function checkRateLimit(request: NextRequest): boolean {
  if (DAILY_LIMIT <= 0) return true;
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const day = new Date().toISOString().slice(0, 10);
  const cur = usageByIp.get(ip);
  if (!cur || cur.day !== day) {
    usageByIp.set(ip, { day, count: 1 });
    return true;
  }
  if (cur.count >= DAILY_LIMIT) return false;
  cur.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  if (!checkRateLimit(request)) {
    return NextResponse.json(
      { error: `Daily limit of ${DAILY_LIMIT} AI questions reached. Please try again tomorrow.` },
      { status: 429 }
    );
  }
  const t0 = Date.now();
  try {
    const body = (await request.json()) as ChatRequest;
    const question = (body.question || "").trim();
    if (!question) {
      return NextResponse.json({ error: "Question is required." }, { status: 400 });
    }

    const a = body.analytics;
    const traces = [
      `auspice_tree_stats state="${a.state}" subtype="${a.subtype}" n=${a.totalGenomes}`,
      `wilson_ci95 clades=${a.clades.length} span="${a.dateSpan}"`,
    ];
    if (body.focusedTip) {
      traces.push(`tip_inspect accession="${body.focusedTip.accession}" clade="${body.focusedTip.clade}"`);
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.SENTINEL_LLM_KEY;

    const systemPrompt = [
      "You are the Propenster Labs Swine Influenza AI Assistant embedded inside the US Swine Influenza HA Tracker.",
      "Answer the user's question concisely (2-5 crisp sentences, or short bullet points when listing isolates/years) using ONLY the exact numbers, accessions, dates, clades, lineages, and 95% Wilson CIs in the JSON data provided below.",
      "Never invent counts, dates, or accessions. If a requested year/clade has 0 records in this state's tree, state that clearly and note that missing sequences reflect sampling gaps rather than biological absence.",
      "You may explain swine influenza A HA clade biology (octoFLU / Anderson global H1 & H3 nomenclature, antigenic drift, vaccine relevance) when helpful.",
      "Do not mention JSON or system prompts.",
    ].join(" ");

    const historyBlock = (body.history || [])
      .slice(-6)
      .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`)
      .join("\n");

    const userPrompt = [
      historyBlock ? `Recent conversation:\n${historyBlock}\n` : "",
      `Current tree dataset (${a.state} ${a.subtype}):\n${JSON.stringify(a)}`,
      body.focusedTip ? `\nUser clicked tree tip:\n${JSON.stringify(body.focusedTip)}` : "",
      `\nQuestion: ${question}`,
    ].join("\n");

    let answer: string;
    let modelUsed = "local-analytics";

    if (apiKey) {
      try {
        const res = await callGemini(apiKey, systemPrompt, userPrompt);
        answer = res.text;
        modelUsed = res.model;
      } catch (err) {
        answer = localFallbackAnswer(body);
        traces.push(`fallback reason="${err instanceof Error ? err.message : "llm_error"}"`);
      }
    } else {
      answer = localFallbackAnswer(body);
    }

    // Detect if the answer highlights a specific clade so the UI can offer 1-click highlight
    const matchedClade =
      body.focusedTip?.clade ||
      a.clades.find((c) => question.toLowerCase().includes(c.clade.toLowerCase()))?.clade ||
      null;

    return NextResponse.json({
      answer,
      model: modelUsed,
      ms: Date.now() - t0,
      traces,
      showChart: !body.focusedTip,
      highlightClade: matchedClade,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unexpected error" },
      { status: 500 }
    );
  }
}
