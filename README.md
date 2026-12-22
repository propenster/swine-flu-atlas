# Swine Flu Atlas (`swine-flu-atlas`)

Interactive U.S. Swine Influenza A (HA) phylogenetic surveillance dashboard and AI assistant built by [Propenster Labs](https://propenster.me/).

- **Live App:** https://flu.propenster.me/
- **Companion MCP Server:** [SPMS — Swine Pathogen MCP Server](https://spms.propenster.me/)

## Features
- **Native SVG Phylogenetic Tree Viewer:** Renders live Nextstrain Augur v2 JSON datasets directly from Cloudflare R2 with **Rectangular**, **Cladogram**, and **Radial** layouts, smooth pan/zoom, search, and **Export SVG / Newick (`.nwk`)**.
- **5 Interactive Colorings & Filters:** Color and filter tips by **Clade (octoFLU)**, **Lineage**, **Collection Year**, **Collection Month**, or **Confidence**.
- **Dynamic HA Subtypes:** Reads available states and subtypes (`H1`, `H3`, and future `H2`/`H5`) automatically from R2 `manifest.json`.
- **Integrated AI Surveillance Assistant:** Powered server-side by **Gemini Flash-Lite** (`/api/chat`, `GEMINI_API_KEY` never exposed to the browser) grounded in exact tree counts, **95% Wilson confidence intervals**, year-by-year clade shifts, and click-to-inspect isolate tips, with per-IP daily rate limiting.
- **Automated Monthly Pipeline (`pipeline/`):** Fetches NCBI GenBank swine HA sequences, classifies clades with **octoFLU**, builds phylogenies with **MAFFT + FastTree + Nextstrain Augur**, and publishes Auspice v2 JSONs to Cloudflare R2.

## Local Development

```bash
cd web
cp .env.example .env.local   # add GEMINI_API_KEY
npm install
npx next dev -p 3100
```

Open http://localhost:3100.

## Environment Variables (`web/.env.local`)
- `GEMINI_API_KEY` — Google AI Studio API key (server-side only, never exposed to client)
- `NEXT_PUBLIC_R2_BASE_URL` — Public Cloudflare R2 base URL hosting `manifest.json` and `auspice_<State>_<Subtype>.json`
- `FLU_ATLAS_DAILY_LIMIT` — Per-IP daily AI question limit (default: `20`, `0` disables)
