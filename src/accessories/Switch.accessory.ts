import BaseAccessory from './Base.accessory'
import async from 'async'
import type { DPSState, DPSValue, HomebridgeCallback } from '../types'

interface PendingPower {
  props: DPSState
  callbacks: HomebridgeCallback[]
  timer?: ReturnType<typeof setTimeout>
}

class SwitchAccessory extends BaseAccessory {
  static getCategory(Categories: any): number {
    return Categories.SWITCH
  }

  private _justRegistered?: boolean
  private _pendingPower: PendingPower | null = null

  constructor(...props: any[]) {
    super(...props)
  }

  _registerPlatformAccessory(): void {
    this._verifyCachedPlatformAccessory()
    this._justRegistered = true
    super._registerPlatformAccessory()
  }

  _verifyCachedPlatformAccessory(): boolean {
    if (this._justRegistered) return false

    const switchCount = parseInt(this.device.context.switchCount) || 1
    const groupedDPs = new Set(Array.isArray(this.device.context.groupedSwitchDPs) ? this.device.context.groupedSwitchDPs.map(String) : [])
    const _validServices: any[] = []
    let servicesChanged = false
    for (let i = 0; i++ < switchCount;) {
      const subtype = 'switch ' + i
      if (groupedDPs.has(String(i))) {
        const groupedService = this._getServiceBySubtype(subtype)
        if (groupedService) {
          this.accessory.removeService(groupedService)
          servicesChanged = true
        }
        continue
      }

      const configuredName = Array.isArray(this.device.context.switchNames) ? this.device.context.switchNames[i - 1] : undefined
      const serviceName = typeof configuredName === 'string' && configuredName.trim() ? configuredName.trim() : this.device.context.name + ' ' + i
      if (typeof configuredName === 'string' && configuredName.trim()) {
        this.log.info('Using HomeKit name %s for switch %s on %s.', serviceName, i, this.device.context.name)
      }
      const serviceType = this._getHomeKitServiceType(subtype, 'switch')
      const serviceClass = this._getHomeKitPowerServiceClass(serviceType)
      let service = this._getServiceByUUIDAndSubType(serviceClass, subtype)
      const staleService = this._getServiceBySubtype(subtype)
      if (!service && staleService) {
        this.accessory.removeService(staleService)
        servicesChanged = true
      }
      if (service) {
        if (service.displayName !== serviceName) servicesChanged = true
        this._checkServiceName(service, serviceName)
      } else {
        service = this.accessory.addService(serviceClass, serviceName, subtype)
        servicesChanged = true
      }

      _validServices.push(service)
    }

    const serviceUUIDs = this._getHomeKitPowerServiceUUIDs()
    this.accessory.services
      .filter((service: any) => serviceUUIDs.has(service.UUID) && /^switch \d+$/.test(service.subtype || '') && !_validServices.includes(service))
      .forEach((service: any) => {
        this.log.info('Removing', service.displayName)
        this.accessory.removeService(service)
        servicesChanged = true
      })

    return servicesChanged
  }

  _registerCharacteristics(dps: DPSState): void {
    const servicesChanged = this._verifyCachedPlatformAccessory()

    const { Characteristic } = this.hap

    const characteristics: Record<string, any> = {}
    const serviceUUIDs = this._getHomeKitPowerServiceUUIDs()
    this.accessory.services.forEach((service: any) => {
      if (!serviceUUIDs.has(service.UUID) || !service.subtype) return false

      let match: RegExpMatchArray | null
      if ((match = service.subtype.match(/^switch (\d+)$/)) === null) return

      characteristics[match[1]] = service.getCharacteristic(Characteristic.On).updateValue(this._getHomeKitBoolean(dps[match[1]])).on('get', this.getPower.bind(this, match[1])).on('set', this.setPower.bind(this, match[1]))
    })

    this.device.on('change', (changes: DPSState, _state: DPSState) => {
      Object.keys(changes).forEach((key) => {
        if (characteristics[key]) this._updateBooleanCharacteristic(characteristics[key], changes[key])
      })
    })

    if (servicesChanged) this.platform.api.updatePlatformAccessories?.([this.accessory])
  }

  getPower(dp: string, callback: HomebridgeCallback): void {
    callback(null, this._getHomeKitBoolean(this.device.state[dp]))
  }

  setPower(dp?: string, value?: DPSValue, callback?: HomebridgeCallback): void {
    if (!this._pendingPower) {
      this._pendingPower = { props: {}, callbacks: [] }
    }

    if (dp) {
      if (this._pendingPower.timer) clearTimeout(this._pendingPower.timer)

      this._pendingPower.props = { ...this._pendingPower.props, ...{ [dp]: value! } }
      this._pendingPower.callbacks.push(callback!)

      this._pendingPower.timer = setTimeout(() => {
        this.setPower()
      }, 500)
      return
    }

    const callbacks = this._pendingPower.callbacks
    const callEachBack = (err: Error | null) => {
      async.eachSeries(callbacks, (callback: HomebridgeCallback, next: () => void) => {
        try {
          callback(err)
        } catch (_ex) {
          /* ignore */
        }
        next()
      })
    }

    const newValue = this._pendingPower.props
    this._pendingPower = null

    this.setMultiState(newValue, callEachBack)
  }
}

export default SwitchAccessory
