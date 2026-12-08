import { afterEach, describe, expect, it, vi } from 'vitest'
import ValveAccessory from '../../src/accessories/Valve.accessory'
import { createMockCategories, createMockCharacteristic, createMockLogger, createMockPlatformAccessory, createMockService, createMockTuyaDevice } from '../helpers/homebridge'

function createValve(state: Record<string, any>, context: Record<string, any> = {}) {
  const Characteristic = {
    ...createMockCharacteristic(),
    Active: { ACTIVE: 1, INACTIVE: 0 },
    InUse: { IN_USE: 1, NOT_IN_USE: 0 },
    ValveType: { GENERIC_VALVE: 0, IRRIGATION: 1, SHOWER_HEAD: 2, WATER_FAUCET: 3 },
    SetDuration: 'set-duration',
    RemainingDuration: 'remaining-duration',
  }
  const device = createMockTuyaDevice({ type: 'watervalve', name: 'Garden Valve', ...context } as any)
  device.state = state
  const accessory = createMockPlatformAccessory({ name: 'Garden Valve' })
  const platform = {
    log: createMockLogger(),
    api: { hap: { Characteristic, Service: createMockService(), Categories: createMockCategories() } },
    registerPlatformAccessories: vi.fn(),
  }
  const valve = new ValveAccessory(platform, accessory, device, false)
  valve._registerPlatformAccessory()
  valve._registerCharacteristics(state)
  return { valve, device, accessory, platform }
}

afterEach(() => vi.useRealTimers())

describe('ValveAccessory', () => {
  it.each([
    ['IRRIGATION', 1],
    ['SHOWER_HEAD', 2],
    ['WATER_FAUCET', 3],
    ['unknown', 0],
  ])('maps valve type %s to HomeKit value %i', (valveType, expected) => {
    const { accessory, platform } = createValve({ '1': 0 }, { valveType, noTimer: true })
    const service = accessory.getService(platform.api.hap.Service.Valve)
    expect(service.getCharacteristic(platform.api.hap.Characteristic.ValveType).value).toBe(expected)
  })

  it('tracks in-use transitions, duration changes, remaining time, and device reports', () => {
    vi.useFakeTimers()
    const { valve, device, accessory, platform } = createValve({ '1': 0 }, { valveType: 'IRRIGATION', defaultDuration: 10 })
    const { Characteristic } = platform.api.hap
    const service = accessory.getService(platform.api.hap.Service.Valve)
    const active = service.getCharacteristic(Characteristic.Active)
    const inUse = service.getCharacteristic(Characteristic.InUse)
    const remaining = service.getCharacteristic(Characteristic.RemainingDuration)
    const duration = service.getCharacteristic(Characteristic.SetDuration)

    duration.emit('change', { newValue: 20 })
    expect(valve.setDuration).toBe(20)
    const durationValue = vi.fn()
    duration.emit('get', durationValue)
    expect(durationValue).toHaveBeenCalledWith(null, 20)

    inUse.updateValue(1)
    inUse.emit('change', { newValue: 1 })
    expect(active.value).toBe(1)
    expect(remaining.value).toBe(20)
    expect(valve.lastActivationTime).not.toBeNull()

    vi.advanceTimersByTime(3_000)
    const remainingTime = vi.fn()
    remaining.emit('get', remainingTime)
    expect(remainingTime).toHaveBeenCalledWith(null, 17)

    device.state = { '1': false }
    device.emit('change', { '1': false }, device.state)
    expect(active.value).toBe(false)
    expect(remaining.value).toBe(0)
    expect(valve.lastActivationTime).toBeNull()
  })

  it('restores an active timer after startup and supports disabling the timer', () => {
    vi.useFakeTimers()
    const restored = createValve({ '1': 1 }, { defaultDuration: 2 })
    const restoredService = restored.accessory.getService(restored.platform.api.hap.Service.Valve)
    expect(restored.valve.lastActivationTime).not.toBeNull()
    expect(restoredService.getCharacteristic(restored.platform.api.hap.Characteristic.RemainingDuration).value).toBe(2)

    vi.advanceTimersByTime(2_000)
    expect(restored.valve.lastActivationTime).toBeNull()

    const withoutTimer = createValve({ '1': 1 }, { noTimer: true })
    const service = withoutTimer.accessory.getService(withoutTimer.platform.api.hap.Service.Valve)
    expect(service.getCharacteristic(withoutTimer.platform.api.hap.Characteristic.SetDuration).emit).not.toHaveBeenCalled()
    expect(withoutTimer.valve.timer).toBeNull()
  })
})
