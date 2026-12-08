import { afterEach, describe, expect, it, vi } from 'vitest'
import SimpleBlindsAccessory from '../../src/accessories/SimpleBlinds.accessory'
import { createMockCategories, createMockCharacteristic, createMockLogger, createMockPlatformAccessory, createMockService, createMockTuyaDevice } from '../helpers/homebridge'

function createBlinds(state: Record<string, any>, context: Record<string, any> = {}) {
  const Characteristic = {
    ...createMockCharacteristic(),
    CurrentPosition: 'current-position',
    TargetPosition: 'target-position',
    PositionState: { INCREASING: 1, DECREASING: 0, STOPPED: 2 },
  }
  const device = createMockTuyaDevice({ type: 'simpleblinds', name: 'Bedroom Blinds', ...context } as any)
  device.state = state
  const accessory = createMockPlatformAccessory({ name: 'Bedroom Blinds' })
  const platform = {
    log: createMockLogger(),
    api: { hap: { Characteristic, Service: { ...createMockService(), WindowCovering: { UUID: 'window-covering-uuid' } }, Categories: createMockCategories() } },
    registerPlatformAccessories: vi.fn(),
  }
  const blinds = new SimpleBlindsAccessory(platform, accessory, device, false)
  blinds._registerPlatformAccessory()
  // Mirror the protocol's first report, which lets BaseAccessory register characteristics.
  device.emit('change', {}, state)
  return { blinds, device, accessory, platform }
}

afterEach(() => vi.useRealTimers())

describe('SimpleBlindsAccessory', () => {
  it('moves to a requested intermediate position and reports the simulated stop position', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const { blinds, device, accessory, platform } = createBlinds({ '1': 'open' }, { timeToOpen: 10 })
    const service = accessory.getService(platform.api.hap.Service.WindowCovering)
    const current = service.getCharacteristic(platform.api.hap.Characteristic.CurrentPosition)
    const target = service.getCharacteristic(platform.api.hap.Characteristic.TargetPosition)
    const positionState = service.getCharacteristic(platform.api.hap.Characteristic.PositionState)

    expect(current.value).toBe(100)
    expect(target.value).toBe(100)
    device.connected = true
    const callback = vi.fn()
    blinds.setTargetPosition(40, callback)
    expect(blinds.cmdStop).toBe('stop')
    expect(blinds.assumedState).toBe('closing')
    expect(blinds.changeTime).toBeGreaterThan(0)
    expect(device.update).toHaveBeenCalledWith({ '1': 'close' })
    expect(callback).toHaveBeenCalledWith(null)
    expect(blinds._getPositionState()).toBe(platform.api.hap.Characteristic.PositionState.DECREASING)

    await vi.advanceTimersByTimeAsync(6_000)
    expect(device.update).toHaveBeenCalledWith({ '1': 'stop' })
    device.state = { '1': 'stop' }
    device.emit('change', { '1': 'stop' }, { '1': 'stop' })
    expect(current.value).toBe(40)
    expect(target.value).toBe(40)
    expect(positionState.value).toBe(platform.api.hap.Characteristic.PositionState.STOPPED)

    const observed = await new Promise<number>((resolve, reject) => blinds.getCurrentPosition((error, value) => (error ? reject(error) : resolve(value as number))))
    expect(observed).toBe(40)
  })

  it('supports custom commands, reversed movement, and tightening offsets', () => {
    const { blinds, device } = createBlinds({ '5': 'up' }, { dpBlindType: 3, dpAction: 5, cmdOpen: 'up', cmdClose: 'down', cmdStop: 'halt', flipState: true, timeToOpen: 10, timeToTighten: 2 })

    expect(blinds.cmdOpen).toBe('down')
    expect(blinds.cmdClose).toBe('up')
    expect(blinds.cmdStop).toBe('halt')
    expect(blinds.minPosition).toBe(-25)
    expect(blinds._getCurrentPosition('unknown')).toBe(0)

    device.connected = true
    const callback = vi.fn()
    blinds.setTargetPosition(100, callback)
    expect(device.update).toHaveBeenCalledWith({ '5': 'down' })
    expect(callback).toHaveBeenCalledWith(null)
  })
})
