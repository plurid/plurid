# Plurid Developer-Control Surface

Verified: **2026-09-13** against the current public types and source — the page presentation and its docking/URL knobs, the clipboard, the command palette, camera `roll` and viewpoint `v3`, the bookmarks UI, the detach tier, and the release sweep that removed every deprecated alias (see [`MIGRATION.md`](./MIGRATION.md)). Engine delivery does not imply product adoption; see [`ENGINE_FEATURE_ROADMAP.md`](./ENGINE_FEATURE_ROADMAP.md) for the consumer status.

Plurid is **transparent infrastructure**: it facilitates 3D spatial navigation and arrangement, and otherwise stays out of your way — _you_ decide what the app is for. So every imposed behavior has an opt-out, every engine action a programmatic trigger, every state change an observation seam, and there is one master escape hatch for the things we didn't anticipate.

Powerful, yet minimal: the common 90% is a handful of consistent seams; almost no one needs the escape hatch.

> Everything below is verified by automated tests (`*/__tests__/`) and the render-test harness (`fixtures/render-test`, which exposes each feature behind a default-OFF query param). The harness `App.tsx` is a working reference for every snippet here.
>
> The machinery behind each tier (the store, the bus, the config merge, the render pipeline) is documented in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

- [Tier 0 — the escape hatch (`onReady`)](#tier-0--the-escape-hatch)
- [Tier 1 — declarative control & observe (pubsub)](#tier-1--declarative-control--observe)
- [Tier 2 — opt out the always-on](#tier-2--opt-out-the-always-on)
- [Tier 3 — granular knobs, UI, exports](#tier-3--granular-knobs-ui-exports)
- [Quick reference](#quick-reference)

---

## Tier 0 — the escape hatch

`onReady(api)` fires once after mount with a `PluridApi`. With it you can do **anything** the engine can: read any state, dispatch any action, observe every change.

```tsx
import { PluridApplication, PluridApi } from '@plurid/plurid-react';

let plurid: PluridApi;

<PluridApplication
    view={view}
    planes={planes}
    onReady={(api) => {
        plurid = api;

        // Read synchronously, any time:
        api.getSnapshot(); // the full engine state
        api.getViewpoint(); // the camera as the encoded `v` string

        // The raw Redux store — the deliberate power seam (action creators are exported as
        // `pluridStateModules`; the internal action/state SHAPES are not a stable API):
        api.store.subscribe(() => {
            /* observe every change */
        });
        api.store.dispatch({ type: 'space/setSelection', payload: ['/notes/intro'] });
    }}
/>;
```

`PluridApi = { store, pubsub, getSnapshot(): PluridState, getViewpoint(options?): string, inspect(): PluridInspection }`. Prefer the stable pubsub topics + getters below; reach for `store` only when a seam doesn't expose what you need.

---

### Readiness, registrars and the mount lifecycle (2026-09-06)

- **`onReady` means ready.** The bus bridge is installed in a layout effect, before the application's
  `componentDidMount` fires `onReady`, so a command published synchronously from `onReady` executes
  (`api.pubsub.publish({ topic: 'space.rotateXTo', … })` in the callback rotates at once). `onReady` fires once
  per instance, StrictMode replay included.
- **StrictMode-safe.** The store subscription (persistence), `onViewpointChange` and the `pagehide` /
  `visibilitychange` flush listeners are owned by the mount: React's development replay (mount → unmount →
  mount) re-subscribes them, and a real unmount flushes a pending persistence write once.
- **One registrar per application.** Every `PluridApplication` owns its plane registrar (client and server);
  two applications registering the same route keep their own components. Planes a host registers globally
  (`registerPlanes(planes)` without a registrar) stay readable through the application's registrar as a
  fallback; pass `planesRegistrar` to share one deliberately.

THE ROUTE-DRIVEN MODE: `PluridRouterBrowser` takes `onReady` and `pubsub` too — the application it renders for the matched route fires the router's `onReady` with its api (again for the next route's application, a new one) and uses the router's bus, so a host inside a route has the same contract as a direct embed. A command published BEFORE readiness (or after an unmount) reaches no subscriber: the BUS warns once per topic in development (`[plurid] 'space.frame' was published with no subscriber and dropped…`) unless its `onDrop` option says otherwise — a function reports instead, `null` silences. The engine's own emit topics (`PLURID_PUBSUB_EMITTED_TOPICS`: `space.changed`, the collaboration mutation) are never reported. No buffering: a command is executed when it is published or not at all.

## Tier 0.5 — the imperative handle (`ref`)

`PluridApplication` takes a `ref`: a `PluridApplicationHandle` — the `onReady` api plus TYPED commands, for the host's own code (a command palette, a sidebar) without threading the api around.

```tsx
const plurid = useRef<PluridApplicationHandle>(null);
<PluridApplication ref={plurid} … />

plurid.current?.camera.frame({ planeID });               // tween; { animate: false } jumps
plurid.current?.camera.moveBy({ yaw: 15 });              // one delta
plurid.current?.camera.bookmark('desk', 'save');         // 'go' | 'save' | 'remove'
plurid.current?.selection.set([a, b]); .align('left'); .distribute('x'); .duplicate();
plurid.current?.history.undo(); .get().canRedo;
plurid.current?.history.transaction(() => { … });        // several changes, one undo step
plurid.current?.tree.spawn('/detail', parentPlaneID);    // a child plane with a bridge
plurid.current?.tree.setView(['/a', '/b']);              // relayout (animated), children kept
plurid.current?.tree.set(savedTree);                     // replace the whole tree, exactly (one undo step)
plurid.current?.tree.close(planeID); .open(planeID); .remove(planeID);
plurid.current?.persist.flush();                         // write a pending save now, as pagehide does
plurid.current?.focus();                                 // keyboard shortcuts apply
plurid.current?.camera.anchor({ path: '/report' });      // a camera named by a plane; answers where it went
plurid.current?.tour.play(tour, { onStep, onMissing });  // a tour of anchored stops (below)
await plurid.current?.whenAtRest();                      // the camera still, no relayout gliding
plurid.current?.planes.pin(planeID);                     // lift a plane onto the screen, above the space (below)
await plurid.current?.planes.place(planeID);             // and put it back where its frame is
plurid.current?.planes.stack([a, b, c]); .unstack('stack-1'); // planes one behind another, and back
plurid.current?.planes.occluded();                       // the planes faded in front of the plane the camera rests on
```

## Hooks — for anything rendered under the application

Plane content, a render-slot, a custom overlay: the hooks read the ENCLOSING application's engine (never the host's own Redux) and are typed end to end.

```tsx
import { useCamera, useSelection, usePluridHistory, usePluridPubSub, usePluridApi, usePluridPlane } from '@plurid/plurid-react';

const camera = useCamera();          // camera (per frame!), motion, viewpoint, bookmarks, moveBy/moveTo/frame/fit/reset/home/preset/bookmark
const selection = useSelection();    // selected, activePlaneID, isSelected, select/toggle/add/clear/selectAll/invert/align/distribute/duplicate
const history = usePluridHistory();  // canUndo/canRedo/depths, undo/redo, begin/end (one entry for a batch)
usePluridPubSub('space.changed', ({ kind, value }) => …); // one typed topic, the latest callback always called
const api = usePluridApi();          // the `onReady` api, stable
const plane = usePluridPlane();      // inside plane content — see below
```

`usePluridPlane()` is the primary plane API (the `plurid` prop stays as the registrar-level contract). Its lens
holds the plane's identity — `planeID`, `route` (the REGISTERED pattern, `/imagene/:id`), `parameters`
(`{ id: '42' }`), `query`, `fragments` (the REQUESTED route's, as the `plurid` prop's: until 2026-10-20 the
hook gave the registered route's), `parentPlaneID` — the application's `pubsub`, the live state
(`active`, `selected`, `scrollSelected`, `isolation`, `shown`, `culled`, `frozen`, `detached`, `scale`, `viewSize`,
`location`, `width`, `height`, `sizeMode`, `presentation`, `docked`, `aside`) and five commands: `close(options?)`
(hide this plane; when it is the one in view the camera returns to its parent), `navigateToParent()`, `frame()`,
`dock()`, `reveal()`. A plane closes itself with `plane.close()` — no publish pair needed.

`useCamera().camera` changes on every orbit frame — a component using it re-renders per frame (fine for a HUD; use `onViewpointChange` for anything debounced).

## Tier 1 — declarative control & observe

The instance **pubsub** bus (the same one `onReady` hands back) is the stable, decoupled control + observe surface.

**TOTAL CONTROL (2026-09-13).** The bus reaches everything the engine's own chrome, keyboard and
imperative handle reach — 82 topics (80 commands and the 2 the engine emits), and **every command has a subscriber** (a test asserts it, so a
typed-but-inert topic cannot ship; eleven of them were exactly that until this release). Three layers, by
how much you want to say:

```tsx
// 1. BY NAME — any PRESSED command of PLURID_SHORTCUTS, including every command the engine grows later
//    (the held keys, `grabHold` and the fly keys, answer `unknown`; `transformNudge` and `focusRootIndex`
//    answer `needsKey`: the key they read is their argument)
plurid.pubsub.publish({ topic: 'space.command', data: { id: 'fitToView' } });
plurid.pubsub.publish({ topic: 'space.command', data: { id: 'palette' } });

// 2. THE NICETY — one step of what a key press gives a reader; `value` overrides the step
plurid.pubsub.publish({ topic: 'space.rotateLeft' });
plurid.pubsub.publish({ topic: 'space.scaleUp', data: { value: 0.25 } });

// 3. THE PRIMITIVE — a vector, animated or not
plurid.pubsub.publish({ topic: 'space.cameraDelta', data: { yaw: 15, pitch: -5, animate: true } });
```

The arrangement is as reachable as the camera: `space.spawnPlane` (open a plane as a child, the way a
link does), `space.movePlanes`, `space.resizePlane`, `space.setPlaneShow`, `space.snap`,
`space.selectInRect` (the marquee, programmatically), `space.navigateDirection`, and the chrome's own
switches `space.grab` / `space.palette` / `space.shortcutsOverlay` / `space.focus` (each toggles when
`on` is omitted, as the key does).

What each does to the arrangement, exactly (2026-09-17): `space.spawnPlane { route, parentPlaneID,
link?, linkCoordinates?, bridgeLength?, bridgeKind?, framing?, token? }` opens the route as a child at
the parent's right edge (a `link` selector is measured as a `PluridLink` measures itself), frames
parent and child together (`framing: 'pair'`, the default), and OPENS a route already open rather
than putting it away. `space.movePlanes { planeIDs?, deltaX, deltaY, deltaZ?, frame: 'world' |
'plane', pinned }` moves the planes named (else the selection), leaves the selection alone, pins
only with `pinned: true`, and with `frame: 'plane'` moves along each plane's own axes; a move that
pins is one history step. `space.pinPlane { planeID, pinned? }` pins a plane where it is or gives it
back to the layout. `space.describe { token }` answers on `space.changed` kind `describe` with the
inspection `api.inspect()` gives, for a host that holds no api; `space.blur` takes the keyboard off
the space and kind `focus` reports it; `space.command { id }` runs a shortcut by id, ignores
`shortcuts.disabled` (a key taken from the reader, not from the host) and answers kind `command`
`{ id, ran, reason }` (`declined` when the command had nothing to act on: no plane in focus, nothing
selected, nothing to undo). `space.setTree` (and `handle.tree.set`, the same path) sets the tree
exactly, its pins and placements over the live ones, and makes the view agree with its roots; it and
`view.setPlanes` validate what they are given (a view entry is a route or `{ plane: route }`): a malformed message leaves the view or the tree as it
was and warns, naming the first bad node, rather than throwing inside a render.
`view.removePlane { planeID }` takes a SPAWNED plane too (by its id, or every plane at a route), with its subtree; a root removed by its id leaves the view too, unless another root stands for its route (it left the tree only, and the next relayout brought it back; 2026-10-20); an empty `planeID` names no plane. An undo or redo moves the view with the roots it takes away or brings back.
`space.isolatePlane { planeID: null }` (or `''`) clears the isolation; `space.translateXTo` / `YTo` /
`ZTo` `{ value }` set the pan along one axis. `space.frame { planeIDs, yaw? }` frames a set of planes
from a yaw (`'best'` by default: the yaw that reads every plane widest), `{ selection: true, yaw }` the
selection; `space.navigateToPlane { planeID, framing: 'pair' }` frames a plane with its parent (an
explicit frame of one plane faces it). A `token` is answered exactly: the same path (a query or a
fragment aside), and by a plane put away and shown again too. See `MIGRATION.md`.

#### Which plane did that become?

`view.addPlane` and `space.spawnPlane` take an optional **`token`**. The engine answers on
`space.changed` with kind `plane` once the plane is in the tree:

```tsx
plurid.pubsub.subscribe({
    topic: PLURID_PUBSUB_TOPIC.CHANGED,
    callback: ({ kind, value }) => {
        if (kind !== 'plane') return;
        // { token, planeID, route, parameters, parentPlaneID }
        remember(value.token, value.planeID, value.parameters.threadID);
    },
});

plurid.pubsub.publish({
    topic: PLURID_PUBSUB_TOPIC.VIEW_ADD_PLANE,
    data: { planeID: '/thread/abc', token: 'open-abc' },
});
```

No delay to guess and no DOM to query — and two planes of one route are distinguishable, which
`querySelector('[data-plurid-plane*=…]')` never was: it returns the first match, so opening a route
that is already open addressed the plane that was already there. A command without a token publishes
nothing.

`parameters` is the route's own, parsed (`/thread/:threadID` → `{ threadID }`). For a plane you
already have an id for, `planeParameters(tree, planeID)` gives the same thing from any `tree`
observation, so nothing ever has to parse an engine plane id with a regex.

### Control — tell the engine to do something

```tsx
import { PLURID_PUBSUB_TOPIC } from '@plurid/plurid-react';

plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.FIT_TO_VIEW }); // frame all planes
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.RESET_TRANSFORM }); // camera → identity
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.UNDO }); // spatial undo
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.REDO });
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SET_TREE, data: { tree } });
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SET_VIEWPOINT, data: { viewpoint: 'v…', animate: true } }); // v1, v2 or v3
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_FRAME, data: { planeID } });   // or { selection: true }, or {} for everything
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_FRAME, data: { planeIDs, yaw: 'best' } }); // these planes, from the yaw where the narrowest reads widest
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_CAMERA_DELTA, data: {          // one camera mutation
    yaw: 15, pan: { x: 40, y: 0 }, zoom: { factor: 1.2, anchor: { x: 300, y: 200 } },
    animate: true,                                                                     // tween to the result
} });
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_HOME });                       // the home viewpoint
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_SET_HOME });                   // make the current camera home ({ viewpoint } to set one)
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_PRESET, data: { name: 'overview' } });
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_BOOKMARK, data: { name: 'desk', action: 'save' } }); // then { name: 'desk' } to go, 'remove' to drop
// Every one of these is an interruptible tween (`navigation.motion`); pass `animate: false` to jump,
// `duration` (ms) and `easing` to shape it (`PluridPubSubMotion`, 2026-10-30).
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_ALIGN, data: { edge: 'left' } });        // …'right' | 'top' | 'bottom' | 'centerX' | 'centerY'
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_DISTRIBUTE, data: { axis: 'x' } });    // equal gaps (3+ selected)
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_DUPLICATE, data: { offset: 40 } });   // copies of the selected roots
plurid.pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.SPACE_SELECT_ALL });                        // and SPACE_INVERT_SELECTION
// plus the prior link / selection / collaboration topics.
```

Every topic is TYPED: `publish({ topic: 'space.frame', data: … })` and `subscribe({ topic: 'space.changed', callback: ({ kind, value }) => … })` narrow `data` per topic through `PluridPubSubPayloads` (derived from the message union, so it cannot drift); a wrong payload is a compile error.

### Observe — react to engine state changes

One channel, `space.changed`, fires `{ kind, value }` whenever a watched slice changes — subscribe once instead of diffing snapshots. Camera/viewpoint is intentionally **not** here (it changes per orbit frame; use the debounced `onViewpointChange` callback for that).

```tsx
plurid.pubsub.subscribe({
    topic: PLURID_PUBSUB_TOPIC.CHANGED, // 'space.changed'
    callback: ({ kind, value }) => {
        // kind: 'selection' | 'tree' | 'links' | 'activePlane' | 'isolate' | 'layoutResolved'
        //     | 'loading' | 'history' | 'motion' | 'bookmarks' | 'docked' | 'culling'
        //     | 'plane' | 'refused' | 'planeError' | 'describe' | 'command' | 'focus' | 'tour'
        //     | 'pinned' | 'stacks' | 'occluded'
        // every kind, with its value, in docs/CHANGES.md (generated from PLURID_CHANGE_KINDS)
        if (kind === 'selection') highlightInSidebar(value);
    },
});

// Camera, debounced — for share links / your own storage, without the engine ever touching the URL:
<PluridApplication … onViewpointChange={(v) => saveShareLink(v)} />
```

- **Every message says which application sent it**: `{ kind, value, application }`, the application's `id` (a route's `route:<value>`, a multispace route's `route:<value>#<space>`, else `default`). The applications of a route share the router's bus; tell them apart by it.
- **Every token is answered (2026-09-29).** `view.addPlane` / `space.spawnPlane` with a `token` get kind `plane` once the plane exists — at once when the route was already open there (the spawn goes to it and changes no tree, so it used to go unanswered) — or kind `refused` `{ token, route, reason }` when no plane will come: `unregistered` (no plane at the route) or `noParent` (the parent is not in the space). The answer goes on the bus that asked.
- **A plane that throws is contained** (`planeRenderError`, on by default): its error card shows with a retry, the rest of the space goes on, and kind `planeError` `{ planeID, route, message }` tells the host (a logger, an error reporter).
- **Commands read the store, not the last render.** Two commands published in one tick act in order (two `view.addPlane`s both land; a `space.command` after a `space.setSelection` sees the selection). A camera command that is not a tween (`space.cameraDelta` without `animate`, the nudges, the legacy `…With` / `…To`, `space.transform`) stops a running tween first. A command without its payload does nothing and says so in development.

---

### Development warnings

In development the engine warns ONCE per page about the mistakes it can see: a `planes` array rebuilt on every render (memoize it), a `view` route with no registered plane, a container with a width but no height, a `space.perspective` outside 500–5000; since 2026-09-29 also a flat key in the nested `configuration` (`{ chrome: 'none' }` belongs in `definePluridConfiguration`), an unknown key, a look / chrome mode / presentation that is not one, a `view` that is not an array (read as one), `storageAdapter` / `onPersistContent` / `onRestoreContent` without `useLocalStorage`, a `PluridLink` to a route no plane is registered at, a command payload with a renamed field, two mounted applications with one `id`, and the deprecated `planeNotFound`. A hook of the engine called outside an application throws an error that says so (react-redux's own sent hosts looking for a `<Provider>`). The checks read `process.env.NODE_ENV` as a bundler replaces it, so a Vite or webpack build is development in `dev` and silent in production. A subscriber that throws is reported with its topic in development (`console.error`), and the other subscribers still run. `{ extend: { development: { warnings: false } } }` mutes them; production never prints.

### Diagnostics (`api.inspect()`, `development.inspector`, the debuggers)

`api.inspect()` (the `onReady` api, the `ref` handle, `usePluridApi()`) returns ONE plain snapshot of what the engine is doing: the camera, the motion, the pointer gesture in flight (its intent), the view, the counts (dispatches, renders, shown / mounted / hidden / frozen / detached planes), every shown plane — its id, parent, source, route, box, size mode, pin, spawning link, culling tier and render count — and the links. Safe to serialize, never a live reference.

`development.inspector` (default `false`; there is no flat key) turns the counters on: the per-plane RENDER counts (an effect after each commit) and the DISPATCH count are kept only while it — or a debugger — is on; the gesture and everything else are always there.

The two debuggers are loaded lazily (`React.lazy` behind their flags, so a bundle that never sets them never loads their code) and never render on the server. `development.spaceDebugger` is the HUD: fps, dispatch/s, renders/s, the gesture, the planes live / hidden / frozen / detached, the camera. `development.planeDebugger` is the per-plane readout: id, route, placement, size, depth, culling, parent, renders, pin. The `renderDebugger` slot receives the inspection (`api.inspect()`'s shape) in place of the HUD.

`pnpm bench` runs the harness's scripted scenarios (`orbit` + pan + zoom, `relayout`, `spawn`; `?bench=1&benchScenario=`) and prints one table — the repeatable performance numbers next to the counters.

## Tier 2 — opt out the always-on

### Undo

EVERY STEP HAS A NAME. An entry's label is derived from what the change did, never authored
(`describeArrangementChange`): "closed /geometry/detail", "moved 3 planes", "linked two planes",
"arranged 2 planes (closed)". `space.history` carries them — `past` (oldest first) and `future`
(nearest first), each `{ label, at }` — so a scrubber is a list, and `handle.history.goTo(index)` /
`usePluridHistory().goTo(index)` / `space.historyGoTo { index }` jumps several steps as ONE restore
(negative undoes, positive redoes, clamped to what exists). The engine's own list is the toolbar's
History drawer (undo · redo · the steps, the present marked).

A peer's applied change (`space.applyRemoteMutation`) REBASES the local undo/redo stacks (2026-09-10; the
interim rule of 2026-09-06 cleared them): every snapshot is replayed over the peer's arrangement —
`apply(remote, diff(before, snapshot))` — so undo restores YOUR change on the planes it touched (shown /
hidden, a pin, a hand-set size, a link) and keeps the peer's work everywhere else; a plane the peer removed
stays removed; a snapshot with nothing local left is dropped, and `canUndo` follows. Not operational
transformation: a local drag and a peer's drag of the SAME plane resolve to the local intent on undo.


History is on by default. Drop the middleware entirely (no per-action cost, no snapshot memory) when you own undo or never mutate the arrangement — `space.undo` / `space.redo` then become no-ops.

```tsx
definePluridConfiguration({ undo: false });
```

### Storage adapter

Redirect **all** persistence (the versioned space snapshot _and_ your `onPersistContent` blob) to any key→string backend — sessionStorage, in-memory, a namespaced/encrypted wrapper, a memory-mirrored IndexedDB. The engine keeps owning serialization/versioning; the adapter just owns where bytes land. Orthogonal to `useLocalStorage` (which still gates _whether_ persistence runs).

```tsx
import { PluridStorageAdapter } from '@plurid/plurid-react';

const sessionAdapter: PluridStorageAdapter = {
    getItem: (k) => sessionStorage.getItem(k),
    setItem: (k, v) => sessionStorage.setItem(k, v),  // may return a Promise; writes are fire-and-forget
    removeItem: (k) => sessionStorage.removeItem(k),
};

<PluridApplication … useLocalStorage storageAdapter={sessionAdapter} />
```

> `getItem` is read **synchronously** to seed the first render, so a purely-async backend (raw IndexedDB) can't hydrate camera/tree on first paint — mirror it to memory, or restore asynchronously via the `onReady` store.

### Timings

```tsx
definePluridConfiguration({
    timings: {
        persistDebounce: 300, // ms before a settled state is persisted
        viewpointChangeDebounce: 250, // ms before onViewpointChange fires
    },
});
```

### Camera navigation (`space.navigation`) and the viewpoint encoding

```tsx
definePluridConfiguration({
    center: true,                   // on a fresh space, pan once so the first root sits at the view center
    perspective: 1600,              // the CSS lens (px); the camera reads it
    navigation: {
        pitchLimit: 89,             // the orbit never flips past vertical
        rollLimit: undefined,       // how far the horizon may tilt; unset = free, 0 = never
        zoomMin: 0.1, zoomMax: 4,   // scale range
        dollyLimitFraction: 0.6,    // the pivot stops this fraction of `perspective` from the eye
        orbitPivot: 'cursor',       // 'cursor' | 'selection' | 'view' — what an orbit rotates about
        onClose: 'parent',          // 'parent' | 'stay' — where the camera goes when the plane IN VIEW closes
        childFraming: 'pair',       // 'pair' | 'plane' — what a spawn or a link frames (below)
        framing: { fill: 0.85 },    // how close a framing comes: `fill` of the view, `maxScale` its zoom ceiling (below)
        fitYaw: 'best',             // 'best' | 'front' — the yaw a fit turns to (below)
        motion: { duration: 380, easing: 'out-cubic', reducedMotion: 'respect' },
        home: 'v2|…',               // the Home viewpoint (default: the initial camera)
        presets: { overview: '0,0,0,0,0,0.5' },
    },
    viewpointURLVersion: 2,         // write full-camera (pivot + pan) viewpoints; v1 stays the default
});

api.getViewpoint();                 // v1 `rX,rY,tX,tY,tZ,s` (unless configured otherwise)
api.getViewpoint({ version: 2 });   // `v2|yaw|pitch|scale|pivot…|offset…|perspective`
api.getViewpoint({ version: 3 });   // `v3|yaw|pitch|roll|scale|…` — the same, with the horizon's tilt
```

**FRAMING** (2026-09-16/18). A spawned child stands at 90.1° to its parent (the bridge geometry,
below), so framed face-on it leaves its parent edge-on, and framed from the front it is itself a line.
`childFraming: 'pair'` (the default) frames the child AND its parent from the yaw between them (−45.05°
for a 90.1° child, each at 0.706 of its width) on every spawn and link landing; `'plane'` frames the
child alone, face-on. An EXPLICIT frame of one plane (`space.navigateToPlane`, Alt+F, Alt+B, Enter on a
plane's anchor) faces it either way. `framing.fill` is the fraction of the view the framed content takes;
`framing.maxScale` caps the zoom. Unset, a plane, a pair and a set are never drawn larger than they are
(`1`) and a fit may magnify a small space up to `zoomMax`: raise both where a small reading card should
come closer on a wide screen (`{ fill: 0.94, maxScale: 2.4 }`). `fitYaw: 'best'` turns a fit
(`space.fitToView`, the rail's fit, `0`) to the yaw that maximises the narrowest plane's projected width and
frames every plane by its real corners; a space of roots alone still fits from the front, and
`'front'` always does.

The camera itself is `api.getSnapshot().space.camera` (`CameraState`: `yaw`, `pitch`, `roll`, `scale`, `pivot`, `offset`, `perspective`); the legacy `rotationX/Y`, `translationX/Y/Z`, `scale` are derived on read (`toLegacy`, `pluridSelectors.space.getRotationX` …); the state holds `camera` only. `encodeCameraViewpoint` / `decodeCameraViewpoint` are exported next to the v1 `encodeViewpoint` / `decodeViewpoint`.

**THE HORIZON (`roll`)** is the camera's third angle, about the axis it looks along: it turns the picture, not the world (`Rz · Rx · Ry`, applied first in camera space). It is 0 in EVERY framing the engine computes — a dock, a fit, a frame, home, a preset, a viewcube face — so the ordinary space is a turntable and stays one, and pressing `0` is always the way back to level. Two things tilt it: the fly keys `Z` / `C` in first person (`gestures.flyRollSpeed`, degrees per frame, default `1.5`), and a host's own `space.cameraDelta` (`{ roll }`, `{ look: { roll } }`, `{ absolute: { roll } }`). `navigation.rollLimit` holds it near level, `0` forbids it. A docked page is never tilted: `docked` requires a level horizon, so a roll reveals the space like any other move off the pose.

The viewcube leans with the horizon (it is the one cue that says which way is up while flying); the minimap does not, because it is a map of the WORLD and the tilt belongs to the picture. The legacy six scalars have no third angle, so a rolled camera's `rotationX/Y` are its unrolled shadow — the rendered `transform` carries the tilt, and nothing reads the scalars back to move the camera.

---

## Tier 3 — granular knobs, UI, exports

### Gestures (`space.gestures`) — read live, retune any time

The default mapping (planes are pages: content interaction always wins over a plane unless grab mode is on):

| Input | On empty space | Over a plane |
| --- | --- | --- |
| Left drag | orbit (about the point under the cursor) | the page's (text selection, drag-scroll); orbit in grab mode (G arms ONE grab, the release ends it; hold Space to grab repeatedly) — and never a selection: a press the engine takes, on empty space or on content, is the space's |
| Right drag | pan (the context menu is suppressed for the press) | the page's context menu; pan in grab mode |
| Middle drag | pan | pan |
| Shift + left drag | pan | native range selection on content; pan on title chrome or in grab mode |
| Shift / Ctrl / Meta + click | marquee modifiers on empty space | toggle from title chrome; content keeps native behavior |
| Alt + left drag | dolly | dolly (grab mode) |
| Wheel | zoom at the cursor | zoom, unless the content under the cursor can scroll (then it scrolls); under `wheel: 'plane'` a plane keeps its wheel whatever it can do; a trackpad pinch always zooms; Cmd + wheel and Ctrl + a mouse notch are the browser's |
| Two-finger trackpad scroll | pan (`trackpadScroll`) | the page scrolls |

A wheel event is a mouse notch when it reports lines or pages, a whole multiple of 20 px from 40 px
up outside a trackpad's stream, or fractional pixels with whole notches in the legacy `wheelDeltaY`
(a mouse wheel on macOS, 4 px for a slow notch). That last kind zooms one `wheelZoomStep` a notch,
whatever its pixels. Every other event is a trackpad's.
| Pinch (trackpad or touch) | zoom at the fingers | zoom at the fingers |
| One finger (touch) | orbit (`touchOne`) | the page scrolls |
| Two fingers (touch) | pinch zoom + pan | pinch zoom + pan |
| Double click / tap | frame everything | frame that plane from its controls bar (a double-click on its content is the page's) |

Every input of a frame is coalesced into one camera commit; a release with velocity flings (orbit and pan) with a time-based, frame-rate-independent decay; any input stops a fling or a tween.

```tsx
definePluridConfiguration({
    gestures: {
        rotateSensitivity: 0.22, // deg/px   (translate/scale/pinch/flyLook sensitivities too)
        dragThreshold: 4, // px before a press becomes a drag (vs a click)
        momentumDecay: 0.92, // per 60 Hz frame; applied per real frame duration
        momentum: { orbit: true, pan: true, zoom: false },
        disableMomentum: false, // true = release stops dead
        wheel: 'scroll-first', // 'zoom' | 'scroll-first' | 'plane' | 'click-to-scroll' | 'disabled'
        dragHandle: 'chrome',  // 'chrome' (the controls bar, or [data-plurid-drag-handle]) | 'plane'
        selection: { target: 'chrome', modifiers: ['shift', 'ctrl', 'meta'] }, // target: 'chrome' | 'plane' | 'none'
        wheelZoomStep: 1.1, // zoom factor per mouse notch
        trackpadPinchSensitivity: 0.006, // zoom exponent per px of a trackpad pinch (≈ ×3 over a whole pinch)
        wheelSmoothing: 0.6, // fraction of the remaining wheel motion released per 60 Hz frame (≈ 90 % in 40 ms); 1 = raw
        trackpadScroll: 'pan', // 'pan' | 'zoom' | 'orbit' | 'disabled'
        touchOne: 'orbit', // 'orbit' | 'pan' | 'disabled' — one finger on empty space
        touchTwist: false, // two-finger twist rotates the yaw
        doubleClickFrame: true, // empty space frames everything, a plane's controls bar frames it; plane content is the page's
        flySpeed: 9, // fly-mode speed, px per 60 Hz frame (time-based)
        flySprintMultiplier: 2.5, // Shift while flying

        // (⌘/Ctrl is the SELECTION modifier: ⌘-click on title chrome toggles a plane, ⌘-drag on empty space is the
        // marquee — Shift adds, Alt subtracts; a plain drag on a selected plane's HANDLE moves the selection.)

        // Gamepad (opt-in): sticks pan / orbit (fly / look in first person), triggers zoom (dolly),
        // A fits, Y goes home, B undoes. Frame-rate independent.
        gamepad: { enabled: true, deadZone: 0.15, curve: 2, panSpeed: 14, orbitSpeed: 2.4, zoomSpeed: 1.02 },

        // Remap what each pointer input does in the default mode. Only consulted when set.
        buttonMap: {
            left: 'orbit', // 'orbit' | 'pan' | 'zoom' | 'dolly' | 'disabled' — orbit everywhere, no grab mode needed
            middle: 'pan',
            right: 'menu', // … | 'menu' — give the right button back to the page entirely
            wheel: 'disabled', // 'zoom' | 'disabled' — leave the wheel to the page
            touchOne: 'pan',
        },
    },
});
```

### Click to scroll a plane

```tsx
const configuration = {
    space: { gestures: { wheel: 'click-to-scroll' } },
};
```

This opt-in policy keeps ordinary wheel and trackpad navigation moving over hovered planes.
A primary click on content or its header gives one plane its wheel; the same click still activates
its file, link or control. Enter on the plane's keyboard focus anchor also activates it. A background
click or Escape releases it. Docked pages receive their wheel immediately. Pinch, Shift/Alt modifiers,
grab and explicit Rotate/Translate/Scale modes still navigate the space.

Content that zooms itself, such as a map, an image or a 3D model, marks its element
`data-plurid-pinch`. A trackpad pinch over it then goes to the content while its plane has the wheel,
as a scroll does, and is contained when the content leaves it alone. Over a plane without the wheel,
and under Shift/Alt, grab and the explicit modes, the pinch still zooms the space.

```tsx
<canvas data-plurid-pinch onWheel={zoomModel} />
```

Routing happens in capture before native preview/canvas/terminal handlers. An active plane's wheel
reaches those handlers and native scrollers, and stays out of the camera at scroll boundaries or
when nothing scrolls. A gesture keeps its starting owner through its momentum tail (300 ms idle
ends the gesture): camera input keeps navigating across planes; a content gesture leaving its plane
is consumed for the remainder. A click, navigation override, policy change or plane removal resets
that ownership.

`usePluridPlane().scrollSelected`, the plane chrome context's `scrollSelected`, and
`[data-plurid-scroll-selected="true"]` expose the active scroll surface for custom chrome. This is
ephemeral UI state, separate from hover and spatial multi-selection; it does not enter saved
arrangements or undo history. Overlays and previews rendered outside the application View retain
their own input. Set `wheel: 'plane'` to return to hover-owned scrolling; the default remains
`scroll-first` for other applications.

### Shortcuts (`space.shortcuts`) — disable / remap / extend

```tsx
definePluridConfiguration({
    shortcuts: {
        disabled: ['modeRotation'], // drop one — or `true` to release the WHOLE keyboard
        keymap: { modeScale: 'KeyP' }, // remap a shortcut's event.code (single-key shortcuts)
        onUnhandledKey: (e) => myPalette(e), // every keydown the engine didn't consume → yours
    },
});
```

`PluridShortcutID` = `grabMode · grabHold · exitGrabMode · exitTransformMode · dock · fitToView · home · navigateLeft · navigateRight · navigateUp · navigateDown · frameActive · selectAll · invertSelection · duplicateSelection · frameSelection · undo · redo · clearSelection · toggleFirstPerson · flyForward · flyBack · flyLeft · flyRight · flyUp · flyDown · flySprint · rollLeft · rollRight · modeRotation · modeTranslation · modeScale · transformNudge · focusPlane · focusParent · isolatePlane · refreshPlane · closePlane · openClosedPlane · focusPreviousRoot · focusNextRoot · cycleRoot · focusRootIndex · copy · cut · paste · help · palette` (the table with its keys: docs/SHORTCUTS.md, generated).

### The command palette (⌘/Ctrl+K)

One list over the space: every command that applies right now (the shortcut table through the same `when` gate and the same `keymap` / `disabled` the keys use), the space's bookmarks and the configured presets, and every shown plane. Typing filters it, the arrows walk it, Enter runs the row, Escape closes it. A row runs the SAME code its key press runs — `runShortcut(id, { dispatch, state, pubsub })`, exported from `@plurid/plurid-react` — so a command never has a second implementation; the two commands whose key IS the argument (the arrow nudge, Alt+digit) are not rows.

`elements.palette.show: false` (flat `palette`) drops the engine's palette but keeps the shortcut, so a host's own list can read `ui.paletteVisible` and open on the same key; `renderPalette` replaces it with that list; `chrome: 'none'` drops the engine's palette, and a `renderPalette` slot still renders (a given slot renders whatever the mode). The rows are read when the palette opens (a list that moves while it is read is unusable).

The full table, generated from the data: [`SHORTCUTS.md`](./SHORTCUTS.md). The bindings are ONE data table (`PLURID_SHORTCUTS` in plurid-data): the keyboard dispatcher, the `?` help overlay and the toolbar's shortcuts drawer are all generated from it with your `keymap`/`disabled` applied, so they cannot drift. Hold-keys (Space = grab, the fly keys) are part of the same system. Typing into any field, editor or ARIA textbox never triggers a shortcut or a gesture.

### The bookmarks, the presets and home — the NAMED VIEWPOINTS

A saved camera reaches the space from three places: the bookmarks a reader saves (`space.bookmarks`, persisted with the space), the presets a host configures (`space.navigation.presets`, read-only) and the one home viewpoint. They are ONE list — `PluridNamedViewpoint { id, source, name, label, viewpoint, camera, editable }` — and everything that shows them reads it (`namedViewpoints(state)`, exported through `internals`), so a row can never drift from the command it runs (`goViewpoint(entry)`, the same one the key press and the topic dispatch).

The toolbar's **Bookmarks drawer** is that list: a field to name the view you are on and a save (an existing name says `update`), then a row per viewpoint with A PICTURE OF WHAT IT FRAMES — the minimap's projection of the LIVE tree with the saved camera's footprint over it (the view's four corners at the depth it looks at) and a mark on its look-at point. Computed, never rasterised: a thumbnail is right after any relayout, spawn or resize, and costs no canvas, no image and no screenshot. A click travels there; the pencil renames in place (Enter commits, Escape abandons) and the row KEEPS ITS POSITION; the cross removes. Presets and home cannot be edited, only visited — home's own button re-points it at the view you are on.

```tsx
const { bookmarks, presets, home, save, go, remove, rename, setHome } = usePluridBookmarks();
save('the whole board');                       // the current camera, under a name
go({ source: 'bookmark', name: 'the whole board' });   // or { source: 'preset' | 'home' }
rename('the whole board', 'the board');        // keeps its place in the list
plurid.current?.bookmarks.get();               // the same list from the imperative handle
```

Through the bus: `space.bookmark { name, action: 'go' | 'save' | 'remove' | 'rename', to?, animate? }`, `space.setHome`, `space.home`, `space.preset`. `space.changed` kind `bookmarks` carries the record after every edit.

### Tours and anchors

A **tour** (2026-10-30) is a sequence of stops, each a camera named by a plane, an **anchor**, so a
stop finds its plane wherever the plane is when the stop is reached. The engine owns the anchors,
the sequence, the timing and the readiness; the host owns what a stop shows (a caption, a file, a
region) and the bar the reader steers it with. The engine draws no tour UI.

```tsx
const anchor = { path: '/files/report', pose: 'frame' };       // or 'dock', or a pose in the plane's frame
plurid.current?.camera.anchor(anchor);                        // { ok: true, planeID, camera } | { ok: false, reason: 'absent' | 'hidden' }

const end = await plurid.current?.tour.play(tour, {
    onStep: async (step, { signal }) => { await open(step.payload, signal); },   // awaited; return 'skip' or 'stop' to say so
    onMissing: (step, { reason, attempt }) => (attempt < 3 ? 'retry' : 'skip'),  // the plane is absent or hidden
});                                                           // resolves with the end: { type: 'end', index, reason, error? }
plurid.current?.tour.subscribe((event, state) => caption(event, state));      // travel · arrive · skip · pause · resume · end
plurid.current?.tour.pause(); .resume(); .next(); .previous(); .seek('drawing'); .stop(); .state();

const recorder = plurid.current?.tour.record({ dwell: 4000 }); // a stop each time the camera comes to rest somewhere new
recorder.capture();                                            // and one by hand (the first view)
const recorded = recorder.stop();                              // a PluridTour
```

- **The anchor** (`PluridPlaneAnchor`). `path` is the plane's path with its query, as an arrangement
  fragment holds it (a full `plurid://` address reads as its path); `occurrence` is which plane at
  that path (default 0), counted in tree order depth first (a root, every plane hanging from it,
  then the next root) with closed planes included, so an anchor names one plane: a closed one
  answers `hidden` even when a later plane at the path is shown. `pose` defaults to `frame`. `dock`
  reads the plane as a page, `frame` frames it whole (a dock in the page presentation): both are
  computed from the plane's geometry when the anchor resolves, so they follow a resize. A pose
  (`PluridAnchorPose`: `yaw`, `pitch`, `roll?`, `scale`, `pivot`, `offset?`) is the camera in the
  plane's own frame: its angles relative to the plane (`0, 0, 0` face-on), its pivot in px on the
  plane from the top-left corner (`z` 0 when left out), its offset where the pivot sits relative to
  the view centre. A pose is ABSOLUTE: a resized plane is shown at the same point and the same zoom,
  not refitted. A recorded pose pivots on the point under the view centre, so its offset is
  `{ x: 0, y: 0, z }`. `anchorOf(state)` names where the camera is: the docked page, else the plane
  nearest the eye under the view centre, else the first selected plane, else the nearest; never the
  active plane, which follows the pointer. `resolveAnchor(state, anchor)` is where an anchor lands
  now.
- **The tour** (`PluridTour`): `{ plurid: 'plurid/tour', version: 1, id?, title?, dwell?, steps }`, a step
  `{ id, anchor, duration?, easing?, dwell?, payload? }`. `dwell` is ms at the stop, at most
  `PLURID_TOUR_MAX_DWELL` (2 147 483 647, a timer's longest delay); `null` waits for `next()`, and is
  the default. A tour holds at most `PLURID_TOUR_MAX_STEPS` (1000) steps. The engine carries
  `payload` and never reads it. `parseTour(textOrValue)` answers `{ ok: true, tour }` or
  `{ ok: false, error }` naming the field (`step 3 ('drawing').anchor.path: …`); `serializeTour(tour)`
  writes it back, four spaces deep.
- **Playing.** `play` reads the tour, and finds its `start`, before it touches the tour playing: one
  that is not a tour resolves at once with `{ reason: 'error', index: -1, error }` and leaves the
  playing tour alone. A valid one replaces it (`replaced`); a `play` called from a listener of that
  `replaced` end is the newer call and plays, and the outer one resolves `replaced` without starting.
- **Readiness first.** A step waits for the space to boot, then for the host's `onStep` (awaited; its
  `signal` aborts when the tour moves on first), then resolves against the space that leaves.
  Nothing is buffered or replayed.
- **A missing plane** asks `onMissing` with the reason (`absent`, `hidden`) and the attempt: `skip`
  (the default), `retry` (resolve again once the space is at rest) or `stop`. So does a plane
  closed or taken away under a step that travels or dwells. A skip yields a microtask before the
  next step.
- **The stop follows its plane.** While a step travels or dwells, a relayout, a measurement or a
  resize resolves it again: the travel is re-aimed, or the camera follows at the stop (a resize
  re-derives the camera, and the stop is put back).
- **Input pauses it, never destroys it.** A press, a wheel or a key on the view (an editable field and
  a lone modifier aside) pauses the tour (`paused: 'input'`). So does any other move taking the
  camera (`paused: 'interrupted'`): a travel's tween stopped by a drag, a key, a host's or an
  agent's move; and at a stop, the camera leaving the stop without the tour moving it, which a dwell
  never takes back. A paused tour prepares nothing: a step it skips to waits for resume before its
  `onStep` runs. `resume()` resolves the step again: back to the stop with its whole dwell if the
  camera left it, else the dwell goes on with what it had left, and the `resume` event carries that
  state. `next`, `previous` and `seek` go on from a pause, with a `resume` event; a step left while
  it travelled stops its tween where it is. `pauseOnInput: false` keeps the tour going while the
  reader reads, clicks, scrolls and presses keys at a stop; whatever stops or takes the camera still
  pauses it.
- **Reduced motion** makes every travel a jump; the dwell stays, since the dwell is the reading.
- **The bus.** `space.tour { action: 'play' | 'pause' | 'resume' | 'next' | 'previous' | 'seek' |
  'stop' | 'state', tour?, step? }`, answered on `space.changed` kind `tour` with
  `{ state, event?, error? }`: a `state` query answers with the state alone, a refused `play` with
  the state and the `error`. A tour played from the bus skips a missing step: the callbacks are the
  handle's.
- **The motion under it.** A tour's moves are EXCLUSIVE tweens: `CameraMotionOptions.onInterrupt` is
  told when a move stops without landing, and its `onSettle` is never handed to another caller's
  tween. A caller asking for the pose a tween is already going to joins it: every caller's
  `onSettle` is called when it lands, every `onInterrupt` if it does not. A non-exclusive tween
  another caller replaces has its `onSettle` carried to the replacing tween, called when that lands.
  `handle.whenAtRest({ timeout, frames })` resolves `true` once the camera is still and no relayout
  glides (`frames`, a whole number from 1, default 3; `false` after `timeout` ms, default 4000; a
  value that is neither is the default), the moment to draw over a stop. `handle.camera.cancel()`
  stops the camera where it is; `handle.camera.reducedMotion()` says whether moves jump.

### Pinned planes and stacked planes

A **pinned plane** (2026-10-31) is a plane of the space lifted onto a screen-space layer above it, at
a fixed rect the camera does not move: the same plane, with its route, its id and its content. One
call puts it back into the space, where its frame is; one lifts it out again. A **stack** sets 2 to
12 planes one behind another, facing the camera, every title showing; one call puts each back
exactly where it was.

```tsx
const id = plurid.current?.planes.open('/check', { rect: { x: 16, y: 16, width: 420, height: 560, anchor: 'top-right' } });
plurid.current?.planes.pin(planeID);                           // a plane of the space, to a free slot on the right edge
plurid.current?.planes.pin(planeID, { x: 0.6, y: 0.05, width: 0.35, height: 0.6, unit: 'fraction' });
plurid.current?.planes.collapse(planeID);                      // its title bar alone, along the bottom edge; again to expand
plurid.current?.planes.raise(planeID);                         // to the front of the pinned planes
const result = await plurid.current?.planes.place(planeID);    // 'placed' | 'interrupted' | 'refused'
plurid.current?.planes.place(planeID, { parentPlaneID: other }); // hung under another plane ('' : a root)
plurid.current?.planes.pinned();                               // [{ planeID, route, rect, collapsed, order, frame }], back first
plurid.current?.planes.pinnable(planeID);                      // shown, with a registration/predicate that permits pinning

const stackID = plurid.current?.planes.stack([front, middle, back], { step: { x: 24, y: 72, z: 80 }, facing: 'camera' });
plurid.current?.planes.unstack(stackID);                       // or .unstack([planeID, …]); .stacks()
```

- **The rect** (`PluridPinnedRect`): `x`, `y`, `width`, `height` in px of the view, or fractions of it
  with `unit: 'fraction'`; `x` and `y` count from the corner `anchor` names (`top-left` by default),
  so a rect anchored `top-right` stays against the right edge through a resize. Without a rect a pin
  takes a free slot on the right edge, sized as the plane is drawn now (320 to 560 px wide), below
  the frames already there, then in the column to their left; where every column is full the frames
  cascade. The rect is the plane's tree node's (`TreePlane.pinned { rect, collapsed?, order }`): it is
  saved with the tree, carried through every relayout, and kind `pinned` lists it.
- **The content does not remount.** Each plane renders its content once, through a React portal, into
  a host element of its own, and the engine moves that element between the plane's place in the space
  and its pinned frame. React never sees the move: the content keeps its state, its effects, its DOM
  nodes, the values of its fields and its scroll offsets, and the focus comes back to the element
  that had it. What a DOM move cannot keep: an `<iframe>` (and Electron's `<webview>`) loads again
  when it moves, a custom element runs its disconnected and connected callbacks, and a text selection
  is lost. A plane whose content cannot move is registered `pinnable: false` (`planes[].pinnable`):
  `pin` and opening pinned refuse it, with a development warning. A synchronous predicate can
  distinguish instances sharing a route: `pinnable: ({ parameters }) => isNote(parameters.id)`.
  It receives `PluridPlanePinContext` (`planeID`, `route`, `parameters`), reads current host state,
  and returns a boolean. An exception refuses pinning. Policies are checked before pin state is
  committed, including saved trees and undo; a refused pin returns to its existing world shell.
  Update the registered `planes` prop when changing a policy without another engine action.
  An application rendered in a `PluridProvider` (a
  server render, and the client render that hydrates it) renders its content in place, as the
  server did, since a portal does not hydrate; such a plane mounts its content once more at its
  first pin, and moves it from then on.
- **The plane while pinned.** Its element in the space stays, unpainted and inert
  (`data-plurid-lifted`), out of the layout: a pinned root takes no slot, so opening one moves no
  other root, and pinning one lets the others close up at the next relayout, as closing it does. The
  culling never hides it. Its content is in the frame (`[data-plurid-pinned="<planeID>"]`), whose
  content row carries `data-plurid-plane` too, so a link in it opens from its plane; a lookup by id,
  `[data-plurid-plane="<planeID>"]`, finds the element in the space first. `camera.anchor` on a
  pinned plane answers `{ ok: true, pinned: true }` and moves nothing: it is in view wherever the
  camera is.
- **Input.** The layer passes through where no frame is: the space keeps every press, wheel and key
  there. On a frame, input is the plane's: a press, a drag, a wheel or a key moves no camera, and a
  tour does not pause for it. A press or a focus in a frame brings it to the front. `usePluridPlane()`
  from its content reads `pinned` and `collapsed`, and has `pin`, `place` and `collapse`.
- **The bar.** The default frame shows the plane's title (its declared document title, else its path),
  a collapse button (`data-plurid-control="pinned-collapse"`) and a place button
  (`pinned-place`). `renderPinnedControls(context)` replaces the bar's content with the host's: the
  context (`PluridPinnedChromeContext`) has the plane's `planeID`, `route`, `title`, `collapsed` and
  `frame`, and `place`, `collapse`, `raise`. A pin or place button on a plane in the space is the
  host's: `renderPlaneControls` with `usePluridPlane().pin` or `handle.planes.pin`.
- **Collapsed**, a pinned plane is its title bar (56 px high), lined up along the bottom edge from the
  right corner, then a row up, none over another; its content stays mounted underneath, hidden.
- **Placing** sets the plane in the world face-on, at its frame's size, at the depth where one of its
  px is one screen px, under the frame's corner: the picture does not move when the frame gives way
  to the plane, and the content, laid out at the same size, does not reflow. A face-on plane needs a
  level camera (a plane's turn has two angles): a camera turned both ways is levelled first (its
  pitch and roll to 0, its yaw, zoom and pivot kept), a tween through the motion controller with
  `onInterrupt` (`animate`, `duration`, `easing`); reduced motion makes it a jump. An input that takes
  the camera first leaves the plane pinned and answers `interrupted`. The plane becomes a regular
  plane, sized by hand to its frame (`sizeMode: 'manual'`, `manuallyPositioned`): a root stays a
  root, FREE (`TreePlane.free`: the layout gives it no slot, so placing it moves no other root), a
  child its parent's child, on a leash, and `parentPlaneID` hangs it under another plane. A place is
  one step of the history; undoing it pins the plane again. Pinning, moving a pin's frame and
  collapsing it are also arrangement history steps.
- **Pinning** a plane flies its frame from where the plane was drawn to its rect (a transform
  animation of the frame, under 320 ms, none under reduced motion).
- **History and persistence.** Stack membership, return placements and plane geometry are restored
  together. Undo removes a new stack; redo restores it. Removed and pinned members leave a stack;
  closed members remain so reopening preserves the group. Saved stacks can still be unstacked after
  restart. `restoreArrangement({ tree, links, stacks })` restores all three atomically; omit `stacks`
  to retain valid current membership, or pass `{}` to clear it.
- **The stack.** The planes (front first) are set one behind another along the camera's view axis,
  each a step `{ x, y, z }` from the one in front of it: the plane behind is up and to the left of it,
  and deeper, so every title bar shows; the stack's middle is on the view's centre. The step defaults
  to the front plane's size: `x` 5 % of its width (at least 24 px), `y` a title bar plus 3 % of its
  height (at least 8 px), `z` 15 % of its width (at least 60 px). `facing` is `camera` (the default:
  each plane faces the camera, exactly for a level camera), `front` (the world's front, unturned) or
  `keep` (each plane keeps its own turn). The planes glide there with the relayout's glide (for
  `navigation.motion.duration`; `animate: false` or reduced motion: at once). A stack is the engine's
  own per-plane placement: each plane gets a location and `manuallyPositioned`, as a drag gives it, so
  a relayout leaves it there; what each plane had before is kept on the stack (`state.space.stacks`,
  persisted), and `unstack` writes it back exactly, its location and whether it was placed by hand. A
  plane stacked again keeps the placement it had before its first stack. A stack and an unstack are
  each one step of the history; undo and redo restore their geometry and membership together. Fewer than 2 or more than 12 planes,
  or a plane that is absent, closed or pinned, make no stack (`undefined`, a development warning).
- **The bus.** `space.pinned { action: 'open' | 'pin' | 'place' | 'collapse' | 'expand' | 'raise',
  planeID?, route?, rect?, collapsed?, parentPlaneID?, token?, animate?, duration?, easing? }`: an
  `open` with a `token` is answered with kind `plane` `{ token, route, planeID }`, or `refused`.
  `space.stack { action: 'stack' | 'unstack', planeIDs?, stackID?, step?, facing?, animate? }`: a
  `stack` without `planeIDs` stacks the selection. `space.changed` kind `pinned` lists the pinned
  planes (`PluridPinnedPlane[]`, back first, each with its `frame` in view px) after each pin, place,
  collapse, raise and resize; kind `stacks` lists the stacks (`PluridStack[]`).
- **The agent** has `plurid_pin` (pin, place, collapse, expand, open) and `plurid_stack` (stack,
  unstack); `plurid_observe` marks each plane `pinned`, `collapsed` and its `stack`, and lists the
  `stacks` ([AGENT_CONTROL.md](./AGENT_CONTROL.md)).

#### A new root where the host wants it, and the `columns` reflow

`COLUMNS` places root `i` in column `floor(i / length)`, row `i % length`, where `length` is the
layout's `columnLength`, or, without one, `ceil(roots / columns)`. Without a `columnLength`, adding a
root that makes `ceil(roots / columns)` one larger lengthens every column, so every root after the
first column moves (two columns of 4 roots become two columns of 5 at the 9th root). With a
`columnLength` the grid is fixed: a new root is the next cell. Either way the columns are as wide as
their widest plane and the rows as tall as their tallest, so a new root wider than its column or
taller than its row moves the columns or rows after it. This is the layout's behaviour, unchanged.
A host that places a new root itself, with nothing else moving:

- `handle.planes.open(route, { rect })` and then `await handle.planes.place(id, { animate: false })`:
  a free root standing where the rect is on the screen now, face-on;
- or `handle.tree.set(tree)` with the new root carrying its `location`, `manuallyPositioned: true` and
  `free: true` (a host's tree is set exactly; a free root takes no slot in any later relayout);
- or a `columnLength` that leaves room for the roots to come.

### Occluded planes fade (`space.occlusion`)

When the camera comes to rest on a plane (2026-10-31), the planes standing between the camera and it
fade, so the plane it rests on is the one in view: a folder plane framed behind the drawings that
hang from it, a tour's stop behind the planes in front of it.

```tsx
<PluridApplication configuration={{ space: { occlusion: 'fade' } }} … />        // the default; 'none' turns it off
plurid.current?.camera.frame({ planeID }, { occlusion: 'none' });               // one move that fades nothing
plurid.current?.planes.occluded();                                              // { target, planeIDs }: the faded planes, the most covering first
```

- **The plane the camera rests on** (the TARGET) is the plane a move names: a frame of one plane
  (`camera.frame({ planeID })`, a host's focus command through it, a navigation to a plane), a dock,
  an anchor, a tour's stop; and a plane that takes the focus (a click into its content, a tab to
  it). A move that shows several planes or the space (a pair, as a link's spawn frames the child
  with its parent, a fit, home, a preset, a bookmark, a viewpoint, a reveal, a frame of several
  planes) names none; a delta (a nudge, an orbit) keeps the one there is.
  A move with `occlusion: 'none'` (the handle's camera options, the camera topics) names none.
- **Which planes fade:** each plane whose part NEARER the camera than the target covers more than
  8 % of the target's drawn area: a depth test over the overlap of the two pictures, so a plane
  tilted through the target fades by the part of it in front, and a plane behind the target, or
  beside it, or in the same plane, does not. A pinned plane never fades and never makes another
  fade; a plane set aside by a docked page, a closed plane and the target do not fade; nothing
  fades while a plane is isolated.
- **What happens to them:** they fade to 0.1 in 180 ms (at once under reduced motion) and let the
  pointer through to what is behind them (`pointer-events: none`), with `data-plurid-occluding` on
  the element; `usePluridPlane().occluding` says so from the content.
- **When:** at rest only. The moment the camera moves (a gesture, a fling, a tween, a jump, a wheel's
  tail) or the roots glide, every faded plane comes back; once the camera has been still for 120 ms
  the pass runs again against the camera then, so a plane that still stands in front fades again and
  one that no longer does stays. A new target, a tree change, a resize or a configuration change at
  rest runs it too. Nothing fades during travel, so a move stays readable, and the pass costs
  nothing per frame.
- **The state and the bus:** `state.space.occluded { target, planeIDs }` (never persisted),
  `space.changed` kind `occluded` with the same value after each change (a host can say "2 planes
  faded in front of Job 1042"), `handle.planes.occluded()`, and the pure pass `occludedFor(state)`;
  the agent's observation marks each plane `occluding`.

### Copy, cut and paste of planes (`space.clipboard`)

⌘/Ctrl+C, X and V over the space put the selected planes on the SYSTEM clipboard and bring them back — in this space, in another tab, in another window, on another site running plurid. What travels is an ARRANGEMENT FRAGMENT: JSON text with a marker and a version, holding each copied plane's PATH, where it sat, how big it was, and how a child hung off its parent.

A PLANE'S IDENTITY IS ITS PATH, and nothing else. Not its plane id, which is local to the space that made it; not its full address, which carries the host it was copied from. A paste asks the target application to make each path into a plane the way OPENING it would — the same `resolveViewItem` a link goes through — so what lands is the target's own plane: its host, its id, its declared size, its query. A path the target does not register cannot become a plane there: it is dropped with its subtree and its links, and a development warning names it.

The keys are the browser's, not a binding: ⌘C fires a `copy` event carrying a `DataTransfer`, which is the only way a page reaches the clipboard without a permission prompt, so the engine listens for the EVENT. It takes one only when the space owns it — the view has the focus, the target is not a field, and no text is selected (a reader selecting words is copying words). Text that is not a fragment does nothing at all; the paste stays the page's.

```tsx
const selection = useSelection();
selection.copy();                 // the selection, as a fragment, on the clipboard
selection.cut();                  // and close what it copied — one history entry
selection.paste(text?);           // a fragment's text, else what this document last copied
plurid.current?.selection.paste(text);
```

THE FRAGMENT IS THE PERSISTENCE FORMAT. A host that keeps arrangements of its own (a saved workspace, a shared link, a collaboration payload) writes and reads the same shape the clipboard carries: `fragmentOf(tree, planeIDs, links)` describes planes by path with their geometry, subtree, links and `show` (a plane put away travels put away); `serializeFragment` / `parseFragment` are the text; `materializeFragment(fragment, { resolve, offset?, taken? })` turns it into this space's own planes, `resolve` being the target's `resolveViewItem`. All four and the types (`ArrangementFragment`, `FragmentPlane`, `FragmentLink`) are exported from `@plurid/plurid-react`.

Through the bus: `space.copy { cut? }`, `space.cut`, `space.paste { text?, fragment? }` — a host with its own transport (a websocket, a drag-and-drop payload) passes the fragment straight in. A paste appends as ONE action, so it is one history entry and one undo. The pasted roots are pinned and become the selection, stepped away from anything of their own kind already sitting there, so a second paste never lands on the first. `space.clipboard: false` (flat `clipboard`) drops the listeners entirely and every ⌘C stays the page's.

### Snapping and resizing (`space.snap`, `elements.plane.resizable`)

```tsx
definePluridConfiguration({
    snap: { enabled: true, threshold: 12, grid: 50 }, // drag-release snapping: edges/centers, else the grid; the guides preview it
    planeResizable: true,                             // right / bottom / corner handles on selected planes (hand-sized planes keep their size)
});
```

### Plane sizes (`planes[].width` / `height`)

```tsx
const planes: PluridReactPlane[] = [
    { route: '/imagene/:id', component: ImagenePlane, width: 480, height: 300 }, // its own box in px: renders as-is, the layouts space by it
    ['/notes', NotesPlane, { width: 360 }],                                       // a width alone keeps the content-driven height
    { route: '/log', component: LogPlane },                                       // the configured `elements.plane.width`, the content's height
];
```

Content taller than a declared height scrolls inside the plane (the wheel over it stays the content's). A hand resize (`planeResizable`) overrides a declaration; a declared size never enters undo or collaboration (it is not an arrangement change). From content, `usePluridPlane().width / height / sizeMode` (`measured` | `manual` | `declared`).

For EVERY undeclared plane: `planeWidth` (`elements.plane.width`, default 1 = the view width) and `planeHeight` (`elements.plane.height`; unset = content-driven). A configured length is a fraction of the view when it is 1 or a number with a decimal up to 4 (`0.6`, `1.5`), px otherwise (`460`, `460.5`: until 2026-10-20 every number with a decimal was a fraction); a layout gap or depth step follows the same rule, as a share of the plane width. The layouts pitch their columns and rows by these; a declared size wins for its plane.

THE SIZING CONTRACT (2026-09-10, ARCHITECTURE §5.3.1): a plane's width is never the content's; its height is the content's unless declared, configured or hand-set; a content-sized height can be CAPPED — `planeMaxHeight` (`elements.plane.maxHeight`, a fraction of the view height or px, by the same rule) for every content-sized plane, `planes[].maxHeight` (px) for one — and taller content scrolls inside the cap. The layouts place the roots by their CURRENT sizes (measured included), and a measured height change relays the roots once per frame, gliding, never mid-motion (`sheaves` and a configured height excepted); a dragged child stays where it was dropped, through relayouts and a host `setTree`.

### Bridges (`space.bridge`) — where a child stands, and the line that joins it

A link spawns its plane as a CHILD standing off the parent, joined to it by a bridge. The geometry and
the line are one configuration (flat `bridge`), a named preset under any field given explicitly:

```tsx
definePluridConfiguration({
    bridge: {
        preset: 'reading',            // 'reading' (default) | 'objects' — a name for the next four fields
        planeAngle: 90.1,             // the child's turn off its parent, degrees; never exactly 90 (a zero-width quad CSS 3D mishandles)
        fan: 'alternate',             // 'alternate': a grandchild turns back to its grandparent's facing | 'fixed': the same turn every generation
        anchor: 'edge',               // 'edge': the bridge leaves the parent's right edge at the link's height | 'link': the link's own point
        keepBehind: false,            // mirror the generations that would hang on the side their parent faces
        direction: 'backward',        // 'backward': a chain grows behind its parent | 'forward': toward the viewer
        length: 100,                  // px; siblings from one parent take longer bridges, `length + i·(childWidth + 50)`
        thickness: 3,                 // px — a bridge is a LINE, the crosslink beam's width; raise it for a connector with body
        quiet: true,                  // rests at 0.14 and comes up to 0.45 while the camera moves or its plane is active; false holds one tone
        lean: { knee: 12, limit: 22 }, // how far it follows a scrolled link: exactly up to `knee` degrees, easing toward `limit`
    },
});
```

- `reading` (2026-09-16) is `planeAngle: 90.1`, `fan: 'alternate'`, `anchor: 'edge'`,
  `keepBehind: false`: a chain of any depth reads from one yaw as a receding staircase, nothing ever reaches 180° and
  mirrors, and every generation stands clear of its parent's silhouette. `objects` is the geometry of
  every release before it (`90`, `fixed`, from the link), for a space of things rather than of prose.
- The later siblings from one parent (longer bridges) are drawn as leashes; so is a child moved by hand
  (a straight line from the link's point to the child's edge, redrawn per commit). A spawn stores its
  anchor and its kind on the node (`TreePlane.bridgeAnchor`, `TreePlane.bridgeKind: 'strip' | 'leash'`),
  so a relayout never needs the configuration; `space.spawnPlane` takes `bridgeLength` and `bridgeKind`.
- A scrolled link: the child stays where it is and the bridge LEANS toward the link, exactly up to the
  `knee`, easing toward the `limit` after it and never reaching it, its far end always on the parent's
  face. `lean: { limit }` at or under the knee pins it there.
- `elements.planeBridge.show: false` hides every bridge; `renderPlaneBridge` replaces one — the strip of a child that hangs from its link, never the leash of a child moved by hand or of a fan's later sibling (the engine draws those; until 2026-10-20 the slot was drawn over them).

### The page presentation (`presentation: 'page'`)

**Reading a plane in the space presentation** (2026-09-06). Docking is not the page presentation's alone: the rail (fit · back · page/cube) renders in both presentations, and in the space presentation its page pill reads the SELECTED plane (else the plane under the pointer, else the nearest) as a page — the camera frames it face-on at its FILL scale (the box filling the view along its tighter dimension; 1 for a view-sized page), the chrome hides, the other planes are set aside and `inert`, the wheel and the keys are the plane's, `data-plurid-docked` is set. Escape or the cube pill reveals the space; `space.dock { planeID }` / `space.reveal`, `useCamera().dock()` / `.reveal()` work the same in both. The viewcube no longer carries its own fit button.

A site first, the space one move away. `presentation: 'page'` makes every undeclared plane the size of the view and docks the camera on the first page: face-on, at scale 1, the page filling the view to the pixel. It scrolls like a page (the wheel, the keys, one finger), the engine's chrome is hidden, and the only control is the RAIL at the bottom-right corner: fit (the globe), a back chevron on a spawned page, and the small cube that opens the space at the far right.

```tsx
const configuration = definePluridConfiguration({ presentation: 'page' });
// one knob; four defaults layer UNDER your fields: space.fadeInTime 0, space.opaque false, elements.plane.height 1, space.docking.url true
```

POSE IS THE STATE. There is no mode flag: "page mode" is the camera docked on a page, and anything that moves the camera off that pose reveals the space; framing a page docks again. The doors:

| Reveals the space | Docks a page |
| --- | --- |
| a `PluridLink` — the child opens behind its parent and the camera swings to it, a page again (nothing else appears during the swing) | a link's landing; the rail's back chevron (the parent page) |
| the rail's cube (`dock-toggle`) | the rail's cube while revealed (the page nearest the view center) |
| `G` (one grab: the next drag orbits anywhere, then the page is a page again), Ctrl / ⌘ + wheel, a drag-zoom, two fingers on touch | `Escape`: from the revealed space the nearest page (grab mode ends too); docked on a spawned page, its parent; on a root, nothing |
| `0` (fit) and the viewcube faces — a legitimate undock | `Home` from outside plane content (the first page); `onClose: 'parent'`; `space.frame` |
| `space.reveal` `{ animate? }` · `useCamera().reveal()` · `handle.camera.reveal()` · the lens `reveal()` | `space.dock` `{ planeID?, animate? }` (that page, else the docked one, else the nearest) · `useCamera().dock(planeID?)` · `handle.camera.dock()` · the lens `dock()` |

A DOCKED PAGE IS NOT A GRABBED SPACE (2026-09-13): every landing ends an armed grab — a link, the back chevron, the rail's cube, `Escape`, `space.dock`, `onClose: 'parent'`, a frame that fills the view — so `G` on the page that arrived is the door OUT again (it reveals the space) instead of a flag to switch off, and the page's next drag scrolls its prose rather than orbiting. The rule lives at the one camera commit (`commitCameraTarget`), so a host's own move obeys it too; a reveal never lands docked, so `G` still arms the grab there, and Space held (`grabHold`) is the key's own state, ended by its keyup.

Observe it: `useCamera().docked` / `handle.camera.docked()` (the page's id, `''` off every page), `usePluridPlane().docked` / `.aside` / `.presentation` from inside a page, `pluridSelectors.space.getDockedPlaneID(state)`, `space.changed` kind `docked` (a navigation, for a host that syncs a title or an analytics page view), and ONE DOM attribute, `data-plurid-docked="<planeID>"` on the `PluridView` element — style your own chrome under the view with `[data-plurid-docked] .mine { opacity: 0 }`; chrome OUTSIDE the space toggles on the kind or the hook (`:has([data-plurid-docked])` works in CSS too).

- The wheel over a docked page is the page's: it scrolls the content, or is consumed when there is nothing to scroll — it never reaches the host document. Pinch, Ctrl / ⌘, Shift, Alt and grab still move the camera.
- The keys inside a page are the page's: PageDown, Space, the arrows, Home and End scroll the docked page (its scroller takes the focus when the page docks — `docking.focus: false` turns the grab off); Space never grabs, Home never goes to the home viewpoint, from inside a DOCKED page's content; once the space is revealed, Space held inside the page grabs it (the scroller keeps the focus across the reveal).
- Touch: one finger scrolls the docked page; two fingers pinch it open (the second finger joins the first even though the first was the page's).
- Only the page's LINEAGE is shown while docked: the page, its ancestors (the trail back to the root) and its own children stay; every other plane (a sibling opened from the same header, a cousin, another root) is set ASIDE — faded out over `docking.fade`, `inert`, `data-plurid-aside` on its element — and fades back when the space is revealed. Two links in one header spawn two parallel pages a few dozen pixels apart; without this the one opened last would cover the one you clicked. `docking.aside: 'none'` keeps everything.
- A link is a link while the camera is ON a page: docked, a plurid link always takes you to its page, open or not — it never toggles the page closed (the page's close control, the back chevron and `space.closePlane` do that). With the space revealed the presentation is a space again: an open link closes its page, as in the space presentation, and a closed one opens it and docks.
- The docked page is FOLLOWED: a resize, a re-measured link, a restore — whatever moves the page's geometry under the camera — re-docks it (a jump, or the running swing retargeted); a persisted space restores docked on the same page.
- The bridge: a line (`bridge.thickness`) leaving the parent page's right edge at the link's height (`bridge.anchor: 'edge'`), flush with the child page's top (the top of its bar). A scrolled link: the child page stays where it is and the bridge leans toward the link's current point (`bridge.lean`), resting at the fold once the link is beyond it. See Bridges, above.

`docking` (`space.docking`, flat `docking`) — how a move LANDS on a page and what the page keeps:

| Field | Default | Meaning |
| --- | --- | --- |
| `motion` | `'swing'` | `'swing'` tweens the camera to the page; `'instant'` jumps — a link, a child's back, `onClose: 'parent'`, Escape and `space.dock` switch at once, like a router rendering the new page. The reveal keeps its motion either way |
| `chrome` | `'hidden'` | `'hidden'` keeps every piece of chrome hidden while a transition docks (the destination page counts as docked for the whole swing: the pages swing, nothing else appears); `'shown'` lets the space show during the swing |
| `reveal` | `{ scale: 0.75, pitch: -24, yaw: 0 }` | the reveal pose: the docked page pulled back and looked down on (a negative `pitch` brings its top toward you; positive looks up at it; `yaw` turns it) |
| `fade` | `240` | ms: the chrome's fade-in on the reveal, the aside fade, the rail — one number: set to anything but its default it is the look's `fade` token (`--plurid-fade`, which `--plurid-dock-fade` aliases); at the default the look's own `fade` decides (until 2026-10-20 it was pinned on the view, over the look and any host stylesheet) |
| `aside` | `'lineage'` | `'lineage'` sets every plane outside the docked page's lineage aside; `'none'` keeps them |
| `focus` | `true` | the docked page's scroller takes the focus (the keys scroll it); `false` leaves the focus where it was |
| `epsilon` | `0.5` | px: how far the page's center may sit from the view center and still count as docked |
| `scale` | `'fill'` | the scale a page is read at when docked: its box filling the view along the tighter dimension, or `'natural'`, that scale capped at 1 (a 460 px card on an 800 px view is read at its own size, centred, not at 1.39). Not the default, deliberately: under `natural` a plane centred at scale 1 IS its dock pose, so a space that centres a root at 1 boots docked on it and hides its chrome |
| `url` | `true` on a page, off in the space | THE ADDRESS BAR IS THE PAGE: `true`, `false`, or `{ write, restore, history: 'push' \| 'replace', param, base, orphan: 'root' \| 'keep' }` — see below |

```tsx
definePluridConfiguration({ presentation: 'page', docking: { motion: 'instant' } })   // a site with plurid links that simply switch pages
definePluridConfiguration({ presentation: 'page', docking: { reveal: { scale: 0.6, pitch: -32, yaw: -8 }, fade: 400 } })   // steeper, a little turned
```

- The rail: `elements.dockRail.show: false` (flat `dockRail: { show: false }`) removes it; `renderDockRail` replaces it — render your own `data-plurid-control="dock-toggle"` / `"dock-back"` that publish `space.reveal` / `space.dock` / `space.frame`. `renderViewcube` no longer touches it. Every plane-addressing message takes `planeID` (`id` / `plane` were removed after their release of aliases; a payload still carrying them does nothing and is named in a development warning); `space.setViewpoint` takes `animate` (`animated` likewise).
- Several roots: with `pages` side by side (`layout` lays the roots out as ever) the camera boots docked on the first; `space.dock { planeID }` swings to another root and sets the others aside; `0` fits them all; the reveal shows the neighbours' edges.
- Focus and accessibility: the chrome hidden while docked is `visibility: hidden` (out of the tab order and the accessibility tree); an aside page is `inert`; the rail's pills and the `?` trigger are one persistent pill (32 px, a light rim, a dark halo, a two-tone focus ring that reads on any page); the controls bar hangs above the sheet and is the page's top: it moves with the sheet, clipped with it when that top leaves the view.
- Mobile: size the application's container yourself (`height: 100dvh`; safe-area padding on your own chrome — the engine's rail keeps a 16 px margin); the viewcube rises above the toolbar band under an 800 px viewport, and `elements.viewcube.hideBelow: 800` keeps it (and the rail's fit button) off it altogether with a media query, the markup the same at every width so a server-rendered page hydrates (never read `window.innerWidth` into `show`: the server renders the cube and the phone does not); one finger scrolls, two pinch.
- SSR renders the identity camera, so the HTML is the docked page with the chrome hidden by the stylesheet it ships — a site to a crawler and to the first paint; the client hydrates into the same pose. (Since 2026-09-29 the first paint shows it: under a server's metastate the space renders visible and the router draws no cover over it, and the server's default page gives `html`, `body` and the root their height; each had painted the page black until the script ran.) Docked before the view is measured, the page is stated in the view's own terms (its configured size as fractions of the view, the camera as a CSS transform about the view's centre), so the first paint is the window's page at any size and nothing moves at hydration; a page sized in px keeps the scale of the server's fallback view (771 × 764) until measured, and every other plane waits unseen until then.
- **The address bar is the page** (`docking.url`, 2026-09-06; on by default in the page presentation, opt-in in the space): while docked, the page's path is the location's pathname — the query and the hash untouched, so your flags and a `?v=` survive; docking on another page pushes a history entry (`history: 'push'`; `'replace'` follows without entries); the reveal keeps the last page's path (the space is one move away); the entry the reader arrived on is rewritten to the page they are on (`replaceState`), so Back leaves the site rather than landing on a non-page path; Back / Forward dock the entry's page with the configured `motion`, or reveal when the entry names no page; a load at a page's path boots docked on it — a root at once, a registered sub-page SPAWNED behind its parent through the parent's `PluridLink` exactly as a click would (the bridge, the lineage, Escape to the parent), a deeper path one link per commit; a deep link wins over a persisted camera (the persisted tree stays). The entry's `history.state.plurid` records `{ docked, path }`. Inside a `PluridRouterBrowser` route the router owns the pathname: the page rides `?page=<path>` by `replaceState` (`url: { param }` picks the parameter for any host router). `docking: { url: false }` opts out. A deep link to a ROOT page is docked AT STORE TIME (the client store and the server's render alike, 2026-09-10): the roots are laid out and the camera seeded with that root's dock pose before the first frame, so no frame of the first page is ever painted; a sub-page is spawned through its parent's link after mount. `url: { base: '/docs' }` hosts the site under a prefix: the page path is written after it (`/docs/page-1`, the root page at the base itself) and read from under it, and a location outside the base leaves the binding passive. `url: { orphan }` decides a location naming no page at boot: `root` (default) keeps the boot page and writes its path over the address; `keep` keeps the boot page and leaves the address as typed until the next dock (a host's not-found can read it); `/` is never an orphan (the site's front door). Hosting: a page path must serve the application (an SPA fallback, or a parametric route on the server).

Migrating a site-like consumer (hypod, `generate-plurid-app`'s `/planes` width hack): the configuration becomes `presentation: 'page'`; the `planeWidth: 1`, `controls.show: false` and fade-in overrides go, and the pages finally scroll.

### Culling, depth cues, backfaces (`space.culling`, `elements.plane.depthFade`, `elements.plane.backface`)

```tsx
definePluridConfiguration({
    culling: { enabled: true, distance: 6000, freezeDistance: 3500, frustumMargin: 0.25, hysteresis: 0.15 }, // far / off-screen planes stop painting (state kept)
    // THE DETACH TIER (content virtualization): a hidden plane's CONTENT is detached after `delay` ms — `'retain'`
    // keeps its state (React's Activity: effects off, updates deferred), `'unmount'` frees its DOM; the string form
    // takes the defaults, the object form tunes them:
    // culling: {
    //     enabled: true,
    //     detach: {
    //         mode: 'retain',   // or 'unmount'
    //         delay: 1000,      // ms a plane stays hidden before its content detaches (a quick pan never detaches)
    //         distance: 0,      // camera-space distance a hidden plane must exceed; 0 detaches any hidden plane
    //         max: 200,         // the most hidden-but-mounted planes kept; the farthest detachable beyond it go at once
    //     },
    // },
    planeDepthFade: { enabled: true, start: 800, end: 2500, minOpacity: 0.35, blur: 0 },              // planes fade with distance
    planeBackface: 'hidden',                                                                              // planes seen from behind stop painting
});
// inside a plane: const { culled, frozen, detached } = usePluridPlane(); — pause video / polling while unseen; a retained plane reads `detached`
//
// The detach tier's rules: the plane's SHELL stays (its box at the tree's size, its focus anchor, its bridge), so the
// geometry, the minimap, the beams and the culling never change; the shell carries `data-plurid-culled="detached"`;
// a plane re-attaches the moment it is not hidden (the frustum's half-margin show hysteresis is the overscan); nothing
// NEW is detached while the camera moves or a relayout glides; the active, selected, isolated and focused planes and the
// docked page's lineage never detach; a parent whose child is in view keeps its content (the child's leash reads the
// parent's link); a PAINTED plane is never detached (a blank shell in view would be a hole); the content scroller's
// position survives either tier. `unmount` drops React state — the content persistence seam is the product's memory.
// `space.changed` kind `culling` and `handle.tree.culling()` give the counts; `customPlane` hosts are outside it.
```

### UI — replace overlays or hide elements

Render-slots **substitute** an engine overlay with your own (rendered at the same spot); the `elements.*.show` flags **hide** the defaults.

> **Route-driven? Use the provider.** Everything on `<PluridApplication>` below — the slots,
> persistence, `onViewpointChange`, `onReady` — is also reachable when the ENGINE constructs your
> applications from `routes`, which is what `@plurid/plurid-kit` generates and what every product
> ships. Wrap the router once:
>
> ```tsx
> <PluridApplicationProvider renderEmpty={() => <MyEmptyState />} useLocalStorage>
>     <PluridRouterBrowser routes={routes} shell={Shell} />
> </PluridApplicationProvider>
> ```
>
> Or, in a kit app, declare it in `plurid.config.ts` and both the server render and the hydration get
> it:
>
> ```ts
> export default { …, application: { renderEmpty: () => <MyEmptyState /> } };
> ```
>
> An application's own prop always wins, so a provider is a default rather than an override, and a
> direct `<PluridApplication>` inside one takes it too. (Before 2026-09-14 the route-driven path
> forwarded five of eighteen props and this whole section described an API the kit's own output could
> not call.)

```tsx
<PluridApplication
    …
    renderToolbar={() => <MyToolbar />}    // also renderViewcube / renderMinimap / renderShortcuts
    // the built-in minimap is a FIXED FRONT VIEW (world X across, Y down): dots at plane centers, farther = smaller
    // and dimmer, children joined to their parent, the ring on the VIEWER (the eye, moving with every orbit / pan /
    // zoom) with a tick toward the pivot
    renderEmpty={() => <MyEmptyState />}   // shown in place of the space when it holds no planes
/>

definePluridConfiguration({
    extend: {
        elements: {
            planeLinks: { show: false },        // hide the 3D link beams
            alignmentGuides: { show: false },   // hide the drag alignment guides
        },
    },
});
```

### The look

Every piece of engine chrome is drawn from one set of tokens, the LOOK — 45 `--plurid-*` custom
properties on the application's element, derived from a base of a few colours (the vocabulary and its
rules: [DESIGN.md](./DESIGN.md); the token table and the presets: [LOOKS.md](./LOOKS.md)). One knob,
`look`, in three forms:

```tsx
definePluridConfiguration({ look: 'paper' })                                                         // a preset: graphite (default) · noir · slate · ink · ember · moss · plum · paper · snow · sand · mint · cobalt
definePluridConfiguration({ look: { scheme: 'dark', space: '#000', surface: '#0b0b0d', ink: '#f2f2f2', accent: '#8ab4ff' } })   // a base: a whole look derived from it
definePluridConfiguration({ look: { preset: 'graphite', tokens: { accent: '#ff5a5f', radius: '4px' } } })   // a preset with tokens laid over it
// nested, without the helper: configuration={{ global: { look: 'paper' } }}
```

The look is configuration (there is no `look` prop): `<PluridApplication configuration={definePluridConfiguration({ look: 'paper' })} … />`, or on the bus, below. A name that is not a look falls back to graphite, with a development warning.

- **CSS wins.** The tokens are emitted as `[data-plurid-application="<id>"] { --plurid-…: … }`
  (specificity 0,1,0), so a host rule with a more specific selector overrides any of them:
  `[data-plurid-application] { --plurid-accent: hotpink }`; per look, `[data-plurid-look="paper"] { … }`.
  The space's grid is a token too: `grid: false` on the base, or `--plurid-space-grid: none`.
- **At runtime**, the `configuration` topic with `{ global: { look: 'noir' } }` (or `setConfiguration`)
  re-emits the stylesheet. `useLook()` reads the look in force inside the application.
- The legacy `theme` (the content's and the drawers' `Theme`) is derived from the look unless set; a
  legacy theme NAME given to `look` maps to the nearest preset. `global.theme` is `look` (the
  default: follow the look), a theme name, the name `plurid` included, or `{ general, interaction }`
  of those or Theme OBJECTS, which are taken as given (until 2026-10-20 an object was ignored; until
  2026-10-21 the name `plurid` was the default and followed the look). The Global drawer picks the
  look first, then the two content themes (plane content's and the drawers' inputs), `look` the
  first choice of each. A pick lasts for the session: it is not saved.
- **The chrome mode**, `elements.chrome` (flat `chrome`): `full` (default) · `minimal` (the page's rail,
  the plane bars, the `?` and the drag feedback) · `none` (HEADLESS: a space with planes, links and
  bridges, no engine chrome at all — every key and every topic still work). Per surface: `elements.origin`
  / `planeBridge` / `shortcuts` / `marquee` `.show` join the existing `toolbar` / `viewcube` / `minimap` /
  `dockRail` / `plane.controls` / `planeLinks` / `alignmentGuides`.
- **Slots with context.** Every `render*` slot (`renderToolbar`, `renderViewcube`, `renderMinimap`,
  `renderDockRail`, `renderShortcuts`, `renderEmpty`, `renderOrigin`, `renderDebugger`) is called with the
  CHROME CONTEXT — `{ look, tokens, docked, presentation, selection, history, configuration, pubsub }` (no camera: it
  changed every orbit frame and re-rendered every slot; a slot that needs it reads `useCamera()`) —
  and renders whatever the mode, but for `renderPlaneControls`, which follows the chrome mode and
  `elements.plane.controls.show` as the engine's own controls do. The plane-level slots `renderPlaneControls(context)` and
  `renderPlaneBridge(context)` get the plane too (`planeID`, `route`, `treePlane`, `parentTreePlane`,
  `mouseOver`; not the live camera — a plane slot that needs it reads `useCamera`).
- **Primitives.** `PluridPill`, `PluridIconButton`, `PluridPanel`, `PluridKey` are the vocabulary as
  components (on the tokens, so custom chrome matches by construction); `internals.chrome` holds the css
  fragments (`chromeRoot`, `chromeControl`, `chromePill`, `chromePanel`, `chromeLine`, `chromeDocked`,
  `chromeKey`); `looks`, `LOOK_NAMES`, `LOOK_TOKENS`, `deriveLook`, `themeFromLook`, `lookStylesheet` and
  `PluridLookStyle` are re-exported. The recipe: [`examples/custom-chrome`](../examples/custom-chrome).

### The chrome's language (`global.language`)

The toolbar drawers' headings and most of their labels, and the viewcube's faces, speak twelve languages (the shortcut names, the `?` sheet, the palette, the history, the bookmarks, the transform drawer's selection actions, the mode badge and the live region are English): `arabic`, `chinese`, `english` (the default), `french`, `german`, `hindi`, `italian`, `japanese`, `norwegian`, `romanian`, `spanish`, `ukrainian`. Set `global.language` (flat `language`), or let a reader pick one in the Global drawer; `internationalization.languages` is that list, and the dropdown is generated from it.

Plane CONTENT is the host's: the engine never translates it, and a host that speaks more languages than these keeps its own strings. The tables are checked by a test rather than by eye (`plurid-data`): every language carries every field in the fields' own order, nothing is empty, nothing is left in English, and two fields English tells apart are told apart everywhere — the rule that caught `left` and `right` reading the same word in Chinese, `right` reading "correct" in Japanese and Hindi, and `allow rotation y` reading "allow rotation x" in Romanian (2026-09-13). Arabic renders right-to-left inside its own labels by the browser's own bidi algorithm; the chrome's LAYOUT stays left-to-right (a mirrored chrome is not built).

### Stable DOM contract (`data-plurid-*`) and chrome isolation

The engine's DOM is addressable through `data-plurid-*` attributes, which are a documented contract: tests,
host CSS and tooling may rely on them, and their VALUES never change. `data-plurid-entity` names every engine
surface: `PluridView`, `PluridSpace`, `PluridRoots`, `PluridRoot`, `PluridPlane`, `PluridPlaneControls`,
`PluridPlaneContent`, `PluridPlaneBridge`, `PluridPlaneLinks`, `PluridPlaneResizeHandle`, `PluridAlignmentGuides`,
`PluridLink`, `PluridToolbar`, `PluridViewcube`, `PluridMinimap`, `PluridTransformOrigin`,
`PluridMultispace`, `PluridApplicationConfigurator`, `PluridPlaneConfigurator`, `PluridPlaneDebugger`,
`PluridSpaceDebugger`, `PluridMarquee`, `PluridEmpty`, `PluridLiveRegion`, `PluridPalette`, `PluridModeBadge`, `PluridPlaneLeash`
and the shortcuts dialog's historical `shortcuts-overlay` (all exported as `PLURID_ENTITY_*` from `@plurid/plurid-data`), and
`PluridPlaneError` on a plane's error card (`PluridUniverseExplorer` is exported but rendered by nothing: the universes menu has no opener). Alongside:
`data-plurid-plane="<planeID>"` on every plane, `data-plurid-link` / `-link-route` / `-link-open` on links (`data-plurid-link` is also on a link-graph beam, where it carries the `PlaneLink` id: select links as `[data-plurid-entity="PluridLink"]`),
`data-plurid-control="<name>"` on every engine control (`plane-back|plane-focus|plane-close|plane-isolate|plane-refresh|plane-retry|plane-resize-*|
toolbar-button|toolbar-more|toolbar-menu|transform-arrow|selection-*|viewcube|viewcube-fit|minimap|minimap-plane|shortcuts|shortcuts-overlay|shortcuts-close|shortcuts-site|shortcuts-repository|palette-input|palette-row|history-undo|history-redo|history-entry|history-present|bookmark-go|bookmark-save|bookmark-remove|bookmark-rename|bookmark-rename-input|bookmark-name|bookmark-home-set|dock-toggle|dock-back`),
`data-plurid-docked="<planeID>"` on the view while the camera is docked on a page (the page presentation; the chrome fades by it), `data-plurid-page="docked"` on that page's element, `data-plurid-aside` on every plane outside the docked page's lineage (faded, inert), `data-plurid-presentation="page"` on the view in the page presentation, `data-plurid-motion="gesture|fling|tween"` on the view while the camera moves, `data-plurid-navigating="grab|fly|transform"` on the view while a navigation mode is on (a page's text is not selectable then), `data-plurid-rail` / `-rail-button` and `data-plurid-docked-state="docked|revealed"` on the page presentation's rail, `data-plurid-bridge-side="start|end"` on a bridge, `data-plurid-document="<key>"` on the head elements the document layer manages, `data-plurid-control="selection-<action>"` on the Transform drawer's selection buttons,
`data-plurid-overlay`, `data-plurid-culled`, since 2026-10-31 `data-plurid-entity="PluridPinnedLayer"` (`data-plurid-overlay="pinned"`) and `PluridPinnedPlane` with `data-plurid-pinned="<planeID>"` (+ `data-plurid-collapsed="true"`) on a pinned plane's frame, `data-plurid-pinned-content` / `data-plurid-plane` on its content row, `data-plurid-lifted="true"` on the plane's element in the space while it is pinned, `data-plurid-content-host="<planeID>"` on the element that holds a plane's content and moves between the two, `data-plurid-occluding="true"` on a plane faded in front of the plane the camera rests on, `data-plurid-control="pinned-collapse|pinned-place"` on the frame's buttons, a plane's `role="group"` + `aria-roledescription="plane"` + `aria-label` (the declared document title, else the route path; 2026-09-10), `data-plurid-minimap` / `-minimap-eye` (the viewer: the camera eye; + `-minimap-clamped` when it is off the map) / `-minimap-plane="<planeID>"` / `-minimap-depth` / `-minimap-child` on every dot / `-minimap-link` (a child's join) / `-minimap-heading` (the ring's tick), `data-plurid-hover`,
`data-plurid-guide` / `-guide-edge`, `data-plurid-iframe-overlay`, `data-plurid-pinch` on host content that zooms itself (under `gestures.wheel: 'click-to-scroll'` a trackpad pinch over it is the content's while its plane has the wheel), `data-plurid-leash-for="<planeID>"` / `-leash-live` on a leash and `data-plurid-bridge-live` on a bridge while its plane is the live one; a `PluridLink` renders an anchor WITH an `href` (the plane's `plurid://` address — a plain click is the engine's; a ⌘/Ctrl-click opens nothing and is left to the host's `atClick`), every plane outside the docked page is `inert` while a page is docked (the reading scope), the settings drawers are native `button[aria-expanded][aria-controls]`s, the shortcuts dialog has a `shortcuts-close` control; `data-plurid-application="<id>"` and `data-plurid-look="<name>"` on the view (the scope of the look's tokens and the look in force), `data-plurid-overlay="<name>"` on every chrome surface (a host slot that sets it is treated as chrome). Since 2026-09-16: `data-plurid-mode="rotate|translate|scale|grab|fly"` on the view while a mode is on (a badge at the top left names it, with `esc to leave`), `data-plurid-focus` on a plane while its focus anchor has the keyboard (`:focus-visible` only, so a mouse selection draws no ring), `data-plurid-plane-anchor="<planeID>"` on that anchor, `data-plurid-selection-handle` on custom title chrome for modifier-click selection, `data-plurid-drag-handle` on anything a host marks as a selected plane's handle (`gestures.dragHandle: 'chrome'`), `data-plurid-pill` on a `PluridPill` (momentary chrome: a pointer click hands the focus back to the view), and, since 2026-09-29, `data-plurid-cover` on the router's first-frame cover (a client-only application's; a server-rendered page has none). A plane's element `id` is a digest, `plurid-<hash>` (`domID(planeID)`), its focus anchor's the same plus `-focus`: a plane id is no selector, so address a plane by `[data-plurid-plane="<id>"]`. The attribute names the engine reads back are exported too (`PLURID_ATTRIBUTE_ENTITY` / `_PLANE` / `_CONTROL` / `_DOCKED` / `_ASIDE` / `_APPLICATION` / `_LOOK` / `_PRESENTATION` / `_PAGE` / `_MOTION` / `_NAVIGATING` / `_OVERLAY` / `_RAIL` / `_RAIL_BUTTON`; `_MODE` / `_DRAG_HANDLE` / `_PLANE_ANCHOR` / `_FOCUS` from `@plurid/plurid-data`). CSS custom properties the engine writes, for a host's own stylesheet: the look's `--plurid-*` tokens on the view ([LOOKS.md](./LOOKS.md)), `--plurid-dock-fade` on the view (an alias of `--plurid-fade`, kept one release), `--plurid-bridge-reach` / `--plurid-bridge-angle` on a spawned page's element (the leash), `--plurid-plane-depth` / `-fade` / `-blur` on every plane under `elements.plane.depthFade`.

The chrome (toolbar, viewcube, minimap, plane controls, shortcuts, handles, overlays) does NOT inherit the
host's global resets: every chrome root and every chrome button / input / select starts from the engine's own
reset (`services/styled/chrome.ts`), so a host `button { min-height: 42px }` or `body { text-transform: uppercase }`
leaves it untouched (`fixtures/render-test?hostileCss=1` is the proof). Plane CONTENT is yours and is never reset.

### Document head (`<PluridDocument>`, `usePluridDocument`, `planes[].head`, `routes[].head`)

The head is data. Declare a layer from any plane, overlay or route, and the engine renders ONE `<title>` plus
deduplicated meta / links / JSON-LD (React 19 hoists them; on the server the same document is serialized into the
template and claimed at hydration — never two titles):

```tsx
import { PluridDocument, usePluridDocument } from '@plurid/plurid-react';

// as a component: props and / or Helmet-style children (a one-line migration from <Helmet>)
<PluridDocument title="Imagene 42" titleTemplate="%s · hypod" description="…" canonical="https://…" lang="en"
    jsonLd={[{ '@type': 'Thing', name: 'imagene 42' }]}>
    <meta property="og:image" content="/og.png" />
</PluridDocument>

// as a hook
usePluridDocument({ title: plane.parameters.id, meta: [{ name: 'robots', content: 'noindex' }] });

// as data on a plane / route (static, or a resolver of the route context — async on the server only)
planes: [{ route: '/imagene/:id', component: ImagenePlane, head: ({ parameters }) => ({ title: 'Imagene ' + parameters.id }) }]
```

Precedence, lowest → highest: the kit's / template `head` → `routes[].head` → the shown `planes[].head` (tree
order) → in-render declarations (render order: deeper wins) → a server preserve's `document` → the server
`document` hook. Keys: one title; meta by `name` / `property` / `http-equiv` / `charset` (+ `media`); links by
`rel` (+ `sizes` / `hreflang`); scripts and styles by `id` / `src` / content; JSON-LD by `@id`. `lang`, `dir`,
`htmlAttributes`, `bodyAttributes` apply to the live `<html>` / `<body>` and are restored on unmount. Outside an
application / provider a declaration is ignored with a development warning. `createDocumentRegistry` +
`PluridDocumentScope` are the primitives (a custom SSR pipeline collects into a server registry).

### Using pieces outside an application

`PluridLink` renders as a plain `<a href>` to its route when there is no application above it (a host's unit
test of a component that happens to contain a link, a static render): no engine store is needed and no mock.
Inside an application it is the engine's link.

### Escape-hatch primitives (exports)

```tsx
import {
    pluridSelectors, // read derived state off the onReady store
    arrangementSignature, // the structural hash undo + collaboration agree on
    encodeViewpoint,
    decodeViewpoint,
    fragmentOf, serializeFragment, parseFragment, materializeFragment, // the arrangement fragment: clipboard AND persistence
    planeParameters, // a plane id → its route's parsed parameters, from any tree observation
    domID, // a plane id → its element's DOM id
    type PluridChromeContext, type PluridPlaneChromeContext, // what every render* slot is handed
} from '@plurid/plurid-react';

// what the shortcuts sheet ends with, for a product rendering its own help
import { PLURID_ABOUT, PLURID_SITE, PLURID_REPOSITORY } from '@plurid/plurid-data';

// Lower-level geometry lives on the engine package:
import { space, interaction } from '@plurid/plurid-engine'; // space.tree, space.location, …
interaction.camera.bestYaw(planes);                             // the yaw that reads every plane widest (`fitYaw: 'best'`)
interaction.camera.framePlanes(camera, planes, view, { yaw });  // a set framed from a yaw; `framePair(camera, parent, child, view)`, `worldPoints(planes)`
space.layout.fallbackPlaneSize(configuration, view);            // the size an unmeasured plane is placed and framed at
space.layout.configuredPlaneExtent(value);                      // a configured dimension without a view: { fraction } | { px } | undefined
space.tree.logic.carryRootRuntime(previous, next);  // the one rule for the size a node keeps through a relayout
space.tree.fields.linkIndexOf(tree);                            // every spawned plane by parent and link id, once per tree
```

### Flat-preset completeness

`definePluridConfiguration` maps every common knob flat (no nested object needed) — including `opaque`, `camera`, `transformOrigin`, `transformMode`, `fadeInTime`. (`transformMultimode` and `transformTouch` were retired on 2026-09-06 — see `gestures.touchOne`; the flat `cullingDistance` on 2026-09-13 — use `culling: { distance }`.) Anything not covered is reachable via `extend` (a normal nested partial, merged last so it wins).

---

## Agent control — `@plurid/plurid-react/agent`

An AI agent operates the application through this same surface: `createPluridAgent(api)` (or `usePluridAgent(api, { webmcp, global })`) turns the bus and the store into seventeen tools. Each tool has a JSON Schema, validates its input, answers once the space is at rest, and carries the space as a model reads it: the planes with their text and links, the docked page, the selection, the history. Hand them to a model loop (`anthropicTools({ strict: true })`, `tools()` for MCP), register them with a WebMCP context (`exposeToWebMCP()`), or put them on `window` for a browser-automation agent (`exposeGlobal()`). `tools`, `readOnly` and `onCall` decide what a model may do. [`AGENT_CONTROL.md`](./AGENT_CONTROL.md) has the catalog, the error codes, a Claude loop and the limits.

## Testing your integration — `@plurid/plurid-react/testing`

Render an application in jsdom (vitest / jest + jsdom), drive it with synthetic input, step a deterministic frame clock, assert on the camera:

```tsx
import { renderPlurid, gestures, flushFrames, installFrameClock, expectCamera } from '@plurid/plurid-react/testing';

const clock = installFrameClock();                       // before the input it should drive
const app = await renderPlurid({ planes, view, configuration });
app.handle.camera.moveBy({ yaw: 30 });
expectCamera(app.api.getSnapshot().space.camera).toBeNear({ yaw: 30 });
await gestures.key(app.view, 'KeyG');                    // grab mode
await gestures.drag(app.view, { x: 100, y: 500 }, { x: 260, y: 500 }); // orbits
await gestures.wheel(app.view, { deltaY: -100, ctrlKey: true });        // zooms
await gestures.pinch(app.view, { x: 500, y: 300 }, 100, 200);
await flushFrames(3);                                    // tweens / flings / batchers advance
await app.unmount(); clock.restore();
```

`renderPlurid` polyfills `PointerEvent`, pointer capture and `matchMedia` for jsdom; `app.rerender(props)` re-renders with new props (a layout switch, a new view). The view is the window's size (jsdom's 1024 × 768 unless the test sets `window.innerWidth` / `innerHeight`). The culling pass runs on `Date.now` and `setTimeout`, which `flushFrames` does not drive: test it under `jest.useFakeTimers()`.

Below the DOM, the same entry ships the engine's own fixtures — the data the store holds, built the way the application builds it — and a HEADLESS store for thunk-level tests:

```ts
import { treePlane, viewSizedSheet, pageConfiguration, configurationWith, makeSpaceStore, motionSpy, TEST_VIEW } from '@plurid/plurid-react/testing';

const store = makeSpaceStore(pageConfiguration({ space: { docking: { motion: 'instant' } } }), [viewSizedSheet('p1'), viewSizedSheet('p2', { location: { translateY: 650 } })]);
const tweens = motionSpy(store);                         // a View's motion controller, as a spy
// motionStub(store).land() lands the running tween (target committed, onSettle called): what a tour waits for
store.dispatch(cameraCommand({ kind: 'frame', planeID: 'p2' }));
expect(tweens).toHaveLength(0);                          // instant: a jump
expect(store.cameraCommits()).toHaveLength(1);
expect(store.getState().space.camera.scale).toBe(1);     // typed: PluridStoreState, no cast
```

`pinned.frame(root, planeID)`, `pinned.frames(root)`, `pinned.host(root, planeID)` and `pinned.where(root, planeID)` (`'pinned' | 'space' | 'none'`) read the pinned planes from the DOM: hold `pinned.host` before a pin and compare it after a place to check that the content never remounted.

`treePlane(id, overrides)` is a measured, shown node (a root, or with `parentPlaneID` a spawned child); `viewSizedSheet` a page; `pageConfiguration(partial)` the page presentation with its three defaults applied through the engine's own `merge`; `makeSpaceStore(configuration, tree)` runs the application's ROOT reducer with a thunk-aware `dispatch`, keeping every plain action (`dispatched`, `cameraCommits()`).

## Quick reference

| Want to… | Use |
| --- | --- |
| Do something the seams don't expose | `onReady` → `api.store.dispatch(...)` |
| Read state synchronously | `api.getSnapshot()` / `api.getViewpoint()` / `pluridSelectors` |
| Trigger fit / reset / undo / redo / setTree | `pubsub.publish({ topic: PLURID_PUBSUB_TOPIC.* })` |
| Move the camera by one delta / frame a plane | `SPACE_CAMERA_DELTA` / `SPACE_FRAME` topics |
| Give one plane its own size / every plane a size | `planes[].width` / `height` (px): declared sizes render as-is and the layouts space by them; `usePluridPlane().width / height / sizeMode` · `planeWidth` / `planeHeight` for every undeclared plane · `planes[].maxHeight` / `planeMaxHeight` cap a content-sized height (the content scrolls inside) |
| Pick a look, restyle or replace the chrome | `look: 'paper'` · `look: { preset, tokens }` · `look: { scheme, space, surface, ink, accent }` · CSS `[data-plurid-application] { --plurid-accent: … }` · `chrome: 'minimal' \| 'none'` · `render*(context)` slots · `PluridPill` / `PluridPanel` / `PluridKey` / `PluridField` · `useLook()` |
| Present the space as a site (a page first, the space one move away) | `{ presentation: 'page', docking: { motion, chrome, reveal, fade, aside, focus, epsilon, url } }` · the address bar is the page (`docking.url`, Back / Forward, deep links) · `space.dock` / `space.reveal` · `useCamera().dock / reveal / docked` · `space.changed` kind `docked` · `[data-plurid-docked]` on the view · `renderDockRail` / `dockRail: { show }` · Escape docks (a spawned page: its parent), G / the rail / a pinch reveal |
| Play a tour of anchored stops, record one, name a camera by its plane | `handle.tour.play(tour, { onStep, onMissing })` · `pause` / `resume` / `next` / `previous` / `seek` / `stop` / `subscribe` / `record` · `handle.camera.anchor(anchor)` · `anchorOf` / `resolveAnchor` / `parseTour` / `serializeTour` · `space.tour` · `space.changed` kind `tour` · `handle.whenAtRest()` |
| Lift a plane onto the screen (a panel, a pop-up) and put it back into the space | `handle.planes.open(route, { rect })` · `pin(planeID, rect?)` · `place(planeID, { parentPlaneID?, animate? })` · `collapse` · `raise` · `pinned()` · `pinnable()` · `planes[].pinnable: false` · `usePluridPlane().pinned / pin / place / collapse` · `renderPinnedControls` · `space.pinned` · `space.changed` kind `pinned` |
| Stack planes one behind another, and back | `handle.planes.stack(planeIDs, { step, facing })` · `unstack(stackID \| planeIDs)` · `stacks()` · `space.stack` · `space.changed` kind `stacks` |
| See the plane the camera rests on through the planes in front of it | `space.occlusion: 'fade' \| 'none'` (default `fade`) · `{ occlusion: 'none' }` on a camera move · `handle.planes.occluded()` · `state.space.occluded` · `space.changed` kind `occluded` · `usePluridPlane().occluding` · `[data-plurid-occluding]` |
| Add a root without the others moving | `planes.open` then `planes.place`, or `tree.set` with a `free` root, or a `columnLength` (the `columns` reflow, above) |
| Home / named presets / runtime bookmarks | `SPACE_HOME` · `SPACE_SET_HOME` · `SPACE_PRESET` · `SPACE_BOOKMARK` (`go` / `save` / `remove` / `rename`) (+ `navigation.home` / `presets`) · `usePluridBookmarks()` · `handle.bookmarks` · the toolbar's Bookmarks drawer |
| Switch the layout on a live space (animated relayout) | change `layout` in the `configuration` prop — children stay attached, planes glide |
| Steer with a gamepad | `{ gestures: { gamepad: { enabled: true } } }` |
| Show something when the space is empty | `renderEmpty` slot |
| Align / distribute / duplicate / select all | `SPACE_ALIGN` · `SPACE_DISTRIBUTE` · `SPACE_DUPLICATE` · `SPACE_SELECT_ALL` · `SPACE_INVERT_SELECTION`; the Transform drawer buttons |
| Copy planes between spaces, tabs or sites | ⌘/Ctrl+C · X · V over the space · `SPACE_COPY` / `SPACE_CUT` / `SPACE_PASTE` · `useSelection().copy / cut / paste` · `handle.selection.*` · `space.clipboard: false` opts out |
| Tune snapping, let users resize planes | `{ snap: { threshold, grid } }` · `{ planeResizable: true }` |
| Read undo/redo availability | `pluridSelectors.space.getHistory` · `space.changed` kind `history` |
| Stop painting far / off-screen planes, fade with depth | `{ culling: { enabled: true } }` · `{ planeDepthFade: { enabled: true } }` · `usePluridPlane().culled` |
| Virtualize the content of hidden planes (retain the state, or free the DOM) | `{ culling: { enabled: true, detach: 'retain' \| 'unmount' \| { mode, delay, distance, max } } }` · `usePluridPlane().detached` · `handle.tree.culling()` |
| Drive the engine from the host's own code | `ref` → `PluridApplicationHandle` (`camera` / `selection` / `history` / `tree` / `planes` / `tour` / `whenAtRest` / `focus`) |
| Read or drive the engine from a component under it | `useCamera` · `useSelection` · `usePluridHistory` · `usePluridPubSub` · `usePluridApi` |
| Test the integration in jsdom | `@plurid/plurid-react/testing` (`renderPlurid`, `gestures`, `flushFrames`, `expectCamera`) |
| Mute the development warnings | `extend.development.warnings: false` |
| See fps / dispatches / culled counts | `extend.development.spaceDebugger` (+ `planeDebugger`, lazily loaded) · `api.inspect()` for one plain snapshot (the commit / dispatch counters with `extend.development.inspector`) · `pnpm bench` |
| Tune orbit limits, pivot policy, motion, home | `{ navigation: { … } }` |
| React to selection / tree / links changes | `pubsub.subscribe({ topic: …CHANGED })` |
| React to camera moves | `onViewpointChange` (debounced) |
| Turn off undo | `{ undo: false }` |
| Persist somewhere other than localStorage | `storageAdapter` prop |
| Tune persist / viewpoint debounce | `{ timings: { … } }` |
| Tune nav feel / remap buttons | `{ gestures: { …, buttonMap: { … } } }` |
| Disable / remap / extend keyboard | `{ shortcuts: { … } }` |
| Replace the toolbar / viewcube / minimap | `renderToolbar` / `renderViewcube` / `renderMinimap` |
| Hide link beams / alignment guides | `extend.elements.{planeLinks,alignmentGuides}.show: false` |
| Give a link a stable identity (same-route links, collaboration) | `<PluridLink linkID="…">`; the spawned plane records it as `spawnedByLinkID` |
| Let a plurid link be dragged like a browser link | `extend.elements.link.draggable: true` (flat `linkDraggable`). Default `false`: an anchor with an `href` is natively draggable, so a drag from a link would tear a link ghost out of the plane; the engine turns that off (the anchor's `draggable` attribute and `-webkit-user-drag`). A press on a link stays the LINK's either way — the intent table returns `none` on a control, so a drag from one moves nothing. |
| Pass a query or a fragment to the plane a link opens | THE QUERY TRAVELS: `<PluridLink route="/detail?mode=wire#:~:text=lod">` opens a plane whose `plurid.plane.query` / `.fragments` are the requested ones (the registered route's when the request carries none); two links with different queries open two planes (the query is part of the link's identity, `spawnedByLinkID`); the address bar and the tree's `route` keep the pathname |
| Where a child stands: the reading geometry (default) or the old one; grow toward the viewer or behind the parent | `bridge.preset: 'reading' \| 'objects'` (90.1°, alternating, from the parent's edge / 90°, the same turn every generation, from the link), or the fields under it: `bridge.planeAngle`, `bridge.fan: 'alternate' \| 'fixed'`, `bridge.anchor: 'edge' \| 'link'`, `bridge.keepBehind`, `bridge.direction: 'backward' \| 'forward'` (+ `bridgeLength`) |
| The line that joins them | `bridge.thickness` (3 px), `bridge.quiet` (rests faint, comes up in motion), `bridge.lean: { knee, limit }` (how far it follows a scrolled link) |
| How close a framing comes, and what a spawn frames | `navigation.framing: { fill, maxScale }`, `navigation.childFraming: 'pair' \| 'plane'`, `navigation.fitYaw: 'best' \| 'front'`; a docked page at its own size: `docking.scale: 'natural'` |
| A link scrolls inside its plane | Nothing to configure: the child stays where it is, the bridge follows the link (a leash) and rests at the fold once the link is beyond it; a re-measure (resize) anchors a hidden link at the edge, never off the sheet. `--plurid-bridge-reach` / `--plurid-bridge-angle` on the child plane element carry it |
| A child was dragged by hand | Nothing to configure: the child stays where it was dropped (`manuallyPositioned`) and its bridge becomes a LEASH — a straight segment from the link's point on the parent to the child's edge, redrawn per commit; `elements.planeBridge.show` hides it with the bands; undo brings the band back. |
| Find a link's plane in the DOM / the tree | `[data-plurid-link][data-plurid-link-route][data-plurid-link-open]`; `tree` nodes' `spawnedByLinkID` |

See [`ENGINE_FEATURE_ROADMAP.md`](./ENGINE_FEATURE_ROADMAP.md) for the design rationale and the engine⟷product boundary, and [`ARCHITECTURE.md`](./ARCHITECTURE.md) for how the machinery under this surface actually works.
