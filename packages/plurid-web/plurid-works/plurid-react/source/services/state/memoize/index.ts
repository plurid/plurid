// #region module
export interface BoundedMemoizeOptions {
    /** How many answers it keeps, the latest first; 1 by default. */
    maxSize?: number;
}

type AnyFunction = (...values: any[]) => any;

interface Answer {
    values: ArrayLike<unknown>;
    result: unknown;
}

const sameValues = (
    left: ArrayLike<unknown>,
    right: ArrayLike<unknown>,
): boolean => {
    if (left.length !== right.length) {
        return false;
    }
    for (let index = 0; index < left.length; index++) {
        if (left[index] !== right[index]) {
            return false;
        }
    }
    return true;
};

/**
 * A MEMO FOR THE FRAME'S HOT PATH (2026-12-22). A selector's arguments change on every camera frame
 * and are the same for every plane within it, so nearly every call either matches the latest answer
 * or matches none. Reselect's two memos both paid for more: the default one keys each call in a tree
 * of `WeakMap`s, a new node per selector, plane and frame; its LRU searches through closures. This one
 * compares the latest answer in a plain loop, then the few before it, one for each engine a page may
 * hold.
 */
export const boundedMemoize = <Function_ extends AnyFunction>(
    compute: Function_,
    options: BoundedMemoizeOptions = {},
): Function_ & { clearCache: () => void } => {
    const maxSize = options.maxSize ?? 1;
    let answers: Answer[] = [];

    function memoized(): unknown {
        // `arguments`, not a rest array: a call that matches allocates nothing
        // eslint-disable-next-line prefer-rest-params
        const values = arguments;
        for (let index = 0; index < answers.length; index++) {
            const answer = answers[index];
            if (!sameValues(answer.values, values)) {
                continue;
            }
            if (index > 0) {
                answers.splice(index, 1);
                answers.unshift(answer);
            }
            return answer.result;
        }
        const result = compute(...values);
        if (maxSize === 1) {
            answers[0] = { values, result };
        } else {
            answers.unshift({ values, result });
            if (answers.length > maxSize) {
                answers.pop();
            }
        }
        return result;
    }

    return Object.assign(memoized as unknown as Function_, {
        clearCache: () => {
            answers = [];
        },
    });
};
// #endregion module
