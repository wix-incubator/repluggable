import { Action, AnyAction, ReducersMapObject } from 'redux'

export interface ShellToggleSet {
    [name: string]: boolean
}

export interface InstalledShellsState {
    readonly installedShells: ShellToggleSet
}

export interface UpdateInstalledShellsAction extends Action {
    readonly updates: ShellToggleSet
}

const UPDATE_INSTALLED_SHELLS_ACTION = '$installedShells/update'

export const contributeInstalledShellsState = (): ReducersMapObject => {
    return {
        $installedShells: installedShellsReducer
    }
}

const selectRootState = (state: any): InstalledShellsState => state.$installedShells

export const InstalledShellsSelectors = {
    getInstalledShellsSet(state: any): ShellToggleSet {
        return selectRootState(state).installedShells
    }
}

export const InstalledShellsActions = {
    updateInstalledShells: (updates: ShellToggleSet): UpdateInstalledShellsAction => {
        return {
            type: UPDATE_INSTALLED_SHELLS_ACTION,
            updates
        }
    }
}

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key)

// lodash's `_.pickBy` never copies these keys (see `baseSet`), so a plain loop has to skip them as well
// tslint:disable-next-line:ter-no-proto
const isKeyDroppedByPickBy = (key: string): boolean => key === '__proto__' || key === 'constructor' || key === 'prototype'

/**
 * Same result as `_.pickBy(_.assign({}, currentlyInstalled, updates), _.identity)`, which this function used to be:
 * the own keys of `currentlyInstalled` (in their order) followed by the new keys of `updates` (in their order),
 * a value from `updates` wins, and only truthy values are kept. Always returns a new object.
 *
 * It is written as two plain loops because this reducer runs on every `addShells` and every late `contributeAPI`,
 * and the lodash version walks each key through `castPath`/`baseSet`, which is slow on a host with many shells.
 */
const toggleInstalledShells = (currentlyInstalled: ShellToggleSet, updates: ShellToggleSet): ShellToggleSet => {
    const result: ShellToggleSet = {}
    const current: ShellToggleSet = currentlyInstalled || {}
    const changes: ShellToggleSet = updates || {}

    for (const name of Object.keys(current)) {
        const value = hasOwn(changes, name) ? changes[name] : current[name]
        if (value && !isKeyDroppedByPickBy(name)) {
            result[name] = value
        }
    }
    for (const name of Object.keys(changes)) {
        if (!hasOwn(current, name)) {
            const value = changes[name]
            if (value && !isKeyDroppedByPickBy(name)) {
                result[name] = value
            }
        }
    }

    return result
}

export const installedShellsReducer = (state: InstalledShellsState = { installedShells: {} }, action: AnyAction): InstalledShellsState => {
    switch (action.type) {
        case UPDATE_INSTALLED_SHELLS_ACTION:
            return {
                ...state,
                installedShells: toggleInstalledShells(state.installedShells, action.updates)
            }
    }

    return state
}
