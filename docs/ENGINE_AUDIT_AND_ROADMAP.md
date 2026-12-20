# Plurid Engine Audit and Roadmap

Status: **active engineering ledger, re-verified 2026-09-29** (P0 is delivered, P1 mostly, the P4 generator too; the verification chain is `pnpm verify`).

This document records what remains after the June/July modernization. Historical implementation detail belongs in git history; live mechanics belong in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Current assessment

The engine is governable and product-capable. It has a coherent workspace, a live package graph, modern builds, tests, lint, a browser harness, immutable tree work, scoped React rendering, persistence, spatial authoring primitives, a control surface, SSR, and the published kit. The next risk is not basic revival. It is mistaking a green library suite and a 40-plane demo for proof of product-scale correctness, performance, and operability.

The 2026-09-29 production-readiness sweep (four audits and an inventory, every finding reproduced, fixed and tested) is recorded in [`PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md), with the known limitations that remain.

## Completed foundations

- pnpm workspace orchestration and local package linking;
- current TypeScript/React/styled-components/Redux build stack;
- `tsup` across the live engine packages;
- build, test, and lint gates;
- archival/de-globbing of canvas, html, and routes-server surfaces outside the live graph;
- immutable/structurally shared plane-tree mutations and per-plane render scoping;
- state persistence hardening and spawned-plane reload recovery;
- pointer-event navigation in place of HammerJS in the engine;
- viewpoint, links, selection, movement, snapping, undo/redo, minimap, persistence, collaboration, and developer-control seams;
- `@plurid/plurid-kit` published (0.0.0-10, prepared 2026-10-31) and consumed by applications.

## P0: Make the gates mean product quality

### Add an explicit type-check gate

The root build transpiles and emits declarations but is not a complete source type-check. `plurid-react` has a `check` script; GitHub CI runs only build, test, and lint. Add a root `check` contract covering every live package and make it a required CI step.

**Done when:** a deliberately introduced source type error fails local `pnpm check` and CI without relying on a package build side effect.

**Delivered (2026-09):** root `pnpm check` runs every live package's `tsc --noEmit` and is part of `pnpm verify`; a type error in any package fails it without a build.

### Add browser and visual regression coverage

The render harness is interactive but not a standing browser suite. Automate the critical behaviors: mount, orbit/pan/zoom, viewcube, link spawn, selection, group movement, editor input arbitration, viewpoint restore, persistence, collaboration apply/no-echo, minimap navigation, and configurable UI slots.

**Done when:** the suite runs headlessly in CI across at least desktop and mobile-sized viewports, detects blank rendering and geometry regressions, and retains diagnostic screenshots/traces on failure.

**Delivered (2026-09):** `fixtures/render-test/e2e` (Playwright, chromium / firefox / webkit, 174 scenarios on chromium as of 2026-09-29: input, camera, links, selection, history, page presentation, palette, a11y, visual baselines per platform, the route-driven `bus-*` fixtures with `visible` and `changed` expectations); screenshots and traces kept on failure; `docs/HARNESS.md` generated from the flags and fixtures.

### Raise weak package tests

Several utilities and the generator still have sanity-only tests. Coverage output on barrel files is not evidence of behavior. Add tests around package contracts, failure paths, and generated artifacts according to risk.

**Done when:** a broken generator, persistence adapter, route parser, or server lifecycle behavior produces a focused test failure.

**Delivered (2026-09):** measured coverage floors that only move up (react 61/61/69/69, engine 78/85/86/87, data 95/95/85/85 as branches/functions/lines/statements), and every gate of the 2026-09-16 pass recorded with the mutation that made it fail (dechat's `docs/BUGS_2026-09-16.md`).

## P1: Establish and raise the large-space ceiling

### Measure and budget culling

Culling is WIRED (`useCulling`, `state.space.culled.hidden` / `.frozen`, `usePluridPlane().culled` / `.frozen`; see ARCHITECTURE §3.3): a throttled pass after every camera commit, tree change, or eligibility change (the selection, the active / isolated / focused plane, the configuration — 2026-09-06, C05 of the critique). Culled planes keep their React state (hidden, frozen), so what remains is measurement and budgets, not wiring:

The design must decide:

- geometric visibility versus distance-only culling;
- hide, detach, or virtualize semantics for interactive DOM content;
- overscan/hysteresis so planes do not flicker near boundaries;
- active/selected/focused plane exceptions;
- persistence and collaboration behavior for non-rendered planes;
- what `usePluridPlane()` reports as visibility.

**Done when:** parameterized large-space scenarios show a measured improvement, focused/editor state remains correct, and browser regressions cover boundary behavior.

**Delivered (2026-09-10):** the detach tier, `space.culling.detach` (`ENGINE_FEATURE_ROADMAP.md`, Next 1), measured by `e2e/virtualization.spec.ts` on 500 planes (the far corner's DOM with `unmount` at most 40 % of the plain run's, a pan swapping the mounted set, `retain` keeping a counter and a scroll), in the `perf` project on CI.

### Replace the fixed 40-plane stress toggle with a benchmark matrix

Add configurable counts and representative content weights. Measure 40, 100, 500, and 1,000 lightweight planes plus smaller sets with editors/media. Capture frame time, long tasks, React commits, layout/style cost, memory, interaction latency, and recovery after camera movement.

**Done when:** budgets and results are recorded and repeatable enough to reject a regression.

**Partly delivered (2026-09):** `e2e/bench.spec.ts` in the `perf` project on CI, alone on its runner: the orbit on 40 / 100 / 500 planes, the relayout and the spawn on 40 / 100, each held to one commit per frame, no stall and sub-linear scaling (absolute budgets under `BENCH_STRICT=1`); `pnpm bench` prints the table. Not yet: 1,000 planes, editor and media weights, memory, long tasks.

### Control bundle growth

The render harness production chunk is already above the default Vite warning threshold. Separate engine cost from harness/product dependencies, inspect aggregate exports, and define per-package or per-entry budgets before optimization.

**Done when:** bundle reports are generated in CI and changes over an agreed threshold require review.

**Delivered (2026-09-13):** `pnpm size` measures every public package's published ESM, gzipped, against `configurations/size-budgets.json`, and fails CI over budget. Since 2026-09-29 it measures each public ENTRY POINT as an application ships it (the entry and its static chunks, minified, gzipped: the React adapter is 102 KB of a 105 KB budget after the 2026-09-29 sweep, where the sum of every unminified file read 147 KB), and a lazy chunk or another entry (`/testing`) no longer counts against the main one.

## P2: Deepen correctness boundaries

### Route grammar

Route parsing/matching behavior is spread across modules and parametric route coverage was un-skipped and passes (2026-09-13). Consolidate grammar and matching behind one tested contract before adding route features.

**Done when:** literal, parameterized, nested, invalid, and round-trip cases share one conformance suite with no unexplained skip.

**Progress (2026-09-29):** a query starts at the first `?` and a `#hash` is no part of a route; parameters and fragments are matched decoded; plane addresses are canonical (an encoded and a decoded route are one plane); the matcher, the parser and the path helpers no longer throw on malformed input (`IsoMatcher/__tests__/encoding.test.ts`). The single conformance suite is still to write.

### Plane tree

The plane tree is the engine's core domain structure. Continue moving tree transactions, reconciliation, identity, and layout inputs behind explicit interfaces instead of adding behavior to large reducers and link components.

**Done when:** callers express domain operations rather than cloning/mutating internal nodes, invariants are tested centrally, and unrelated branches retain identity.

**Progress (2026-09-29):** root ids stay unique across relayouts (`carryRootPlaneIDs`, `uniqueRootPlaneIDs`), `validateTree` rejects duplicate ids, `reconcileTree` compares every field by value, a malformed view item is skipped, and a removed plane is dropped from the selection, the active plane and the isolation in the reducer itself.

### Lifecycle and readiness

RESOLVED 2026-09-10: the readiness contract — the bus is bridged before `onReady` fires (a layout effect), the router forwards `onReady` / `pubsub` to the matched route's application, and a command published before readiness is reported as dropped in development. Denote's one-tick deferrals can go.

**Done when:** a product can publish initial restore/navigation commands deterministically with no `setTimeout` protocol.

### Server process ownership

Keep signal handlers, start/stop behavior, and still-generation browser lifecycle explicit and embeddable. Optional Puppeteer behavior should fail early with a clear capability error.

**Done when:** multiple server instances can be tested without process-global leakage and still generation has a deterministic dependency check and cleanup path.

**Delivered (2026-09-29):** `start()` resolves once bound and rejects on a bind error, `stop()` drains the requests in flight and resolves when closed (`stopTimeout`), the signal handlers await it, a request can no longer take the process down, and `plurid start` supervises the server (signals passed on, its exit mirrored). Stills check for puppeteer before forking, fork with the parent's environment, and skip a page answered with an error status. `objects/Server/__tests__/hardening.test.tsx` starts and stops real servers in one process.

## P3: Consume the engine in products

### Denote

Map each engine-related workaround to a supported surface: route-exterior pubsub or `onReady`, viewpoint codec/callback, storage adapter, `space.changed`, persistence callbacks, selection/links, and collaboration mutation/apply. Keep note history and owner/local storage in Denote; do not misclassify product data as engine state.

**Done when:** Denote's spatial core loop has browser tests and no undocumented timing/global bridge is required.

### Depict

Use `usePluridPlane()` and consumer-authored media planes. The engine should provide sizing, visibility, focus, selection, and spatial behavior; it should not ship Depict image components.

**Done when:** Depict's primary media workflow runs in the engine without a second plane/rendering model.

### Dechat

Use engine primitives for conversation branches, context, artifacts, navigation, and spatial history only where they are domain-independent. Model providers, token streams, tool calls, messages, privacy, and retention remain Dechat concerns.

**Done when:** Dechat can express its spatial interaction through public engine APIs without the engine depending on an LLM SDK.

## P4: Complete developer experience

### Finish the kit-shaped generator

`generate-plurid-app` still shells out to Create React App and emits webpack/rollup-era dependencies. Replace it with direct generation of a small kit application, validate inputs, make failures non-silent, and test the generated project by installing/building through a fixture strategy appropriate for CI.

**Done when:** a generated app has `plurid.config.ts`, thin entries, no legacy `scripts/` tree, and passes type-check/build/browser smoke.

**Delivered (2026-09-10; the browser smoke 2026-09-29):** the generator emits the kit shape (`FRAMEWORK_PLAN.md`), and `pnpm smoke.pack` generates an application from the packed packages, builds it, starts it, and loads it in Chromium under `plurid start` and `plurid dev`, failing on any error, a hydration mismatch included.

### Clarify package surfaces and compatibility

Avoid source imports from distribution internals, reduce aggregate entry points that drag unnecessary code, document peer compatibility, and automate a release matrix for data/engine/react/server/kit.

**Done when:** public entry points are sufficient for Denote, Depict, and Dechat and an incompatible publish is caught before release.

**Progress (2026-09-29):** every `exports` condition carries its own declarations (`.d.mts` under `import`), `pnpm smoke.pack` compiles every typed entry point of the packed tarballs as a `module: NodeNext` ESM and CommonJS consumer, `pnpm check.modules` checks the declarations per format and the adapter's `'use client'`, and `engines` is `node >=22` across the packages. A release matrix across versions is still to automate.

## P5: Renderer evolution and WebXR

Do not begin by translating DOM components into an unrelated WebGL application. First define a renderer contract around stable plane identity, geometry, content capability, input, selection, and camera state. Measure what the DOM renderer cannot meet. Then prototype WebGL/WebXR as an adapter that shares the engine domain/state model.

Open questions include DOM overlay versus texture rendering, accessibility and text input, focus transfer, content measurement, hit testing, XR controllers/hands, and coexistence between flat browser and immersive modes.

**Done when:** the same product space can use another renderer without forking routes, tree semantics, persistence, collaboration, or product data.

## Package disposition

| Surface | Status |
| --- | --- |
| `plurid-data`, `plurid-engine`, `plurid-pubsub`, `plurid-react`, `plurid-react-server`, `plurid-kit` | Live supported graph |
| themes/functions/icons/UI utilities | Live support packages; test depth should match public use |
| `generate-plurid-app` | Live; emits the kit shape, built, served and hydrated by `pnpm smoke.pack` |
| `fixtures/render-test` and examples | Live verification and learning surfaces |
| `plurid-canvas`, `plurid-html`, `plurid-routes-server` | Source retained but excluded from the live workspace gates |
| browser extension/native/specification prototypes | Experimental or historical unless explicitly promoted through a product/renderer decision |

## Required verification commands

One command, the chain every release runs (`package.json`):

```bash
pnpm verify
# = pnpm build && pnpm check && pnpm test && pnpm lint && pnpm check.modules && pnpm size
#   && pnpm docs.tables.check && pnpm --filter plurid-render-test e2e && pnpm smoke.pack
```

`docs.tables.check` refuses a stale generated table (`SHORTCUTS.md`, `CHANGES.md`, `HARNESS.md`, `LOOKS.md`: `node scripts/generate-tables.mjs` after a data build); `size` holds the bundle budgets; `check.modules` imports every entry point as ESM and as CommonJS and renders `@plurid/plurid-react` through both, which must agree; `smoke.pack` packs and installs the packages as a consumer would and hydrates the generated application in Chromium (a browser for it: CI installs one; `PLURID_CHROMIUM` points at another). The visual baselines are per platform: the linux ones are regenerated in the pinned Playwright container, never on a Mac.
