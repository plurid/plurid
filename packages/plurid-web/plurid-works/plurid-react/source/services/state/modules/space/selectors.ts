// #region imports
    // #region libraries
    import {
        createSelectorCreator,
    } from '@reduxjs/toolkit';

    import {
        TreePlane,
        PlaneLink,
        SpaceTransform,
    } from '@plurid/plurid-data';
    import {
        interaction,
        space as spaceEngine,
    } from '@plurid/plurid-engine';
    // #endregion libraries


    // #region external
    import {
        AppState,
    } from '~services/state/store';
    import {
        boundedMemoize,
    } from '~services/state/memoize';
    import {
        unmeasuredPage,
    } from '~services/logic/docking/unmeasured';
    // #endregion external
// #endregion imports



// #region module
/**
 * HOW THE SELECTORS REMEMBER (`services/state/memoize`). A selector shared by the planes keeps the
 * last few answers, one for each engine a page may hold; a plane's own selector serves one engine
 * and one plane, so it keeps the last.
 */
const remember = (maxSize: number) => ({
    memoize: boundedMemoize,
    memoizeOptions: { maxSize },
    argsMemoize: boundedMemoize,
    argsMemoizeOptions: { maxSize },
});
const createSharedSelector = createSelectorCreator(remember(4));
const createPlaneSelector = createSelectorCreator(remember(1));

const {
    camera: cameraEngine,
} = interaction;

export const getSpace = (state: AppState) => state.space;
export const getLoading = (state: AppState): boolean => state.space.loading;
export const getResolvedLayout = (state: AppState): boolean => state.space.resolvedLayout;
export const getTransformMatrix = (state: AppState) => state.space.transform;
export const getTransformTime = (state: AppState): number => state.space.transformTime;

export const getCamera = (state: AppState) => state.space.camera;
export const getCameraLimits = (state: AppState) => state.space.cameraLimits;
export const getMotion = (state: AppState) => state.space.motion;
export const getPerspective = (state: AppState): number => state.space.camera.perspective;

/**
 * The legacy six scalars, DERIVED from the camera (2026-09-13: the state's mirrors of them are gone
 * — one source of truth, and `toLegacy` is what filled the mirrors anyway). The viewcube, the
 * virtual list and the plane hook read these.
 */
const legacyOf = createSharedSelector(
    [
        (state: AppState) => state.space.camera,
        (state: AppState) => state.space.viewSize,
    ],
    (camera, viewSize): SpaceTransform => cameraEngine.toLegacy(camera, viewSize),
);

export const getRotationX = (state: AppState): number => legacyOf(state).rotationX;
export const getRotationY = (state: AppState): number => legacyOf(state).rotationY;
export const getTranslationX = (state: AppState): number => legacyOf(state).translationX;
export const getTranslationY = (state: AppState): number => legacyOf(state).translationY;
export const getTranslationZ = (state: AppState): number => legacyOf(state).translationZ;
export const getScale = (state: AppState): number => state.space.camera.scale;
export const getTree = (state: AppState): TreePlane[] => state.space.tree;
// Memoized: returns a stable object reference unless one of the six transform scalars
// changes, so consumers (Viewcube, View) don't re-render on unrelated state updates.
export const getTransform = createSharedSelector(
    [
        getRotationX,
        getRotationY,
        getTranslationX,
        getTranslationY,
        getTranslationZ,
        getScale,
    ],
    (
        rotationX,
        rotationY,
        translationX,
        translationY,
        translationZ,
        scale,
    ) => ({
        rotationX,
        rotationY,
        translationX,
        translationY,
        translationZ,
        scale,
    } as SpaceTransform),
);
export const getActiveUniverseID = (state: AppState) => state.space.activeUniverseID;

export const getView = (state: AppState) => state.space.view;
export const getViewSize = (state: AppState) => state.space.viewSize;

export const getPresentation = (state: AppState): 'space' | 'page' => state.configuration?.space?.presentation ?? 'space';
const getPlaneElementConfiguration = (state: AppState) => state.configuration?.elements?.plane;
export const getDockingPlaneID = (state: AppState) => state.space.dockingPlaneID ?? '';
export const getDockingConfiguration = (state: AppState) => state.configuration?.space?.docking;

/**
 * THE DOCKED STATE of the page presentation: the id of the shown plane the camera is docked on
 * (face-on, at the plane's FILL scale — 1 for a view-sized page — its center under the view center),
 * `''` when the camera is anywhere else. Both presentations (2026-09-06): in the space presentation the
 * rail's page pill reads a plane as a page the same way. Derived from the camera, the tree and the view — never stored —
 * and memoized, so an orbit that stays undocked re-renders nothing. While a tween is DOCKING (its
 * destination is a page, `dockingPlaneID`) and `docking.chrome` is `hidden` (the default), the
 * destination page counts as docked for the whole swing: the chrome never paints between pages.
 */
export const getDockedPlaneID = createSharedSelector(
    [getCamera, getTree, getViewSize, getPresentation, getPlaneElementConfiguration, getMotion, getDockingPlaneID, getDockingConfiguration, getCameraLimits],
    (camera, tree, view, _presentation, plane, motion, dockingPlaneID, docking, limits): string => {
        if (!plane) {
            return '';
        }
        // a docking swing: its destination is the page from the FIRST frame (the camera still sits
        // on the source page then; the destination must win over it)
        if (motion === 'tween' && dockingPlaneID && (docking?.chrome ?? 'hidden') === 'hidden') {
            return dockingPlaneID;
        }
        // the configured size (view-sized pages) over a measured one: a measurement lags a frame
        const configured = spaceEngine.layout.configuredPlaneSize({ elements: { plane } } as any, view);
        return cameraEngine.findDockedPlane(camera, tree, view, configured, docking?.epsilon, limits, docking?.scale);
    },
);
export const getCulledView = (state: AppState) => state.space.culledView;

const getConfiguration = (state: AppState) => state.configuration;

/**
 * THE UNMEASURED PAGE (`services/logic/docking/unmeasured`): the page docked before the browser has
 * measured the view — the server's render and the hydrating client's first — with the transform
 * that places it in the view's own terms; `undefined` once measured, and in the space presentation.
 */
export const getUnmeasuredPage = createSharedSelector(
    [getResolvedLayout, getConfiguration, getTree, getCamera, getDockedPlaneID],
    unmeasuredPage,
);
export const getUnmeasuredPageID = (state: AppState): string => getUnmeasuredPage(state)?.planeID ?? '';

export const getActivePlaneID = (state: AppState) => state.space.activePlaneID;
export const getIsolatePlane = (state: AppState) => state.space.isolatePlane;
export const getLastClosedPlane = (state: AppState) => state.space.lastClosedPlane;

export const getSelectedPlaneIDs = (state: AppState): string[] => state.space.selectedPlaneIDs;
export const getDraggingSelection = (state: AppState): boolean => state.space.draggingSelection;
/** Spatial undo/redo availability (`canUndo`, `canRedo`, depths), maintained by the history middleware. */
export const getHistory = (state: AppState) => state.space.history;
export const getBookmarks = (state: AppState) => state.space.bookmarks;
export const getHome = (state: AppState) => state.space.home;
export const getLayoutTransition = (state: AppState): number => state.space.layoutTransition;
export const getCulled = (state: AppState) => state.space.culled;

const NO_LINEAGE: ReadonlySet<string> = new Set();

/**
 * THE LINEAGE of the docked page (the page presentation): the page, its ancestors (the trail back
 * to the root) and its own descendants — what stays visible while the camera is docked on it (or a
 * swing is docking); every other plane is set ASIDE. Empty when nothing is docked. Derived like
 * the docked state, recomputed only when the docked page or the tree changes.
 */
export const getDockedLineage = createSharedSelector(
    [getDockedPlaneID, getTree, getDockingConfiguration],
    (docked, tree, docking): ReadonlySet<string> => {
        if (!docked || docking?.aside === 'none') {
            return NO_LINEAGE;
        }
        const lineage = new Set<string>();
        for (const ancestor of spaceEngine.location.computePath(tree as any, docked)) {
            lineage.add(ancestor.planeID);
        }
        const page = spaceEngine.tree.logic.getTreePlaneByID(tree as any, docked);
        if (page) {
            lineage.add(page.planeID);
            spaceEngine.tree.fields.collectPlaneIDs(page.children ?? [], lineage);
        }
        return lineage;
    },
);

/** Factory: one memoized "is THIS plane set aside" selector per plane (in the tree, outside the docked lineage). */
export const makeGetIsPlaneAside = () => createPlaneSelector(
    [
        getDockedLineage,
        getPlaneIndex,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    (lineage, index, planeID): boolean => !!planeID && lineage.size > 0 && index.has(planeID) && !lineage.has(planeID),
);

export type PlaneCullingState = 'visible' | 'hidden' | 'frozen' | 'detached';

const EMPTY_SET: ReadonlySet<string> = new Set();

/** The culling pass's lists as sets — one per pass, shared by every plane's selector (O(1) per plane). */
export const getCulledSets = createSharedSelector(
    [getCulled],
    (culled): { hidden: ReadonlySet<string>; frozen: ReadonlySet<string>; detached: ReadonlySet<string> } => ({
        hidden: culled?.hidden?.length ? new Set(culled.hidden) : EMPTY_SET,
        frozen: culled?.frozen?.length ? new Set(culled.frozen) : EMPTY_SET,
        detached: culled?.detached?.length ? new Set(culled.detached) : EMPTY_SET,
    }),
);

/** How one plane is culled: `detached` (its content gone or retained) over `hidden` over `frozen`. */
export const planeCullingState = (
    sets: ReturnType<typeof getCulledSets>,
    planeID: string | undefined,
): PlaneCullingState => {
    if (!planeID) {
        return 'visible';
    }
    if (sets.detached.has(planeID)) {
        return 'detached';
    }
    if (sets.hidden.has(planeID)) {
        return 'hidden';
    }
    if (sets.frozen.has(planeID)) {
        return 'frozen';
    }
    return 'visible';
};

/** Factory: one memoized "how is THIS plane culled" selector per plane. */
export const makeGetPlaneCulling = () => createPlaneSelector(
    [
        getCulledSets,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    planeCullingState,
);

/**
 * Factory for a memoized "is THIS plane selected" selector. One per connected plane (via `connect`'s
 * `makeMapStateToProps` form), so each plane reads a stable boolean and re-renders only when its own
 * selected-ness flips — not whenever any other plane's selection changes.
 */
export const makeGetIsPlaneSelected = () => createPlaneSelector(
    [
        getSelectedPlaneIDs,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    (selectedPlaneIDs, planeID) => (planeID
        ? selectedPlaneIDs.includes(planeID)
        : false),
);


// Normalized `planeID -> node` index, rebuilt ONLY when the tree reference changes (so it is
// NOT recomputed during the per-frame transform dispatches of an orbit/pan/zoom gesture, which
// leave `state.space.tree` untouched). Because tree mutations are structurally shared
// (`updateTreePlane`), an unchanged plane keeps the SAME node reference across rebuilds.
const buildPlaneIndex = (
    tree: TreePlane[],
): Map<string, TreePlane> => {
    const index = new Map<string, TreePlane>();
    const walk = (planes: TreePlane[]) => {
        for (const plane of planes) {
            if (plane.planeID) {
                index.set(plane.planeID, plane);
            }
            if (plane.children && plane.children.length > 0) {
                walk(plane.children);
            }
        }
    };
    walk(tree);
    return index;
};

export const getPlaneIndex = createSharedSelector(
    [getTree],
    buildPlaneIndex,
);

/** The parent of the docked page, `''` for a root or when nothing is docked (the rail's back control). */
export const getDockedParentPlaneID = createSharedSelector(
    [getDockedPlaneID, getPlaneIndex],
    (docked, index): string => (docked ? (index.get(docked)?.parentPlaneID ?? '') : ''),
);


/**
 * Factory for a PER-INSTANCE memoized "resolve a plane node by id" selector. Use one per
 * connected component (via `connect`'s `makeMapStateToProps` factory form) so each plane's
 * lookup is an O(1) `Map.get` off the shared, memoized index — instead of every plane walking
 * the whole tree on every dispatch (which made the orbit hot path O(n²)). Returns a STABLE
 * node reference for an unchanged plane, so `connect` can bail out of its re-render.
 */
export const makeGetTreePlaneByID = () => createPlaneSelector(
    [
        getPlaneIndex,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    (index, planeID) => (planeID ? index.get(planeID) : undefined),
);


// #region link graph
export const getPlaneLinks = (state: AppState): PlaneLink[] => state.space.links;

/**
 * Factory for a memoized "links pointing TO this plane" selector (backlinks). One per connected
 * component (via `connect`'s `makeMapStateToProps` form). Recomputes only when `links` or the id
 * changes — NOT during the per-frame transform dispatches of an orbit (which leave `links` alone).
 */
export const makeGetBacklinks = () => createPlaneSelector(
    [
        getPlaneLinks,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    (links, planeID) => (planeID
        ? links.filter(link => link.targetPlaneID === planeID)
        : []),
);

/**
 * Factory for a memoized "all edges incident to this plane" selector (either direction).
 */
export const makeGetLinksForPlane = () => createPlaneSelector(
    [
        getPlaneLinks,
        (_state: AppState, planeID: string | undefined) => planeID,
    ],
    (links, planeID) => (planeID
        ? links.filter(link =>
            link.sourcePlaneID === planeID
            || link.targetPlaneID === planeID)
        : []),
);
// #endregion link graph
// #endregion module
