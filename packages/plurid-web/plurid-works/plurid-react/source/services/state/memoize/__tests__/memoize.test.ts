import { boundedMemoize } from '..';

describe('boundedMemoize', () => {
    it('answers from the latest call, and computes again when an argument changes', () => {
        const compute = jest.fn((left: number, right: number) => left + right);
        const add = boundedMemoize(compute);
        expect([add(1, 2), add(1, 2), add(2, 2), add(1, 2)]).toEqual([3, 3, 4, 3]);
        expect(compute).toHaveBeenCalledTimes(3);
    });

    it('keeps the answers used last, up to its size', () => {
        const compute = jest.fn((value: string) => ({ value }));
        const box = boundedMemoize(compute, { maxSize: 2 });
        const a = box('a');
        box('b');
        expect(box('a')).toBe(a);
        // 'b' is the one used longest ago
        box('c');
        expect(box('a')).toBe(a);
        expect(compute).toHaveBeenCalledTimes(3);
        box('b');
        expect(compute).toHaveBeenCalledTimes(4);
    });

    it('tells calls with a different number of arguments apart', () => {
        const count = boundedMemoize((...values: unknown[]) => values.length);
        expect([count(undefined), count(), count(undefined, undefined)]).toEqual([1, 0, 2]);
    });

    it('remembers nothing of a call that threw, and forgets when cleared', () => {
        let fail = true;
        const compute = jest.fn((value: number) => {
            if (fail) {
                throw new Error('not yet');
            }
            return value;
        });
        const read = boundedMemoize(compute);
        expect(() => read(1)).toThrow('not yet');
        fail = false;
        expect(read(1)).toBe(1);
        read.clearCache();
        expect(read(1)).toBe(1);
        expect(compute).toHaveBeenCalledTimes(3);
    });
});
