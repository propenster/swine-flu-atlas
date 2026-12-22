export type ManifestEntry = {
  state: string;
  subtypes: string[];
  date_range?: { min: string; max: string };
};

export type RawAuspiceNode = {
  name: string;
  node_attrs?: {
    div?: number;
    clade?: { value?: string };
    lineage?: { value?: string };
    year?: { value?: string | number };
    month?: { value?: string | number };
    confidence?: { value?: number };
    num_date?: { value?: number };
    [k: string]: unknown;
  };
  branch_attrs?: {
    mutations?: Record<string, string[]>;
    [k: string]: unknown;
  };
  children?: RawAuspiceNode[];
};

export type AuspiceJson = {
  version?: string;
  meta?: {
    title?: string;
    updated?: string;
    colorings?: Array<{ key: string; title?: string; type?: string }>;
  };
  tree: RawAuspiceNode;
};

export type TreeNode = {
  id: string;
  rawName: string;
  accession: string;
  strain: string;
  date: string;
  year: number | null;
  month: string;
  confidence: number | null;
  clade: string;
  lineage: string;
  div: number;
  branchLength: number;
  yIdx: number;
  isLeaf: boolean;
  mutations: string[];
  parent: TreeNode | null;
  children: TreeNode[];
};

export type ParsedTree = {
  title: string;
  updated: string;
  root: TreeNode;
  leaves: TreeNode[];
  nodes: TreeNode[];
  maxDiv: number;
  minYear: number | null;
  maxYear: number | null;
};

export type CladeStat = {
  clade: string;
  n: number;
  pct: number;
  ci95: [number, number];
  color: string;
  recentN: number;
  recentPct: number;
};

export type TreeAnalytics = {
  state: string;
  subtype: string;
  updated: string;
  totalGenomes: number;
  dateSpan: string;
  clades: CladeStat[];
  lineages: Array<{ lineage: string; n: number; pct: number }>;
  byYearClade: Array<{ year: number; total: number; topClades: Record<string, number> }>;
  latestIsolates: Array<{ accession: string; strain: string; date: string; clade: string; lineage: string; div: number }>;
  mostDivergent: Array<{ accession: string; strain: string; date: string; clade: string; div: number }>;
};

const PALETTE = [
  "#10b981", // emerald
  "#2563eb", // blue
  "#f59e0b", // amber
  "#0891b2", // cyan
  "#ec4899", // pink
  "#8b5cf6", // violet
  "#ef4444", // red
  "#14b8a6", // teal
  "#f97316", // orange
  "#6366f1", // indigo
  "#84cc16", // lime
  "#d946ef", // fuchsia
];

export function buildColorMap(labels: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  labels.forEach((lbl, i) => {
    map[lbl] = lbl === "unclassified" ? "#94a3b8" : PALETTE[i % PALETTE.length];
  });
  return map;
}

export function yearToColor(year: number | null, minY: number | null, maxY: number | null): string {
  if (!year || !minY || !maxY) return "#94a3b8";
  const t = maxY === minY ? 0.5 : Math.max(0, Math.min(1, (year - minY) / (maxY - minY)));
  const r = Math.round(37 + t * 208);
  const g = Math.round(99 + Math.sin(t * Math.PI) * 105);
  const b = Math.round(235 - t * 200);
  return `rgb(${r},${g},${b})`;
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function normalizeDate(raw: string): { iso: string; year: number | null } {
  const s = raw.trim();
  if (!s) return { iso: "", year: null };
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { iso: s, year: Number(s.slice(0, 4)) };
  // DD-Mon-YYYY (e.g., 31-Mar-2025 from NCBI/GenBank)
  const m1 = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (m1) {
    const mo = MONTHS[m1[2].toLowerCase()] || "01";
    return { iso: `${m1[3]}-${mo}-${m1[1].padStart(2, "0")}`, year: Number(m1[3]) };
  }
  // Mon-YYYY
  const m2 = s.match(/^([A-Za-z]{3})-(\d{4})$/);
  if (m2) {
    const mo = MONTHS[m2[1].toLowerCase()] || "01";
    return { iso: `${m2[2]}-${mo}`, year: Number(m2[2]) };
  }
  const yr = s.match(/(19|20)\d{2}/);
  return { iso: s, year: yr ? Number(yr[0]) : null };
}

function parseLeafName(rawName: string, attrs?: RawAuspiceNode["node_attrs"]) {
  // Format from pipeline: "PX929569.1|A/swine/Oklahoma/S032576/2025|31-Mar-2025"
  const parts = rawName.split("|");
  const accession = parts.length >= 2 ? parts[0].trim() : rawName;
  const strain = parts.length >= 2 ? parts[1].trim() : rawName;
  const rawDate = parts.length >= 3 ? parts[2].trim() : "";
  const parsed = normalizeDate(rawDate);

  let year = parsed.year;
  if (!year && attrs?.year?.value != null) {
    const n = Number(attrs.year.value);
    if (!Number.isNaN(n) && n > 1900) year = n;
  }
  if (!year) {
    const m = strain.match(/\/((?:19|20)\d{2})$/);
    if (m) year = Number(m[1]);
  }
  const iso = parsed.iso || rawDate || (year ? String(year) : "");
  let month = attrs?.month?.value != null ? String(attrs.month.value).trim() : "";
  if (!month && /^\d{4}-\d{2}/.test(iso)) {
    month = iso.slice(0, 7);
  }
  if (!month) month = "Unknown";
  const confidence =
    typeof attrs?.confidence?.value === "number" ? attrs.confidence.value : null;
  return { accession, strain, date: iso, year, month, confidence };
}

export function parseAuspiceJson(json: AuspiceJson): ParsedTree {
  const leaves: TreeNode[] = [];
  const nodes: TreeNode[] = [];
  let maxDiv = 0;
  let idCounter = 0;

  function walk(raw: RawAuspiceNode, parent: TreeNode | null): TreeNode {
    const isLeaf = !raw.children || raw.children.length === 0;
    const rawDiv = typeof raw.node_attrs?.div === "number" ? raw.node_attrs.div : (parent ? parent.div : 0);
    const parentDiv = parent ? parent.div : 0;
    const branchLength = Math.max(0, rawDiv - parentDiv);

    const meta = isLeaf
      ? parseLeafName(raw.name, raw.node_attrs)
      : { accession: "", strain: raw.name, date: "", year: null, month: "Unknown", confidence: null };

    const clade = raw.node_attrs?.clade?.value?.trim() || (parent ? parent.clade : "unclassified");
    const lineage = raw.node_attrs?.lineage?.value?.trim() || (parent ? parent.lineage : "unclassified");

    const muts: string[] = [];
    if (raw.branch_attrs?.mutations) {
      for (const [gene, arr] of Object.entries(raw.branch_attrs.mutations)) {
        if (Array.isArray(arr) && arr.length) {
          muts.push(...arr.slice(0, 6).map((m) => (gene === "nuc" ? m : `${gene}:${m}`)));
        }
      }
    }

    const node: TreeNode = {
      id: `n_${idCounter++}`,
      rawName: raw.name,
      accession: meta.accession,
      strain: meta.strain,
      date: meta.date,
      year: meta.year,
      month: meta.month,
      confidence: meta.confidence,
      clade,
      lineage,
      div: rawDiv,
      branchLength,
      yIdx: 0,
      isLeaf,
      mutations: muts,
      parent,
      children: [],
    };
    nodes.push(node);

    if (isLeaf) {
      node.yIdx = leaves.length;
      leaves.push(node);
      if (rawDiv > maxDiv) maxDiv = rawDiv;
    } else {
      node.children = (raw.children || []).map((ch) => walk(ch, node));
      const ys = node.children.map((c) => c.yIdx);
      node.yIdx = (Math.min(...ys) + Math.max(...ys)) / 2;
      // Propagate uniform clade upward if all children share one clade
      if (node.clade === "unclassified" && node.children.length > 0) {
        const first = node.children[0].clade;
        if (first && node.children.every((c) => c.clade === first)) {
          node.clade = first;
        }
      }
    }
    return node;
  }

  const root = walk(json.tree, null);
  const years = leaves.map((l) => l.year).filter((y): y is number => y !== null);
  return {
    title: json.meta?.title || "US Swine Influenza HA",
    updated: json.meta?.updated || "Unknown",
    root,
    leaves,
    nodes,
    maxDiv: maxDiv || 0.01,
    minYear: years.length ? Math.min(...years) : null,
    maxYear: years.length ? Math.max(...years) : null,
  };
}

export function wilsonCI(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0];
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export function computeAnalytics(
  tree: ParsedTree,
  state: string,
  subtype: string
): TreeAnalytics {
  const { leaves, minYear, maxYear } = tree;
  const total = leaves.length;

  const cladeCounts = new Map<string, number>();
  const lineageCounts = new Map<string, number>();
  const yearMap = new Map<number, Map<string, number>>();

  const recentCutoff = maxYear ? maxYear - 1 : 2025;
  const recentLeaves = leaves.filter((l) => l.year !== null && l.year >= recentCutoff);
  const recentCladeCounts = new Map<string, number>();

  for (const l of leaves) {
    cladeCounts.set(l.clade, (cladeCounts.get(l.clade) || 0) + 1);
    lineageCounts.set(l.lineage, (lineageCounts.get(l.lineage) || 0) + 1);
    if (l.year) {
      if (!yearMap.has(l.year)) yearMap.set(l.year, new Map());
      const ym = yearMap.get(l.year)!;
      ym.set(l.clade, (ym.get(l.clade) || 0) + 1);
    }
  }
  for (const l of recentLeaves) {
    recentCladeCounts.set(l.clade, (recentCladeCounts.get(l.clade) || 0) + 1);
  }

  const sortedClades = [...cladeCounts.entries()].sort((a, b) => b[1] - a[1]);
  const colorMap = buildColorMap(sortedClades.map(([c]) => c));

  const clades: CladeStat[] = sortedClades.map(([clade, n]) => {
    const rn = recentCladeCounts.get(clade) || 0;
    return {
      clade,
      n,
      pct: total ? (n / total) * 100 : 0,
      ci95: wilsonCI(n, total),
      color: colorMap[clade],
      recentN: rn,
      recentPct: recentLeaves.length ? (rn / recentLeaves.length) * 100 : 0,
    };
  });

  const lineages = [...lineageCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([lineage, n]) => ({ lineage, n, pct: total ? (n / total) * 100 : 0 }));

  const byYearClade = [...yearMap.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 8)
    .map(([year, cmap]) => {
      const top = [...cmap.entries()].sort((a, b) => b[1] - a[1]);
      const yrTotal = top.reduce((acc, [, v]) => acc + v, 0);
      return {
        year,
        total: yrTotal,
        topClades: Object.fromEntries(top.slice(0, 6)),
      };
    });

  const latestIsolates = [...leaves]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
    .map((l) => ({
      accession: l.accession,
      strain: l.strain,
      date: l.date,
      clade: l.clade,
      lineage: l.lineage,
      div: Number(l.div.toFixed(5)),
    }));

  const mostDivergent = [...leaves]
    .sort((a, b) => b.div - a.div)
    .slice(0, 5)
    .map((l) => ({
      accession: l.accession,
      strain: l.strain,
      date: l.date,
      clade: l.clade,
      div: Number(l.div.toFixed(5)),
    }));

  return {
    state,
    subtype,
    updated: tree.updated,
    totalGenomes: total,
    dateSpan: minYear && maxYear ? `${minYear}–${maxYear}` : "Unknown",
    clades,
    lineages,
    byYearClade,
    latestIsolates,
    mostDivergent,
  };
}

export function treeToNewick(node: TreeNode): string {
  if (node.isLeaf) {
    const safe = node.rawName.replace(/[:(),;\s]/g, "_");
    return `${safe}:${node.branchLength.toFixed(6)}`;
  }
  const inner = node.children.map(treeToNewick).join(",");
  return `(${inner})${node.parent ? ":" + node.branchLength.toFixed(6) : ""}`;
}
