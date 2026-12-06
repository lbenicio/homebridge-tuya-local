import type { DPSState, LinkedSwitchGroup, LinkedSwitchMember, Logger, TuyaDeviceConfig } from './types'

type LinkedDevice = {
  context: { id: string; name?: string }
  connected: boolean
  state: DPSState
  update: (dps: DPSState) => boolean | undefined
  on: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
  off?: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
  removeListener?: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
}

type BoundMember = LinkedSwitchMember & { dp: string }
type Listener = (changes: DPSState, state: DPSState) => void
type PendingUpdate = { token: symbol; value: unknown }

const RELAY_ECHO_TIMEOUT_MS = 2000
const RELAY_CHANGE_WINDOW_MS = 2000
const RELAY_CHANGE_LIMIT = 6
const RELAY_PAUSE_MS = 30_000

export function createSameNameLightGroups(devices: TuyaDeviceConfig[] | undefined): LinkedSwitchGroup[] {
  const devicesByName = new Map<string, TuyaDeviceConfig[]>()

  for (const device of devices || []) {
    const name = typeof device.name === 'string' ? device.name.trim() : ''
    const type = String(device.type || '')
      .trim()
      .toLowerCase()
    const deviceId = String(device.id || '').trim()
    if (!name || !deviceId || device.disabled || device.hideFromHome || device.excludeFromRelayGroups || device.fake || type !== 'simplelight') continue

    const key = name.toLowerCase()
    const members = devicesByName.get(key) || []
    if (!members.some((member) => String(member.id).trim() === deviceId)) members.push(device)
    devicesByName.set(key, members)
  }

  return [...devicesByName.values()]
    .filter((members) => members.length > 1)
    .map((members) => ({
      name: String(members[0].name).trim(),
      members: members.map((member) => ({
        deviceId: String(member.id).trim(),
        dp: Number(member.dpPower) > 0 ? String(member.dpPower) : '1',
      })),
    }))
}

export default class LinkedSwitchManager {
  private readonly log: Logger
  private readonly boundMembers = new Map<string, { device: LinkedDevice; listener: Listener }>()
  private readonly initializedMembers = new Set<string>()
  private readonly pendingUpdates = new Map<string, PendingUpdate[]>()
  private readonly recentChanges = new Map<string, number[]>()
  private readonly pausedGroups = new Map<string, number>()
  private readonly initializationEvents = new WeakSet<object>()

  constructor(log: Logger) {
    this.log = log
  }

  bind(groups: LinkedSwitchGroup[] | undefined, devices: Map<string, LinkedDevice>): void {
    if (!Array.isArray(groups)) return

    groups.forEach((group) => {
      if (!Array.isArray(group.members) || group.members.length < 2) return

      const members = group.members.filter((member) => member && member.deviceId && member.dp !== undefined && member.dp !== null).map((member) => ({ ...member, dp: String(member.dp) }))
      const groupKey = this._groupKey(members)

      members.forEach((member) => {
        const device = devices.get(member.deviceId)
        const bindingKey = this._bindingKey(groupKey, member)
        if (!device || this.boundMembers.has(bindingKey)) return

        const listener: Listener = (changes, state) => this._handleChange(groupKey, group, members, member, changes, state, devices)
        this.boundMembers.set(bindingKey, { device, listener })
        device.on('change', listener)
      })
    })
  }

  reset(): void {
    this.boundMembers.forEach(({ device, listener }) => {
      if (device.off) device.off('change', listener)
      else device.removeListener?.('change', listener)
    })
    this.boundMembers.clear()
    this.pendingUpdates.clear()
    this.initializedMembers.clear()
    this.recentChanges.clear()
    this.pausedGroups.clear()
  }

  private _handleChange(groupKey: string, group: LinkedSwitchGroup, members: BoundMember[], source: BoundMember, changes: DPSState, state: DPSState, devices: Map<string, LinkedDevice>): void {
    if (!Object.prototype.hasOwnProperty.call(changes, source.dp)) return

    const sourceKey = this._sourceKey(source)
    if (!this.initializedMembers.has(sourceKey)) {
      this.initializedMembers.add(sourceKey)
      this.initializationEvents.add(changes)
      return
    }
    if (this.initializationEvents.has(changes)) return

    const value = state[source.dp] ?? changes[source.dp]
    if (value === undefined || value === null) return

    // Tuya may acknowledge a boolean command using another representation (for
    // example, `1` instead of `true`). Suppress only a matching acknowledgement;
    // an opposite value can be a genuine wall-switch action and must propagate.
    const sourceBindingKey = this._bindingKey(groupKey, source)
    const pendingUpdates = this.pendingUpdates.get(sourceBindingKey)
    const matchingUpdateIndex = pendingUpdates?.findIndex((pendingUpdate) => this._samePowerValue(pendingUpdate.value, value)) ?? -1
    if (pendingUpdates && matchingUpdateIndex !== -1) {
      pendingUpdates.splice(matchingUpdateIndex, 1)
      if (pendingUpdates.length === 0) this.pendingUpdates.delete(sourceBindingKey)
      return
    }

    const groupName = group.name || 'linked switch group'
    if (!this._allowRelay(groupKey, groupName)) return

    const sourceDevice = devices.get(source.deviceId)
    members
      .filter((member) => member.deviceId !== source.deviceId || member.dp !== source.dp)
      .forEach((target) => {
        const targetDevice = devices.get(target.deviceId)
        if (!targetDevice) return
        if (!targetDevice.connected) {
          this.log.debug(`Linked switch group "${groupName}" skipped ${targetDevice.context.name || target.deviceId} because it is disconnected`)
          return
        }

        if (this._samePowerValue(targetDevice.state[target.dp], value)) return

        const targetKey = this._bindingKey(groupKey, target)
        const pendingToken = Symbol()
        const targetPendingUpdates = this.pendingUpdates.get(targetKey) || []
        targetPendingUpdates.push({ token: pendingToken, value })
        this.pendingUpdates.set(targetKey, targetPendingUpdates)
        const result = targetDevice.update({ [target.dp]: value })
        this.log.info(
          `Linked switch group "${groupName}" propagated ${sourceDevice?.context.name || source.deviceId} DP ${source.dp}=${JSON.stringify(value)} to ${targetDevice.context.name || target.deviceId} DP ${target.dp}, result=${result}`,
        )
        if (result !== true) {
          this._removePendingUpdate(targetKey, pendingToken)
          return
        }

        const timeout = setTimeout(() => {
          this._removePendingUpdate(targetKey, pendingToken)
        }, RELAY_ECHO_TIMEOUT_MS)
        timeout.unref?.()
      })
  }

  private _allowRelay(groupKey: string, groupName: string): boolean {
    const now = Date.now()
    const pausedUntil = this.pausedGroups.get(groupKey)
    if (pausedUntil !== undefined) {
      if (now < pausedUntil) return false
      this.pausedGroups.delete(groupKey)
    }

    const recent = (this.recentChanges.get(groupKey) || []).filter((timestamp) => now - timestamp < RELAY_CHANGE_WINDOW_MS)
    recent.push(now)
    if (recent.length >= RELAY_CHANGE_LIMIT) {
      this.recentChanges.delete(groupKey)
      this.pausedGroups.set(groupKey, now + RELAY_PAUSE_MS)
      this.log.warn(`Linked switch group "${groupName}" relay paused for ${RELAY_PAUSE_MS / 1000} seconds after rapid state changes`)
      return false
    }

    this.recentChanges.set(groupKey, recent)
    return true
  }

  private _samePowerValue(left: unknown, right: unknown): boolean {
    if (left === undefined || left === null) return false
    return Object.is(this._normalizePowerValue(left), this._normalizePowerValue(right))
  }

  private _removePendingUpdate(bindingKey: string, token: symbol): void {
    const pendingUpdates = this.pendingUpdates.get(bindingKey)
    if (!pendingUpdates) return

    const index = pendingUpdates.findIndex((pendingUpdate) => pendingUpdate.token === token)
    if (index === -1) return

    pendingUpdates.splice(index, 1)
    if (pendingUpdates.length === 0) this.pendingUpdates.delete(bindingKey)
  }

  private _normalizePowerValue(value: unknown): unknown {
    if (typeof value === 'boolean') return value
    if (value === 1 || value === 0) return value === 1
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase()
      if (normalized === 'true' || normalized === '1' || normalized === 'on') return true
      if (normalized === 'false' || normalized === '0' || normalized === 'off') return false
    }
    return value
  }

  private _groupKey(members: BoundMember[]): string {
    return members
      .map((member) => `${member.deviceId}:${member.dp}`)
      .sort()
      .join('|')
  }

  private _bindingKey(groupKey: string, member: BoundMember): string {
    return `${groupKey}:${member.deviceId}:${member.dp}`
  }

  private _sourceKey(member: BoundMember): string {
    return `${member.deviceId}:${member.dp}`
  }

}
