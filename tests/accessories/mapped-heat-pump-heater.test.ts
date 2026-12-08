import { describe, expect, it, vi } from 'vitest'
import MappedHeatPumpHeaterAccessory from '../../src/accessories/MappedHeatPumpHeater.accessory'
import { createMockCategories, createMockCharacteristic, createMockLogger, createMockPlatformAccessory, createMockService, createMockTuyaDevice } from '../helpers/homebridge'

function createMappedHeater(state: Record<string, any>, context: Record<string, any> = {}) {
  const Characteristic = {
    ...createMockCharacteristic(),
    Active: { ACTIVE: 1, INACTIVE: 0 },
    CurrentHeaterCoolerState: { INACTIVE: 0, IDLE: 1, HEATING: 2, COOLING: 3 },
    TargetHeaterCoolerState: { HEAT: 1 },
    HeatingThresholdTemperature: 'heating-threshold',
  }
  const device = createMockTuyaDevice({ type: 'mappedheatpumpheater', name: 'Heat Pump', ...context } as any)
  device.state = state
  const accessory = createMockPlatformAccessory({ name: 'Heat Pump' })
  const platform = {
    log: createMockLogger(),
    api: { hap: { Characteristic, Service: createMockService(), Categories: createMockCategories() } },
    registerPlatformAccessories: vi.fn(),
  }
  const heater = new MappedHeatPumpHeaterAccessory(platform, accessory, device, false)
  heater._registerPlatformAccessory()
  heater._registerCharacteristics(state)
  return { heater, device, accessory, platform }
}

describe('MappedHeatPumpHeaterAccessory', () => {
  it('registers mapped temperatures, updates sensor readings, and writes an interpolated room target', () => {
    const { heater, device, accessory, platform } = createMappedHeater(
      { '1': true, '25': 210, '26': 80, '27': 350, '117': 420 },
      {
        exposeOutsideSensor: true,
        dpOutsideTemperature: 26,
        exposeFlowSensor: true,
        dpFlowTemperature: 27,
        exposeReturnSensor: true,
        dpReturnTemperature: 25,
        waterTargetDivisor: 10,
        roomToWaterMap: [
          { room: 22, water: 47 },
          { room: 18, water: 35 },
          { room: 20, water: 40 },
        ],
      },
    )
    const { Characteristic, Service } = platform.api.hap
    const heaterService = accessory.getService(Service.HeaterCooler)
    const currentTemperature = heaterService.getCharacteristic(Characteristic.CurrentTemperature)
    const threshold = heaterService.getCharacteristic(Characteristic.HeatingThresholdTemperature)
    const outside = accessory.services.find((service: any) => service.displayName === 'Heat Pump Outside')
    const flow = accessory.services.find((service: any) => service.displayName === 'Heat Pump Flow')
    const returned = accessory.services.find((service: any) => service.displayName === 'Heat Pump Return')

    expect(currentTemperature.value).toBe(21)
    expect(outside.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(8)
    expect(flow.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(35)
    expect(returned.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(21)
    expect(heater._mapRoomToWater(21)).toBe(43.5)
    expect(heater._mapRoomToWater(15)).toBe(35)
    expect(heater._mapRoomToWater(25)).toBe(47)

    device.state = { '1': false, '25': 230, '26': 90, '27': 360 }
    device.emit('change', device.state, device.state)
    expect(heaterService.getCharacteristic(Characteristic.Active).value).toBe(Characteristic.Active.INACTIVE)
    expect(currentTemperature.value).toBe(23)
    expect(outside.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(9)
    expect(flow.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(36)
    expect(returned.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(23)

    device.connected = true
    const callback = vi.fn()
    heater.setVirtualRoomTarget(21, callback)
    expect(device.update).toHaveBeenCalledWith({ '117': 435 })
    expect(heater.virtualRoomTarget).toBe(21)
    expect(accessory.context.virtualRoomTarget).toBe(21)
    expect(threshold.value).toBe(21)
    expect(callback).toHaveBeenCalledWith()
  })

  it('clamps room targets, reports heater states, and uses identity mapping when the table is empty', async () => {
    const { heater, device, platform } = createMappedHeater({ '1': true, '25': 200, '117': 400 })
    expect(heater._mapRoomToWater(18)).toBe(35)
    expect(heater._mapRoomToWater(24)).toBe(55)
    heater.roomToWaterMap = []
    expect(heater._mapRoomToWater(19)).toBe(19)

    device.connected = true
    const callback = vi.fn()
    heater.setVirtualRoomTarget(30, callback)
    expect(device.update).toHaveBeenCalledWith({ '117': 35 })
    expect(heater.virtualRoomTarget).toBe(24)
    expect(callback).toHaveBeenCalledWith()

    const currentState = await new Promise<number>((resolve, reject) => heater.getCurrentHeaterCoolerState((error, value) => (error ? reject(error) : resolve(value as number))))
    const targetState = await new Promise<number>((resolve) => heater.getTargetHeaterCoolerState((_error, value) => resolve(value as number)))
    expect(currentState).toBe(platform.api.hap.Characteristic.CurrentHeaterCoolerState.HEATING)
    expect(targetState).toBe(platform.api.hap.Characteristic.TargetHeaterCoolerState.HEAT)

    device.connected = false
    const failedCallback = vi.fn()
    heater.setVirtualRoomTarget(18, failedCallback)
    expect(failedCallback.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(heater.virtualRoomTarget).toBe(24)
  })
})
