import _ from 'lodash'
import {
    InstalledShellsActions,
    installedShellsReducer,
    InstalledShellsSelectors,
    InstalledShellsState,
    ShellToggleSet
} from '../src/installedShellsState'

const initialState: InstalledShellsState = {
    installedShells: {
        shellA: true,
        shellB: true
    }
}

const shellsToggleSet: ShellToggleSet = {
    shellB: false,
    shellC: true
}

const expectedState: InstalledShellsState = {
    installedShells: {
        shellA: true,
        shellC: true
    }
}

describe('Installed Shells State', () => {
    it('should toggle shells according to shell toggles', () => {
        const actualState = installedShellsReducer(initialState, InstalledShellsActions.updateInstalledShells(shellsToggleSet))

        expect(actualState).toEqual(expectedState)
    })

    it('should select installed shells from state', () => {
        const rootState = { $installedShells: initialState }
        expect(InstalledShellsSelectors.getInstalledShellsSet(rootState)).toEqual(initialState.installedShells)
    })

    describe('same result as the lodash merge it replaced', () => {
        // the reducer used to compute the next set with this expression
        const lodashToggle = (currentlyInstalled: any, updates: any): ShellToggleSet =>
            _.pickBy(_.assign({}, currentlyInstalled, updates), _.identity)

        const reduce = (currentlyInstalled: any, updates: any): ShellToggleSet =>
            installedShellsReducer({ installedShells: currentlyInstalled }, InstalledShellsActions.updateInstalledShells(updates))
                .installedShells

        const expectSameAsLodash = (currentlyInstalled: any, updates: any) => {
            const actual = reduce(currentlyInstalled, updates)
            const expected = lodashToggle(currentlyInstalled, updates)

            // same keys in the same order, and the same values
            expect(Object.keys(actual)).toEqual(Object.keys(expected))
            Object.keys(expected).forEach(name => expect(actual[name]).toBe(expected[name]))
            expect(Object.getPrototypeOf(actual)).toBe(Object.prototype)
        }

        const createRandom = (seed: number) => () => {
            // mulberry32
            seed = (seed + 0x6d2b79f5) | 0
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }

        const names = [
            ..._.times(40, i => `shell-${i}`),
            // integer-like keys are ordered by the engine before the other keys
            '10',
            '2',
            '007',
            '',
            'toString',
            'hasOwnProperty',
            // lodash does not copy these three
            'constructor',
            'prototype',
            // tslint:disable-next-line:ter-no-proto
            '__proto__'
        ]
        const values = [true, true, true, false, false, 1, 0, 'yes', '', null, undefined, NaN]

        const randomToggleSet = (random: () => number, maxSize: number): any => {
            const result = {}
            _.times(Math.floor(random() * (maxSize + 1)), () => {
                const name = names[Math.floor(random() * names.length)]
                const value = values[Math.floor(random() * values.length)]
                // defineProperty, so that '__proto__' becomes an own key
                Object.defineProperty(result, name, { value, enumerable: true, writable: true, configurable: true })
            })
            return result
        }

        it('should keep keys, key order and values for random toggle sets', () => {
            const random = createRandom(20261207)
            _.times(3000, () => {
                expectSameAsLodash(randomToggleSet(random, 30), randomToggleSet(random, 30))
            })
        })

        it('should keep the result for the calls that the host makes', () => {
            const installed = _.fromPairs(_.times(500, i => [`shell-${i}`, true]))

            // addShells: all installed names again, plus the new ones
            expectSameAsLodash(installed, { ...installed, 'new-shell-1': true, 'new-shell-2': true })
            // late contributeAPI that did not make any entry point ready
            expectSameAsLodash(installed, {})
            // removeShells
            expectSameAsLodash(installed, { 'shell-3': false, 'shell-499': false, 'not-installed': false })
            // first install
            expectSameAsLodash({}, installed)
        })

        it('should keep the result for missing sets', () => {
            expectSameAsLodash({ a: true }, undefined)
            expectSameAsLodash({ a: true }, null)
            expectSameAsLodash(undefined, { a: true, b: false })
            expectSameAsLodash(null, undefined)
        })

        it('should ignore inherited and symbol keys', () => {
            const inherited = Object.create({ inherited: true })
            inherited.own = true
            inherited[Symbol('symbol')] = true

            expectSameAsLodash(inherited, { b: true })
            expectSameAsLodash({ a: true }, inherited)
        })

        it('should return a new state and a new set on every update, also when nothing changed', () => {
            const state: InstalledShellsState = { installedShells: { shellA: true } }
            const nextState = installedShellsReducer(state, InstalledShellsActions.updateInstalledShells({}))

            expect(nextState).not.toBe(state)
            expect(nextState.installedShells).not.toBe(state.installedShells)
            expect(nextState).toEqual(state)
        })

        it('should not change the previous set or the updates', () => {
            const installed = { shellA: true, shellB: true }
            const updates = { shellB: false, shellC: true }

            reduce(installed, updates)

            expect(installed).toEqual({ shellA: true, shellB: true })
            expect(updates).toEqual({ shellB: false, shellC: true })
        })
    })
})
