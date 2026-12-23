# AI Towns — Specifications & Decisions

## Problem Statement
A browser-based 3D multi-town simulation where 5 AI Mayors (each powered by a distinct AI provider: **MiniMax.io**, **NVIDIA**, **Reflection.ai**, **AMD AI**, and **CoArena.ai**) govern 5 neighboring towns on a shared map across a **100-year historical horizon**, managing survival needs (eating, sleeping, health, hygiene), directing scripted worker NPCs, trading unique town resources at weekly central council summits, expanding housing (including cross-border territorial encroachment & disputes), and waging wars until **only 1 town remains** or **100 years elapse**—concluding with an interactive card-based chronicle recap.

## Architecture & Mechanics (v0.3.0)
- **5 AI Providers & Model Options (`api/llm.ts`, `api/health.ts`, `src/types.ts`, `src/ui.ts`)**:
  - `MINIMAX` (`minimax.io`), `NVIDIA` (`nvidia`), `REFLECTION` (`reflection.ai`), `AMD` (`amd ai`), and `COARENA` (`coarena.ai`).
  - Live OpenAI-compatible relay with per-mayor model preset selection, custom model/base-URL overrides, optional session API keys, and autonomous Strategic Doctrine fallback when keys aren't configured.
- **Remade Procedural 3D Models (`src/models.ts`)**:
  - **5 House Architectures**: `cottage`, `timber`, `stone`, `loft`, and `manor` with foundations, pitched gable roofs, chimneys, porches, faction banners, and night-glowing windows.
  - **Survival & Menial Work Models**: Outdoor Cookhouse & Dining Hearth, Farm Plots with dynamically scaling crops, Wild Forage Groves, Sanitation/Wash Stations + Waste Piles, Barracks & Weapon Racks, Territory Dispute Markers, Articulated Characters with task tools/weapons, 5 Unique Resource Facilities, and the Grand Central Council Rotunda at `(0,0,0)`.
- **100-Year Seasonal Calendar, Town Conquest & End-of-Era Triggers (`src/history.ts`, `src/agents.ts`, `src/diplomacy.ts`, `src/main.ts`)**:
  - 4 seasonal weeks per year (`Spring`, `Summer`, `Autumn`, `Winter`) with fixed-substep fast-forward up to `60x`.
  - Besieging armies fight enemy defenders, raze structures, and topple rival Mayors to conquer towns (or towns collapse under severe famine), dimming fallen borders into ruins.
  - Automatically halts simulation when **only 1 surviving town remains** or **Year 100 completes**, synthesizing an optional live LLM Grand Chronicler epilogue.
- **Interactive Separated-Cards Era Recap (`src/recap.ts`, `src/style.css`)**:
  - Displays a Hero Victory/Century Card, KPI stat cards, interactive category tabs (`Overview`, `Wars & Why`, `Conquests & Disputes`, `Treaties & Booms`, `5 AI Towns Scorecard`), per-town filter chips, live search, separated **War Dossier Cards** explaining *why* each war started (Border Encroachment, Territorial Retaliation, Summit Breakdown, Resource Scarcity, Militarist Expansion), Markdown chronicle export, and 3D battlefield camera peeking.
