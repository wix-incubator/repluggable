import _ from 'lodash'
import { AnySlotKey, AppHost, EntryPoint, Shell, SlotKey } from '../src/API'
import { createAppHost } from '../src/appHost'
import { PrivateThrottledStore } from '../src/throttledStore'
import { emptyLoggerOptions } from '../testKit'

// Pins what the host does while it installs entry points in several passes:
// which entry point functions it calls and in what order, what it reports to listeners,
// the list of entry points that are still waiting, and the set of installed shells.
// The snapshot was recorded before the install pass and the installed shells reducer
// were changed for speed, so the test fails if such a change alters any of it.

const ENTRY_POINTS_COUNT = 24
// these entry points never contribute their API, so the entry points that depend on them never become ready
const NEVER_CONTRIBUTING = [11, 19]

const createRandom = (seed: number) => () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const shuffle = <T>(random: () => number, items: T[]): T[] => {
    const result = [...items]
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        const item = result[i]
        result[i] = result[j]
        result[j] = item
    }
    return result
}

type ContributeMode = 'attach' | 'extend' | 'late' | 'never'

interface LateContribution {
    name: string
    contribute(): void
}

const createScenario = () => {
    const random = createRandom(1302)
    const trace: string[] = []
    const lateContributions: LateContribution[] = []

    const isPublic = (index: number) => index % 5 === 0
    const apiName = (index: number) => `API_${index}`
    const apiKeys: SlotKey<{ index: number }>[] = _.times(ENTRY_POINTS_COUNT, index =>
        isPublic(index) ? { name: apiName(index), public: true } : { name: apiName(index) }
    )
    // an entry point from another bundle has its own key object for a public API
    const dependencyKey = (index: number): AnySlotKey =>
        isPublic(index) && random() < 0.5 ? { name: apiName(index), public: true } : apiKeys[index]

    const contributeMode = (index: number): ContributeMode => {
        if (_.includes(NEVER_CONTRIBUTING, index)) {
            return 'never'
        }
        return (['attach', 'attach', 'extend', 'late', 'attach', 'extend'] as ContributeMode[])[index % 6]
    }

    const createEntryPoint = (index: number): EntryPoint => {
        const name = `ENTRY_POINT_${index}`
        // only entry points with a lower index, so that there is no dependency cycle
        const dependencies = _.times(Math.min(index, Math.floor(random() * 4)), () => Math.floor(random() * index))
        const dependencyKeys = _.uniq(dependencies).map(dependencyKey)
        const mode = contributeMode(index)
        const contribute = (shell: Shell) => {
            trace.push(`contributeAPI ${apiName(index)}`)
            shell.contributeAPI(apiKeys[index], () => ({ index }))
        }

        const entryPoint: EntryPoint = {
            name,
            declareAPIs() {
                return [apiKeys[index]]
            },
            attach(shell: Shell) {
                trace.push(`attach ${name}`)
                if (mode === 'attach') {
                    contribute(shell)
                }
                if (mode === 'late') {
                    lateContributions.push({ name, contribute: () => contribute(shell) })
                }
            },
            extend(shell: Shell) {
                trace.push(`extend ${name}`)
                if (mode === 'extend') {
                    contribute(shell)
                }
            }
        }

        if (index % 7 === 3) {
            // an entry point without getDependencyAPIs
            return entryPoint
        }
        return {
            ...entryPoint,
            getDependencyAPIs() {
                trace.push(`getDependencyAPIs ${name}`)
                // an entry point may return nothing
                return index % 7 === 5 && dependencyKeys.length === 0 ? (undefined as any) : dependencyKeys
            }
        }
    }

    const entryPoints = shuffle(random, _.times(ENTRY_POINTS_COUNT, createEntryPoint))

    return { random, trace, lateContributions, entryPoints }
}

describe('App Host install order', () => {
    it('should keep the calls, notifications, unready list and installed shells of a multi pass install', async () => {
        const { random, trace, lateContributions, entryPoints } = createScenario()

        const names = (items: EntryPoint[]) => items.map(({ name }) => name).join(' ')
        const traceState = (host: AppHost, step: string) => {
            const installed = (host.getStore().getState() as any).$installedShells.installedShells
            trace.push(`== ${step}`)
            trace.push(`unready: ${names(globalThis.repluggableAppDebug.utils.unReadyEntryPoints())}`)
            trace.push(`installed: ${Object.keys(installed).join(' ')}`)
            trace.push(`added shells: ${[...globalThis.repluggableAppDebug.addedShells.keys()].join(' ')}`)
        }
        const listen = (host: AppHost) => {
            host.onShellsChanged(shellNames => trace.push(`shells changed: ${shellNames.join(' ')}`))
            host.onDeclarationsChanged(() => trace.push('declarations changed'))
            ;(host.getStore() as PrivateThrottledStore).syncSubscribe(() => trace.push('store changed'))
        }

        // 1. initial packages, some of them as a package of several entry points
        trace.push('== create host')
        const host = createAppHost([entryPoints.slice(0, 4), entryPoints[4], entryPoints.slice(5, 9)], emptyLoggerOptions)
        listen(host)
        traceState(host, 'host created')

        // 2. packages added one call at a time
        trace.push('== addShells 9..12')
        await host.addShells(entryPoints.slice(9, 13))
        traceState(host, 'added 9..12')

        // 3. an entry point that adds more entry points while it is being installed
        const installer: EntryPoint = {
            name: 'INSTALLER',
            attach(shell: Shell) {
                trace.push('attach INSTALLER')
                void shell.addShells([entryPoints.slice(13, 17)])
            },
            extend(shell: Shell) {
                trace.push('extend INSTALLER')
                void shell.addShells(entryPoints.slice(17, 20))
            }
        }
        trace.push('== addShells INSTALLER')
        await host.addShells([installer])
        traceState(host, 'added INSTALLER')

        trace.push('== addShells 20..23')
        await host.addShells([entryPoints.slice(20, 22), entryPoints.slice(22)])
        traceState(host, 'added 20..23')

        // 4. APIs that arrive later, each one outside of an install pass
        let contributed = 0
        while (contributed < lateContributions.length) {
            // contributions that became possible during the previous one are picked up by the loop condition
            const index = contributed + Math.floor(random() * (lateContributions.length - contributed))
            const next = lateContributions[index]
            lateContributions[index] = lateContributions[contributed]
            lateContributions[contributed] = next
            contributed++

            trace.push(`== late contribution of ${next.name}`)
            next.contribute()
            traceState(host, `after late contribution of ${next.name}`)
        }

        // 5. removal, which also moves the dependent entry points back to the unready list
        const removedName = names(entryPoints.filter(({ name }) => host.hasShell(name) && name !== 'ENTRY_POINT_0').slice(0, 1))
        trace.push(`== removeShells ${removedName}`)
        await host.removeShells([removedName])
        traceState(host, `removed ${removedName}`)

        // the scenario is only useful when it has several passes, late contributions and entry points that stay unready
        expect(lateContributions.length).toBeGreaterThan(2)
        expect(globalThis.repluggableAppDebug.utils.unReadyEntryPoints().length).toBeGreaterThan(0)
        expect(trace.filter(line => line.startsWith('extend ')).length).toBeGreaterThan(12)

        expect(trace).toMatchSnapshot()
    })
})
