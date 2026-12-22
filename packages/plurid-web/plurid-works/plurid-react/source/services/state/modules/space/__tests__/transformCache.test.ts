import { getDockedPlaneID, getTransform, makeGetIsPlaneSelected, makeGetPlaneCulling } from '../selectors';
import { reducer } from '../index';
import type { AppState } from '../../../store';

it('keeps stable transform results without retaining every previous camera position', () => {
    const space = reducer(undefined, { type: '@@init' });
    const state = { space } as AppState;
    getTransform.clearCache();
    getTransform.memoizedResultFunc.clearCache();
    const first = getTransform(state);
    expect(getTransform({ ...state })).toBe(first);
    for (let index = 1; index <= 100; index++) {
        getTransform({ ...state, space: { ...space, camera: { ...space.camera, scale: space.camera.scale + index } } });
    }
    const revisited = getTransform({ ...state });
    expect(revisited).toEqual(first);
    expect(revisited).not.toBe(first);
    expect(getTransform(state)).toBe(revisited);
});

describe('the planes\' selectors while the camera moves', () => {
    const moving = () => {
        const space = reducer(undefined, { type: '@@init' });
        return (index: number): AppState => ({
            space: { ...space, camera: { ...space.camera, yaw: index } },
            configuration: {},
        } as unknown as AppState);
    };

    it('compute a plane\'s answer once, however many frames pass', () => {
        const frame = moving();
        const culling = makeGetPlaneCulling();
        const selected = makeGetIsPlaneSelected();
        for (let index = 0; index < 200; index++) {
            const state = frame(index);
            expect(culling(state, 'a')).toBe('visible');
            expect(selected(state, 'a')).toBe(false);
        }
        expect(culling.recomputations()).toBe(1);
        expect(selected.recomputations()).toBe(1);
    });

    it('keep a plane\'s last answer only, and a shared one for each engine of the page', () => {
        // the default memo keeps an entry for each state it was ever asked about
        expect(makeGetPlaneCulling().argsMemoize).toBe(getTransform.argsMemoize);
        const frames = [moving()(1), moving()(2), moving()(3)];
        getDockedPlaneID.clearCache();
        frames.forEach((state) => getDockedPlaneID(state));
        const before = getDockedPlaneID.recomputations();
        for (let index = 0; index < 10; index++) {
            frames.forEach((state) => getDockedPlaneID(state));
        }
        expect(getDockedPlaneID.recomputations()).toBe(before);
    });
});
