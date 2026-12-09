import { AnyEntryPoint, AnySlotKey, EntryPoint } from './API'

import _ from 'lodash'

export const dependentAPIs = (entryPoint: AnyEntryPoint): AnySlotKey[] => {
    return _.chain(entryPoint).invoke('getDependencyAPIs').defaultTo([]).value()
}

export const declaredAPIs = (entryPoint: AnyEntryPoint): AnySlotKey[] => {
    return _.chain(entryPoint).invoke('declareAPIs').defaultTo([]).value()
}

/**
 * Same result as `_.every(dependencies, isReady)`.
 * An array (what `getDependencyAPIs` returns) takes a plain loop, in the same order and with the same early exit.
 * Anything else (no `getDependencyAPIs`, or a non-array return value) still goes through lodash.
 */
export const isEveryDependency = (dependencies: AnySlotKey[] | undefined, isReady: (key: AnySlotKey) => boolean | undefined): boolean => {
    if (!Array.isArray(dependencies)) {
        return _.every(dependencies, isReady as (key: AnySlotKey) => boolean)
    }
    const count = dependencies.length
    for (let i = 0; i < count; i++) {
        if (!isReady(dependencies[i])) {
            return false
        }
    }
    return true
}

/**
 * Same result as `_.partition(entryPoints, isReady)`: calls `isReady` once per entry point, in order.
 */
export const partitionEntryPoints = (
    entryPoints: EntryPoint[],
    isReady: (entryPoint: EntryPoint) => boolean
): [EntryPoint[], EntryPoint[]] => {
    const ready: EntryPoint[] = []
    const unReady: EntryPoint[] = []
    const count = entryPoints.length
    for (let i = 0; i < count; i++) {
        const entryPoint = entryPoints[i]
        if (isReady(entryPoint)) {
            ready.push(entryPoint)
        } else {
            unReady.push(entryPoint)
        }
    }
    return [ready, unReady]
}

/**
 * Same result as `_.union(_.difference(unReadyEntryPoints, readyEntryPoints), currentUnReadyEntryPoints)`:
 * the entry points that are still not ready, without the ones that just became ready, followed by the new
 * unready ones, each entry point once, at its first position. Always returns a new array.
 *
 * lodash compares every pair of entry points here (until an array reaches 200 items),
 * and this runs on every install pass. A `Set` gives the same answer in one pass, because both compare by reference.
 */
export const nextUnReadyEntryPoints = (
    unReadyEntryPoints: EntryPoint[],
    readyEntryPoints: EntryPoint[],
    currentUnReadyEntryPoints: EntryPoint[]
): EntryPoint[] => {
    const ready = new Set(readyEntryPoints)
    const seen = new Set<EntryPoint>()
    const result: EntryPoint[] = []

    const unReadyCount = unReadyEntryPoints.length
    for (let i = 0; i < unReadyCount; i++) {
        const entryPoint = unReadyEntryPoints[i]
        if (!ready.has(entryPoint) && !seen.has(entryPoint)) {
            seen.add(entryPoint)
            result.push(entryPoint)
        }
    }
    const currentUnReadyCount = currentUnReadyEntryPoints.length
    for (let i = 0; i < currentUnReadyCount; i++) {
        const entryPoint = currentUnReadyEntryPoints[i]
        if (!seen.has(entryPoint)) {
            seen.add(entryPoint)
            result.push(entryPoint)
        }
    }

    return result
}
