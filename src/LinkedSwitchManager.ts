import type { DPSState, LinkedSwitchGroup, LinkedSwitchMember, Logger, TuyaDeviceConfig } from './types'

type LinkedDevice = {
  context: { id: string; name?: string }
  connected: boolean
  update: (dps: DPSState) => boolean | undefined
  on: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
  off?: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
  removeListener?: (event: 'change', listener: (changes: DPSState, state: DPSState) => void) => void
}

type BoundMember = LinkedSwitchMember & { dp: string }
type Listener = (changes: DPSState, state: DPSState) => void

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
  private readonly pendingUpdates = new Set<string>()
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
    const pendingKey = this._pendingKey(groupKey, source, value)
    if (this.pendingUpdates.delete(pendingKey)) return

    const groupName = group.name || 'linked switch group'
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

        const result = targetDevice.update({ [target.dp]: value })
        this.log.info(
          `Linked switch group "${groupName}" propagated ${sourceDevice?.context.name || source.deviceId} DP ${source.dp}=${JSON.stringify(value)} to ${targetDevice.context.name || target.deviceId} DP ${target.dp}, result=${result}`,
        )
        if (result === true) {
          const targetPendingKey = this._pendingKey(groupKey, target, value)
          this.pendingUpdates.add(targetPendingKey)
          setTimeout(() => this.pendingUpdates.delete(targetPendingKey), 2000)
        }
      })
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

  private _pendingKey(groupKey: string, member: BoundMember, value: unknown): string {
    return `${this._bindingKey(groupKey, member)}:${JSON.stringify(value)}`
  }
}
