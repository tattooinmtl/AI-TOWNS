# AI Towns — Specifications & Decisions

## Problem Statement
A browser-based 3D town simulation where AI agents (powered by LLM providers) live, move, and make decisions. Built on Vite + TypeScript + Three.js, deployed on Vercel.

## Phase History
- **Phase 0 (done, Gemini):** Empty Three.js canvas + HUD + `/api/health` endpoint reporting configured provider keys. Dev middleware serves `api/*.ts` through Vite so `vercel dev` isn't required.

## Phase 1 — Town + Agent Sim (current)
- Req 1: Procedural 3D town — ground plane, cross roads, ~12 buildings with varied heights/colors, trees.
- Req 2: Named locations (Cafe, Park, Houses...) exported as waypoints for agent navigation.
- Req 3: 6 wandering agents — capsules + heads, pick a random location, walk there, idle, repeat.
- Req 4: HUD shows phase + agent count; health check still works.
- Constraint: No LLM calls yet — that is Phase 2 (provider abstraction layer).

## Constraints
- Zero new dependencies (three + types only).
- Keep api/ untouched except when wiring providers later.

## Architecture Decisions
| Decision | Rationale | Alternatives Considered |
|----------|-----------|------------------------|
| Straight-line waypoint walking | Town has no interior obstacles; keeps Phase 1 simple | Grid A* pathfinding (later, if fences/props added) |
| Modules: town.ts + agents.ts | main.ts stays orchestration-only | Everything in main.ts |
| Meshes only, no textures | No asset pipeline yet; flat colors match dark HUD aesthetic | Sprite/texture atlases |

## Project Log (Reverse Chronological)
### 2026-12-10 — Phase 1 start
- Decision: town + wandering agents before provider layer
- Files changed: specs_ai-towns.md (new), src/town.ts (new), src/agents.ts (new), src/main.ts, package.json
- Output: walkable town with 6 NPCs

### 2026-12-10 — Initial snapshot
- Phase 0 state committed at 0.1.0 (Gemini's work)

### 2026-12-10 — Phase 1 shipped
- Verified via headless Edge screenshots: town renders, 6 agents navigate to waypoints, /api/health reports providers live
- Note: port 5173 is occupied by the user's other project (SimStations); AI Towns dev runs on 5199
- Version: 0.1.1

## Open Questions
- [ ] Which provider gets used first in Phase 2? (MiniMax looks primary per .env.example)
- [ ] Do agents need interior building access or exterior-only?

## Next Steps
1. Phase 2: LLM provider abstraction (api/llm.ts) + agent "thoughts" in HUD
2. Phase 3: agent-to-agent conversation via chat endpoint
