# TACCoMap

Map of TACC (Texas Advanced Computing Center) collaborations 2001–present: harvest → browse → globe.

- Data contract: `SCHEMA.md`. Harvesters in `harvest/`, one file per source, stdlib-only Python (no pip deps).
- Naming: `snake_case` for Python and for all JSON keys; `camelCase` for JavaScript identifiers.
- Web UI: static files in `web/`, no build step. Run with the project Python (uv, `.python-version`): `uv run python harvest/build.py && uv run python -m http.server -d web 8000`.
- Map preview: `map/`, a WebUVisBox scenario (Vite + React + TypeScript; WebUVisBox is the git submodule `map/vendor/webuvisbox`, read-only here). Reads only `map/public/data/map_institutions.json` from `build.py`. Run: `cd map && npm install && npm run dev`. TypeScript identifiers are `camelCase`; the scenario config's `global_data` keys are `snake_case`. 2D Mercator for now; a 3D globe replaces it later.
- Map colors: the WebUVisBox chrome is hue-free and its default accent is gray, so the map's own colors (ocean, state lines, and data highlights to come) are per-display-mode constants in `MapPanel.tsx`, not the theme accent. Base map: `world-atlas` 1:110m countries, `us-atlas` states (only lines between states, dashed, as Google Maps draws them).
- Every record carries `sources[]` provenance. Never store email addresses.
- Do not crawl tacc.utexas.edu, texascale.org, or other TACC-owned sites: their robots.txt bans AI agents. Curate such data by hand into `data/manual/` instead.
- Person location = institution listed on that specific collaboration record, never a tracked personal location.
