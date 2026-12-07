import _ from 'lodash'
import { AnySlotKey, EntryPoint } from '../src/API'
import { isEveryDependency, nextUnReadyEntryPoints, partitionEntryPoints } from '../src/appHostUtils'

// These helpers replaced lodash calls in the install pass of the host.
// Each test runs the helper and the lodash expression it replaced on the same input and expects the same output.

const createRandom = (seed: number) => () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const createEntryPoints = (count: number): EntryPoint[] => _.times(count, i => ({ name: `ENTRY_POINT_${i}` }))

const randomItems = <T>(random: () => number, pool: T[], count: number): T[] =>
    _.times(count, () => pool[Math.floor(random() * pool.length)])

const expectSameItems = <T>(actual: T[], expected: T[]) => {
    expect(actual.length).toBe(expected.length)
    expected.forEach((item, index) => expect(actual[index]).toBe(item))
}

describe('appHostUtils', () => {
    describe('nextUnReadyEntryPoints', () => {
        const lodashNextUnReady = (unReady: EntryPoint[], ready: EntryPoint[], currentUnReady: EntryPoint[]) =>
            _.union(_.difference(unReady, ready), currentUnReady)

        const expectSameAsLodash = (unReady: EntryPoint[], ready: EntryPoint[], currentUnReady: EntryPoint[]) => {
            const inputs = [[...unReady], [...ready], [...currentUnReady]]
            const actual = nextUnReadyEntryPoints(unReady, ready, currentUnReady)

            expectSameItems(actual, lodashNextUnReady(unReady, ready, currentUnReady))
            // a new array, and the inputs are left as they were
            expect(actual).not.toBe(unReady)
            expect(actual).not.toBe(currentUnReady)
            expectSameItems(unReady, inputs[0])
            expectSameItems(ready, inputs[1])
            expectSameItems(currentUnReady, inputs[2])
        }

        it('should keep the order when all entry points stay unready', () => {
            const [a, b, c] = createEntryPoints(3)
            // late contributeAPI: the pass gets the stored list itself
            expectSameAsLodash([a, b, c], [], [a, b, c])
        })

        it('should remove ready entry points and append the new unready ones', () => {
            const [a, b, c, d, e] = createEntryPoints(5)
            expectSameAsLodash([a, b, c], [b], [a, c])
            expectSameAsLodash([a, b, c], [d], [e])
            expectSameAsLodash([], [a, b], [c, d])
            expectSameAsLodash([a, b], [a, b], [])
            expectSameAsLodash([], [], [])
        })

        it('should keep an entry point once, at its first position', () => {
            const [a, b, c] = createEntryPoints(3)
            expectSameAsLodash([a, b, a, c, b], [], [c, a])
            expectSameAsLodash([a, b], [], [c, c, b, c])
            // lodash does not remove ready entry points from the second list
            expectSameAsLodash([a, b], [a, c], [c, a])
        })

        // lodash switches to a Set based implementation at 200 items, so both sides of that size are covered
        it.each([
            ['small', 12, 8, 300],
            ['medium', 150, 120, 60],
            ['large', 450, 600, 30]
        ])('should match lodash for random %s lists', (_name, maxLength, poolSize, runs) => {
            const random = createRandom(maxLength as number)
            const pool = createEntryPoints(poolSize as number)
            const randomLength = () => Math.floor(random() * ((maxLength as number) + 1))

            _.times(runs as number, () => {
                expectSameAsLodash(
                    randomItems(random, pool, randomLength()),
                    randomItems(random, pool, randomLength()),
                    randomItems(random, pool, randomLength())
                )
            })
        })
    })

    describe('partitionEntryPoints', () => {
        it('should match lodash and call the predicate once per entry point, in order', () => {
            const random = createRandom(7)
            const pool = createEntryPoints(40)

            _.times(200, () => {
                const entryPoints = randomItems(random, pool, Math.floor(random() * 60))
                const answers = entryPoints.map(() => random() < 0.5)

                const createPredicate = (calls: EntryPoint[]) => (entryPoint: EntryPoint) => {
                    calls.push(entryPoint)
                    return answers[calls.length - 1]
                }
                const actualCalls: EntryPoint[] = []
                const expectedCalls: EntryPoint[] = []

                const [actualReady, actualUnReady] = partitionEntryPoints(entryPoints, createPredicate(actualCalls))
                const [expectedReady, expectedUnReady] = _.partition(entryPoints, createPredicate(expectedCalls))

                expectSameItems(actualReady, expectedReady)
                expectSameItems(actualUnReady, expectedUnReady)
                expectSameItems(actualCalls, expectedCalls)
                expectSameItems(actualCalls, entryPoints)
            })
        })

        it('should return two empty lists for no entry points', () => {
            expect(partitionEntryPoints([], () => true)).toEqual([[], []])
        })
    })

    describe('isEveryDependency', () => {
        const keys: AnySlotKey[] = _.times(6, i => ({ name: `API_${i}` }))

        const expectSameAsLodash = (dependencies: any, readyKeys: AnySlotKey[]) => {
            const createPredicate = (calls: any[]) => (key: AnySlotKey) => {
                calls.push(key)
                return _.includes(readyKeys, key)
            }
            const actualCalls: any[] = []
            const expectedCalls: any[] = []

            const actual = isEveryDependency(dependencies, createPredicate(actualCalls))
            const expected = _.every(dependencies, createPredicate(expectedCalls))

            expect(actual).toBe(expected)
            // same keys checked, in the same order, with the same early exit
            expectSameItems(actualCalls, expectedCalls)
        }

        it('should match lodash for arrays of dependencies', () => {
            const random = createRandom(11)

            _.times(500, () => {
                const dependencies = randomItems(random, keys, Math.floor(random() * 8))
                const readyKeys = keys.filter(() => random() < 0.7)
                expectSameAsLodash(dependencies, readyKeys)
            })
        })

        it('should stop at the first dependency that is not ready', () => {
            const calls: AnySlotKey[] = []
            const result = isEveryDependency([keys[0], keys[1], keys[2]], key => {
                calls.push(key)
                return key !== keys[1]
            })

            expect(result).toBe(false)
            expect(calls).toEqual([keys[0], keys[1]])
        })

        it('should treat a falsy answer as not ready', () => {
            // the host passes `ready || (cyclicMode && ...)`, which is `undefined` at runtime when the option is not set
            const notReady = () => undefined

            expect(isEveryDependency([keys[0]], notReady)).toBe(false)
            expect(_.every([keys[0]], notReady as any)).toBe(false)
        })

        it('should match lodash when there are no dependencies', () => {
            expectSameAsLodash(undefined, keys)
            expectSameAsLodash(null, keys)
            expectSameAsLodash(false, keys)
            expectSameAsLodash([], keys)
        })

        it('should match lodash when the dependencies are not an array', () => {
            const sparse = [keys[0], , keys[1]] // tslint:disable-line:no-sparse-arrays

            expectSameAsLodash(sparse, keys)
            expectSameAsLodash({ first: keys[0], second: keys[1] }, keys)
            expectSameAsLodash({ first: keys[0], second: keys[1] }, [keys[0]])
            expectSameAsLodash({ 0: keys[0], 1: keys[1], length: 2 }, [keys[1]])
            expectSameAsLodash(new Set([keys[0]]), [])
            expectSameAsLodash('ab', keys)
        })
    })
})
