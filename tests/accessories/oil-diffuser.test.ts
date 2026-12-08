import { afterEach, describe, expect, it, vi } from 'vitest'
import OilDiffuserAccessory from '../../src/accessories/OilDiffuser.accessory'
import { createMockCategories, createMockCharacteristic, createMockLogger, createMockPlatformAccessory, createMockService, createMockTuyaDevice } from '../helpers/homebridge'

function createDiffuser(state: Record<string, any>, context: Record<string, any> = {}) {
  const Characteristic = {
    ...createMockCharacteristic(),
    Active: { ACTIVE: 1, INACTIVE: 0 },
    CurrentHumidifierDehumidifierState: { INACTIVE: 0, HUMIDIFYING: 1, DEHUMIDIFYING: 2 },
    TargetHumidifierDehumidifierState: { HUMIDIFIER: 1, DEHUMIDIFIER: 2 },
  }
  const device = createMockTuyaDevice({ type: 'oildiffuser', name: 'Aroma Diffuser', manufacturer: 'Geeni', colorFunction: 'HSB', maxSpeed: 2, ...context } as any)
  device.state = state
  const accessory = createMockPlatformAccessory({ name: 'Aroma Diffuser' })
  const platform = {
    log: createMockLogger(),
    api: { hap: { Characteristic, Service: createMockService(), Categories: createMockCategories() } },
    registerPlatformAccessories: vi.fn(),
  }
  const diffuser = new OilDiffuserAccessory(platform, accessory, device, false)
  diffuser._registerPlatformAccessory()
  // The first Tuya report triggers BaseAccessory's normal characteristic setup.
  device.emit('change', {}, state)
  return { diffuser, device, accessory, platform }
}

afterEach(() => vi.useRealTimers())

describe('OilDiffuserAccessory', () => {
  it('registers the humidifier and light services and applies device updates', () => {
    const state = { '1': true, '2': '1', '5': true, '6': 'colour', '8': '000003e803e8', '9': 0 }
    const { diffuser, device, accessory, platform } = createDiffuser(state)
    const { Characteristic, Service } = platform.api.hap
    const humidifier = accessory.getServiceByUUIDAndSubType(Service.HumidifierDehumidifier, 'humidifier')
    const light = accessory.getServiceByUUIDAndSubType(Service.Lightbulb, 'lightbulb')
    const active = humidifier.getCharacteristic(Characteristic.Active)
    const brightness = light.getCharacteristic(Characteristic.Brightness)
    const hue = light.getCharacteristic(Characteristic.Hue)
    const saturation = light.getCharacteristic(Characteristic.Saturation)
    const waterLevel = humidifier.getCharacteristic(Characteristic.WaterLevel)

    expect(humidifier.displayName).toBe('Aroma Diffuser')
    expect(light.displayName).toBe('Aroma Diffuser Light')
    expect(active.value).toBe(Characteristic.Active.ACTIVE)
    expect(humidifier.getCharacteristic(Characteristic.CurrentHumidifierDehumidifierState).value).toBe(Characteristic.CurrentHumidifierDehumidifierState.HUMIDIFYING)
    expect(humidifier.getCharacteristic(Characteristic.TargetHumidifierDehumidifierState).value).toBe(Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER)
    expect(waterLevel.value).toBe(69)
    expect(brightness.value).toBe(100)
    expect(hue.value).toBe(0)
    expect(saturation.value).toBe(100)

    const changes = { '1': false, '5': false, '8': '007803e802bc', '9': 4 }
    device.state = { ...state, ...changes }
    device.emit('change', changes, device.state)
    expect(active.value).toBe(Characteristic.Active.INACTIVE)
    expect(light.getCharacteristic(Characteristic.On).value).toBe(false)
    expect(waterLevel.value).toBe(4)
    expect(hue.value).toBe(120)
    expect(saturation.value).toBe(100)
    expect(brightness.value).toBe(70)

    device.connected = true
    const callback = vi.fn()
    diffuser.setActive(Characteristic.Active.ACTIVE, callback)
    expect(device.update).toHaveBeenCalledWith({ '1': true })
    diffuser.setTargetHumidifierDehumidifierState(Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER, callback)
    expect(device.update).toHaveBeenCalledWith({ '1': true })
    expect(diffuser._getWaterLevel('0')).toBe(69)
    expect(diffuser._getWaterLevel('3')).toBe(0)
  })

  it('uses vendor rotation commands and batches light color updates', async () => {
    vi.useFakeTimers()
    const state = { '1': true, '2': '1', '5': true, '6': 'colour', '8': '000003e803e8', '9': 5 }
    const { diffuser, device } = createDiffuser(state)

    expect(diffuser._isGeeni()).toBe(true)
    expect(diffuser.convertRotationSpeedFromTuyaToHomeKit('2')).toBe(1)
    expect(diffuser.convertRotationSpeedFromTuyaToHomeKit('1')).toBe(2)
    expect(diffuser._getRotationSpeed({ '1': true, '2': '1' })).toBe(2)
    expect(diffuser._getRotationSpeed({ '1': false, '2': '1' })).toBe(0)

    device.connected = true
    const hueCallback = vi.fn()
    const saturationCallback = vi.fn()
    diffuser.setHue(30, hueCallback)
    diffuser.setSaturation(60, saturationCallback)
    await vi.advanceTimersByTimeAsync(500)
    expect(device.update).not.toHaveBeenCalledWith({ '6': 'colour' })
    expect(device.update).toHaveBeenCalledWith({ '8': expect.any(String) })
    expect(hueCallback).toHaveBeenCalledWith(null)
    expect(saturationCallback).toHaveBeenCalledWith(null)

    device.context.manufacturer = 'BelleLife'
    diffuser.cmdInterval = 'interval'
    diffuser.cmdLow = 'small'
    diffuser.cmdHigh = 'large'
    expect(diffuser._isBelleLife()).toBe(true)
    expect(diffuser.convertRotationSpeedFromTuyaToHomeKit('large')).toBe(3)
    expect(diffuser.convertRotationSpeedFromHomeKitToTuya(1)).toBe('small')

    device.context.manufacturer = 'Asakuki'
    diffuser.cmdLow = 'small'
    diffuser.cmdHigh = 'big'
    expect(diffuser._isAsakuki()).toBe(true)
    expect(diffuser.convertRotationSpeedFromTuyaToHomeKit('big')).toBe(2)
    expect(diffuser.convertRotationSpeedFromHomeKitToTuya(2)).toBe('big')
  })
})
