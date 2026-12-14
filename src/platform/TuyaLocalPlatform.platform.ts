import fs from 'fs'
import path from 'path'
import TuyaAccessory from '../protocol/TuyaAccessory.protocol'
import TuyaDiscovery from '../protocol/TuyaDiscovery.protocol'
import MatterAccessoryManager from '../managers/MatterAccessory.manager'
import LinkedSwitchManager, { createSameNameOnOffGroups } from '../managers/LinkedSwitch.manager'
import { synchronizeHomebridgeUiMatterFilter } from './HomebridgeUi.config'
import { getHomebridgeUiHiddenSerials, getHomebridgeUiLayoutPath, readHomebridgeUiAccessoryRecords, readHomebridgeUiHiddenSerials } from './HomebridgeUi.layout'

import {
  EnergyCharacteristicsFactory,
  OutletAccessory,
  SimpleLightAccessory,
  MultiOutletAccessory,
  CustomMultiOutletAccessory,
  RGBTWLightAccessory,
  RGBLightAccessory,
  RGBTWOutletAccessory,
  TWLightAccessory,
  AirConditionerAccessory,
  AirPurifierAccessory,
  DehumidifierAccessory,
  ConvectorAccessory,
  GarageDoorAccessory,
  SimpleDimmerAccessory,
  SimpleDimmer2Accessory,
  SimpleBlindsAccessory,
  SimpleHeaterAccessory,
  MappedHeatPumpHeaterAccessory,
  CircuitBreakerMonitorAccessory,
  SimpleFanAccessory,
  SimpleFanLightAccessory,
  SwitchAccessory,
  ValveAccessory,
  OilDiffuserAccessory,
  TemperatureHumiditySensorAccessory,
  ContactSensorAccessory,
  InfraredHubAccessory,
  WirelessSwitchAccessory,
  GatewayAccessory,
} from '../accessories'

import type { ClassDefMap, LinkedSwitchGroup, TuyaDeviceConfig, TuyaPlatformConfig } from '../types'
import type { HomeKitPowerServiceType } from '../accessories/Base.accessory'

const PLUGIN_NAME = '@lbenicio/homebridge-tuya-local'
const UUID_NAMESPACE = 'homebridge-tuya-local'
const PLATFORM_NAME = 'TuyaLocalPlatform'

function getHomeKitServiceTypeFromUi(value?: string): HomeKitPowerServiceType | undefined {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
  const serviceTypes: Record<string, HomeKitPowerServiceType> = {
    switch: 'switch',
    outlet: 'outlet',
    light: 'lightbulb',
    lightbulb: 'lightbulb',
    fan: 'fan',
  }
  return serviceTypes[normalized]
}

const CLASS_DEF: ClassDefMap = {
  outlet: OutletAccessory,
  simplelight: SimpleLightAccessory,
  rgbtwlight: RGBTWLightAccessory,
  rgblight: RGBLightAccessory,
  rgbtwoutlet: RGBTWOutletAccessory,
  twlight: TWLightAccessory,
  multioutlet: MultiOutletAccessory,
  custommultioutlet: CustomMultiOutletAccessory,
  airconditioner: AirConditionerAccessory,
  airpurifier: AirPurifierAccessory,
  dehumidifier: DehumidifierAccessory,
  convector: ConvectorAccessory,
  garagedoor: GarageDoorAccessory,
  simpledimmer: SimpleDimmerAccessory,
  simpledimmer2: SimpleDimmer2Accessory,
  simpleblinds: SimpleBlindsAccessory,
  simpleheater: SimpleHeaterAccessory,
  mappedheatpumpheater: MappedHeatPumpHeaterAccessory,
  circuitbreakermonitor: CircuitBreakerMonitorAccessory,
  switch: SwitchAccessory,
  fan: SimpleFanAccessory,
  fanlight: SimpleFanLightAccessory,
  watervalve: ValveAccessory,
  oildiffuser: OilDiffuserAccessory,
  temperaturehumiditysensor: TemperatureHumiditySensorAccessory,
  temperaturehumidity: TemperatureHumiditySensorAccessory,
  thermometer: TemperatureHumiditySensorAccessory,
  contactsensor: ContactSensorAccessory,
  doorsensor: ContactSensorAccessory,
  infraredhub: InfraredHubAccessory,
  ircontrolhub: InfraredHubAccessory,
  rfhub: InfraredHubAccessory,
  wirelessswitch: WirelessSwitchAccessory,
  gateway: GatewayAccessory,
  zigbeegateway: GatewayAccessory,
}

let Characteristic: any, PlatformAccessory: any, Service: any, Categories: any, Perms: any, UUID: any

function registerPlatform(homebridge: any): void {
  ;({
    platformAccessory: PlatformAccessory,
    hap: {
      Characteristic,
      Service,
      // Homebridge 2.x / modern hap-nodejs exports Categories on hap itself.
      // Accessory.Categories is undefined there and crashes addAccessory with:
      //   TypeError: Cannot read properties of undefined (reading 'FAN')
      Categories,
      Perms,
      uuid: UUID,
    },
  } = homebridge)

  homebridge.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, TuyaLocalPlatform, true)
}

class TuyaLocalPlatform {
  log: any
  config: TuyaPlatformConfig
  api: any
  matterManager: MatterAccessoryManager
  linkedSwitchManager: LinkedSwitchManager
  linkedSwitchGroups: LinkedSwitchGroup[]
  groupedAccessoryNames: Map<string, string>
  private automaticOnOffGroups: LinkedSwitchGroup[]
  private configuredLinkedSwitchGroups: LinkedSwitchGroup[]
  private relayExcludedDeviceIds: Set<string>
  private homebridgeUiHiddenSerials: Set<string>
  private homebridgeUiLayoutRecords: ReturnType<typeof readHomebridgeUiAccessoryRecords>
  private homebridgeUiLayoutSignature: string
  private groupedSwitchDataPoints: Map<string, Set<string>>
  private homebridgeUiLayoutPath?: string
  private homebridgeUiStorageWatcher?: ReturnType<typeof fs.watch>
  private homebridgeUiAccessoriesWatcher?: ReturnType<typeof fs.watch>
  private homebridgeUiRefreshTimer?: ReturnType<typeof setTimeout>
  cachedAccessories: Map<string, any>
  deviceInstances: Map<string, TuyaAccessory>
  _expectedUUIDs?: string[]

  constructor(...props: any[]) {
    ;[this.log, this.config, this.api] = [...props]

    this.cachedAccessories = new Map()
    this.deviceInstances = new Map()
    this.matterManager = new MatterAccessoryManager(this.api, this.log)

    const hapEnabled = typeof this.api.isHapEnabled !== 'function' || this.api.isHapEnabled()
    const hasBothProtocols = Boolean(this.api.matter && hapEnabled)
    const hideMatterRows = Boolean(this.config?.hideMatterDuplicatesInUi && hasBothProtocols)
    try {
      const result = synchronizeHomebridgeUiMatterFilter(this.api, this.config?._bridge?.username, hideMatterRows, this.config?.name)
      if (result === 'added') {
        this.log.info('Added this child bridge to Config UI X’s Matter row filter. Restart Homebridge to load the updated UI setting; Matter remains available to controllers.')
      } else if (result === 'removed') {
        this.log.info('Removed this child bridge from Config UI X’s Matter row filter. Restart Homebridge once to show its Matter rows in the UI again.')
      } else if (hideMatterRows && result === 'unchanged') {
        this.log.info('Config UI X is set to hide this bridge’s Matter accessory rows. Matter remains available to controllers.')
      } else if (hasBothProtocols && !hideMatterRows) {
        this.log.info('Homebridge UI lists HomeKit and Matter rows separately. Enable hideMatterDuplicatesInUi to hide the Matter rows in Config UI X while keeping Matter enabled.')
      } else if (hideMatterRows && result.startsWith('unavailable-')) {
        this.log.warn('Could not update Config UI X’s Matter row filter (reason: %s). Add this child bridge username to Config UI X > Settings > Accessory Control > Instance Blacklist manually.', result.slice('unavailable-'.length))
      }
    } catch (error) {
      this.log.warn('Could not update Config UI X’s Matter row filter: %s', error)
    }

    this.homebridgeUiLayoutPath = getHomebridgeUiLayoutPath(this.api)
    this.homebridgeUiHiddenSerials = getHomebridgeUiHiddenSerials(this.api)
    this.homebridgeUiLayoutRecords = this.homebridgeUiLayoutPath ? readHomebridgeUiAccessoryRecords(this.homebridgeUiLayoutPath) : []
    this.homebridgeUiLayoutSignature = JSON.stringify(this.homebridgeUiLayoutRecords)
    this.automaticOnOffGroups = []
    this.configuredLinkedSwitchGroups = this.config?.linkedSwitchGroups || []
    this.relayExcludedDeviceIds = new Set((this.config?.devices || []).filter((device) => device.disabled || device.excludeFromRelayGroups || this._isHomeKitHidden(device)).map((device) => String(device.id || '').trim()))
    this.groupedAccessoryNames = new Map()
    this.groupedSwitchDataPoints = new Map()
    this._refreshAutomaticOnOffGroups()
    this.linkedSwitchManager = new LinkedSwitchManager(this.log)
    this._refreshLinkedSwitchGroups()
    this.matterManager.setExpectedDevices((this.config?.devices || []).filter((device) => !this._isGroupedAccessory(device)))
    this.api.hap.EnergyCharacteristics = EnergyCharacteristicsFactory(this.api.hap.Characteristic)

    if (!this.config || !this.config.devices) {
      this.log('No devices found. Check that you have specified them in your config.json file.')
      return
    }

    // A disabled device is deliberately left out of the expected set, so its cached
    // accessory is dropped by configureAccessory instead of lingering in HomeKit as an
    // unresponsive tile.
    this._expectedUUIDs = this.config.devices
      .filter((device: TuyaDeviceConfig) => !device.disabled && !this._isHomeKitHidden(device) && !this._isGroupedAccessory(device))
      .map((device: TuyaDeviceConfig) => UUID.generate(UUID_NAMESPACE + (device.fake ? ':fake:' : ':') + device.id))

    this.api.on('didFinishLaunching', () => {
      this.discoverDevices()
    })

    this._watchHomebridgeUiLayout()
    this.api.on('shutdown', () => this._stopHomebridgeUiLayoutWatcher())
  }

  private _hiddenDeviceIdsFromUiLayout(): Set<string> {
    return new Set(
      (this.config?.devices || [])
        .filter((device) => {
          const deviceId = String(device.id || '').trim()
          return this.homebridgeUiHiddenSerials.has(deviceId) || this.homebridgeUiHiddenSerials.has(deviceId.slice(8))
        })
        .map((device) => String(device.id || '').trim()),
    )
  }

  private _refreshAutomaticOnOffGroups(): void {
    const excludedDeviceIds = new Set([...this.relayExcludedDeviceIds, ...this._hiddenDeviceIdsFromUiLayout()])
    const devices = (this.config?.devices || []).filter((device) => !excludedDeviceIds.has(String(device.id || '').trim()))
    this.automaticOnOffGroups = createSameNameOnOffGroups(devices, this.homebridgeUiLayoutRecords)
    this.groupedAccessoryNames.clear()
    this.groupedSwitchDataPoints.clear()

    const deviceTypes = new Map(
      devices.map((device) => [
        String(device.id).trim(),
        String(device.type || '')
          .trim()
          .toLowerCase(),
      ]),
    )
    this.automaticOnOffGroups.forEach((group) => {
      const primary = group.members.find((member) => deviceTypes.get(member.deviceId) === 'simplelight') || group.members[0]
      group.members.forEach((member) => {
        if (member.deviceId === primary.deviceId && String(member.dp) === String(primary.dp)) return

        const type = deviceTypes.get(member.deviceId)
        if (type === 'simplelight') {
          this.groupedAccessoryNames.set(member.deviceId, group.name || '')
        } else if (type === 'switch') {
          const dataPoints = this.groupedSwitchDataPoints.get(member.deviceId) || new Set<string>()
          dataPoints.add(String(member.dp))
          this.groupedSwitchDataPoints.set(member.deviceId, dataPoints)
        }
      })
    })
  }

  private _isGroupedAccessory(device: TuyaDeviceConfig): boolean {
    const deviceId = String(device.id || '').trim()
    if (this.groupedAccessoryNames.has(deviceId)) return true

    if (
      String(device.type || '')
        .trim()
        .toLowerCase() !== 'switch'
    )
      return false
    const switchCount = Math.min(32, Math.max(1, Math.trunc(Number(device.switchCount)) || 1))
    const groupedDataPoints = this.groupedSwitchDataPoints.get(deviceId)
    return Boolean(groupedDataPoints && Array.from({ length: switchCount }, (_value, index) => groupedDataPoints.has(String(index + 1))).every(Boolean))
  }

  private _withHomebridgeUiNames(device: TuyaDeviceConfig): TuyaDeviceConfig {
    const deviceId = String(device.id || '').trim()
    const serials = new Set([deviceId, deviceId.slice(8)])
    const getLayoutRecords = (serviceName: string) => this.homebridgeUiLayoutRecords.filter((record) => serials.has(record.serial.trim()) && record.name.trim() === serviceName.trim())
    const addUiServiceOverrides = (baseDevice: TuyaDeviceConfig, overrides: { id: string; type: HomeKitPowerServiceType }[]): TuyaDeviceConfig => {
      if (!overrides.length) return baseDevice

      const configured = baseDevice.homeKitServices
      if (Array.isArray(configured)) {
        const configuredIds = new Set(
          configured
            .map((item: any) => item?.id ?? item?.subtype ?? item?.service)
            .filter((id: unknown) => id !== undefined && id !== null)
            .map(String),
        )
        const missingOverrides = overrides.filter((override) => !configuredIds.has(override.id))
        return missingOverrides.length ? { ...baseDevice, homeKitServices: [...configured, ...missingOverrides] } : baseDevice
      }

      if (configured && typeof configured === 'object') {
        const merged = { ...(configured as Record<string, unknown>) }
        let changed = false
        overrides.forEach(({ id, type }) => {
          if (Object.prototype.hasOwnProperty.call(merged, id)) return
          merged[id] = type
          changed = true
        })
        return changed ? { ...baseDevice, homeKitServices: merged } : baseDevice
      }

      return { ...baseDevice, homeKitServices: overrides }
    }

    if (
      String(device.type || '')
        .trim()
        .toLowerCase() === 'simplelight'
    ) {
      const serviceName = String(device.name || '').trim()
      const records = getLayoutRecords(serviceName)
      const customName = records.find((record) => record.customName?.trim())?.customName?.trim()
      const serviceType = getHomeKitServiceTypeFromUi(records.find((record) => record.customType?.trim())?.customType)
      const updated = customName ? { ...device, name: customName } : device
      return addUiServiceOverrides(updated, serviceType ? [{ id: 'primary', type: serviceType }] : [])
    }

    if (
      String(device.type || '')
        .trim()
        .toLowerCase() !== 'switch'
    )
      return device

    const switchCount = Math.min(32, Math.max(1, Math.trunc(Number(device.switchCount)) || 1))
    const configuredNames = Array.isArray(device.switchNames) ? device.switchNames : []
    const serviceOverrides: { id: string; type: HomeKitPowerServiceType }[] = []
    const switchNames = Array.from({ length: switchCount }, (_value, index) => {
      const configuredName = typeof configuredNames[index] === 'string' ? configuredNames[index].trim() : ''
      const serviceName = configuredName || `${String(device.name || '').trim()} ${index + 1}`
      const records = getLayoutRecords(serviceName)
      const serviceType = getHomeKitServiceTypeFromUi(records.find((record) => record.customType?.trim())?.customType)
      if (serviceType) {
        serviceOverrides.push({ id: `switch ${index + 1}`, type: serviceType })
        this.log.info('Applying Homebridge UI service type %s to switch %s on %s.', serviceType, index + 1, device.name)
      }
      return records.find((record) => record.customName?.trim())?.customName?.trim() || configuredNames[index]
    })
    const updated = { ...device, switchNames }
    return addUiServiceOverrides(updated, serviceOverrides)
  }

  private _refreshLinkedSwitchGroups(): void {
    const excludedDeviceIds = new Set([...this.relayExcludedDeviceIds, ...this._hiddenDeviceIdsFromUiLayout()])
    const explicitGroups = this.configuredLinkedSwitchGroups
      .map((group) => ({
        ...group,
        members: Array.isArray(group.members) ? group.members.filter((member) => !excludedDeviceIds.has(String(member.deviceId || '').trim())) : [],
      }))
      .filter((group) => group.members.length > 1)
    const automaticGroups = this.automaticOnOffGroups
      .map((group) => ({
        ...group,
        members: group.members.filter((member) => !excludedDeviceIds.has(String(member.deviceId || '').trim())),
      }))
      .filter((group) => group.members.length > 1)
    const groupKey = (group: LinkedSwitchGroup): string =>
      group.members
        .map((member) => `${member.deviceId}:${member.dp}`)
        .sort()
        .join('|')
    const explicitGroupKeys = new Set(explicitGroups.map(groupKey))
    this.linkedSwitchGroups = [...explicitGroups, ...automaticGroups.filter((group) => !explicitGroupKeys.has(groupKey(group)))]
    this.linkedSwitchManager.reset()
    this.linkedSwitchManager.bind(this.linkedSwitchGroups, this.deviceInstances)
  }

  private _watchHomebridgeUiLayout(): void {
    if (!this.homebridgeUiLayoutPath) return

    const accessoriesDirectory = path.dirname(this.homebridgeUiLayoutPath)
    const storageDirectory = path.dirname(accessoriesDirectory)
    try {
      this.homebridgeUiStorageWatcher = fs.watch(storageDirectory, { persistent: false }, (_event, filename) => {
        if (!filename || String(filename) === path.basename(accessoriesDirectory)) {
          this._watchHomebridgeUiAccessoriesDirectory()
          this._scheduleHomebridgeUiLayoutRefresh()
        }
      })
      this.homebridgeUiStorageWatcher.on('error', (error) => {
        this.log.debug('Could not watch Homebridge storage for accessory layout changes: %s', error.message)
        this.homebridgeUiStorageWatcher?.close()
        this.homebridgeUiStorageWatcher = undefined
      })
    } catch (error: any) {
      this.log.debug('Could not watch Homebridge storage for accessory layout changes: %s', error.message)
    }

    this._watchHomebridgeUiAccessoriesDirectory()
  }

  private _watchHomebridgeUiAccessoriesDirectory(): void {
    if (!this.homebridgeUiLayoutPath || this.homebridgeUiAccessoriesWatcher) return

    try {
      this.homebridgeUiAccessoriesWatcher = fs.watch(path.dirname(this.homebridgeUiLayoutPath), { persistent: false }, (_event, filename) => {
        if (!filename || String(filename) === path.basename(this.homebridgeUiLayoutPath as string)) this._scheduleHomebridgeUiLayoutRefresh()
      })
      this.homebridgeUiAccessoriesWatcher.on('error', (error) => {
        this.log.debug('Could not watch Homebridge accessory layout changes: %s', error.message)
        this.homebridgeUiAccessoriesWatcher?.close()
        this.homebridgeUiAccessoriesWatcher = undefined
      })
    } catch (_error) {
      // The directory may be created later; the storage-directory watcher retries then.
    }
  }

  private _scheduleHomebridgeUiLayoutRefresh(): void {
    if (this.homebridgeUiRefreshTimer) clearTimeout(this.homebridgeUiRefreshTimer)
    this.homebridgeUiRefreshTimer = setTimeout(() => {
      this.homebridgeUiRefreshTimer = undefined
      if (!this.homebridgeUiLayoutPath) return

      const hiddenSerials = readHomebridgeUiHiddenSerials(this.homebridgeUiLayoutPath)
      if (!hiddenSerials) return
      const layoutRecords = readHomebridgeUiAccessoryRecords(this.homebridgeUiLayoutPath)
      const layoutSignature = JSON.stringify(layoutRecords)
      const hiddenUnchanged = hiddenSerials.size === this.homebridgeUiHiddenSerials.size && [...hiddenSerials].every((serial) => this.homebridgeUiHiddenSerials.has(serial))
      if (hiddenUnchanged && layoutSignature === this.homebridgeUiLayoutSignature) return

      this.homebridgeUiHiddenSerials = hiddenSerials
      this.homebridgeUiLayoutRecords = layoutRecords
      this.homebridgeUiLayoutSignature = layoutSignature
      this._refreshAutomaticOnOffGroups()
      this._refreshLinkedSwitchGroups()
      this.log.info('Updated linked switch relay groups from the Homebridge accessory layout. Restart Homebridge to apply accessory consolidation changes.')
    }, 200)
    this.homebridgeUiRefreshTimer.unref?.()
  }

  private _stopHomebridgeUiLayoutWatcher(): void {
    if (this.homebridgeUiRefreshTimer) clearTimeout(this.homebridgeUiRefreshTimer)
    this.homebridgeUiStorageWatcher?.close()
    this.homebridgeUiAccessoriesWatcher?.close()
    this.homebridgeUiStorageWatcher = undefined
    this.homebridgeUiAccessoriesWatcher = undefined
    this.homebridgeUiRefreshTimer = undefined
  }

  discoverDevices(): void {
    const devices: Record<string, TuyaDeviceConfig & { name: string }> = {}
    const connectedDevices: string[] = []
    const fakeDevices: (TuyaDeviceConfig & { name: string })[] = []

    this.config.devices.forEach((device: TuyaDeviceConfig) => {
      try {
        device.id = ('' + device.id).trim()
        device.key = ('' + device.key).trim()
        device.type = ('' + device.type).trim()
        device.ip = ('' + (device.ip || '')).trim()
      } catch (_ex) {
        /* ignore */
      }

      if (device.disabled) return this.log.info('Skipping disabled device %s (%s).', device.name || 'Unnamed device', device.id)

      if (!device.type) return this.log.error("%s (%s) doesn't have a type defined.", device.name || 'Unnamed device', device.id)
      if (!CLASS_DEF[device.type.toLowerCase()]) return this.log.error("%s (%s) doesn't have a valid type defined.", device.name || 'Unnamed device', device.id)

      if (device.fake) fakeDevices.push({ name: device.id.slice(8), ...device })
      else devices[device.id] = { name: device.id.slice(8), ...device }
    })

    const deviceIds = Object.keys(devices)
    if (deviceIds.length === 0) {
      if (this.config.devices.some((device: TuyaDeviceConfig) => device.disabled) && fakeDevices.length === 0) return this.log.info('All configured devices are disabled.')

      return this.log.error('No valid configured devices found.')
    }

    // A device configured with both an IP and a protocol version has nothing left to
    // learn from UDP discovery, so it connects straight away instead of waiting out the
    // discovery window. This is what makes routed setups work: discovery relies on UDP
    // broadcasts, and those do not cross subnets, so a device on a separate IoT VLAN can
    // never be discovered no matter how long we wait for it.
    //
    // A device with an IP but no version still goes through discovery, because discovery
    // is where the version is learned. Guessing is worse than waiting here: the fallback
    // is 3.1, and speaking 3.1 to a 3.3 device fails without saying why.
    const directIds = deviceIds.filter((deviceId) => devices[deviceId].ip && devices[deviceId].version)
    const cachedOnlyIds = deviceIds.filter((deviceId) => {
      const config = devices[deviceId]
      return !config.ip && !config.parentId && !config.gatewayId && config.useCachedState === true && config.initialState && Object.keys(config.initialState).length > 0
    })
    const orderedDirectIds: string[] = []
    const visiting = new Set<string>()
    const visited = new Set<string>()
    const addInParentOrder = (deviceId: string): void => {
      if (visited.has(deviceId) || visiting.has(deviceId)) return
      visiting.add(deviceId)
      const parentId = devices[deviceId].parentId || devices[deviceId].gatewayId
      if (parentId && devices[parentId]) addInParentOrder(parentId)
      visiting.delete(deviceId)
      visited.add(deviceId)
      orderedDirectIds.push(deviceId)
    }
    directIds.forEach(addInParentOrder)
    const discoveryIds = deviceIds.filter((deviceId) => !directIds.includes(deviceId) && !cachedOnlyIds.includes(deviceId))

    orderedDirectIds.forEach((deviceId) => {
      connectedDevices.push(deviceId)

      this.log.info('Connecting directly to %s (%s) via %s.', devices[deviceId].name, deviceId, devices[deviceId].ip)

      this.addDeviceAccessory(devices[deviceId], deviceId)
    })

    this.linkedSwitchManager.bind(this.linkedSwitchGroups, this.deviceInstances)

    cachedOnlyIds.forEach((deviceId) => {
      connectedDevices.push(deviceId)
      this.log.info('Adding cached-only device %s (%s).', devices[deviceId].name, deviceId)
      this.addDeviceAccessory({ ...devices[deviceId], fake: true }, deviceId, 'cached accessory')
    })

    this.linkedSwitchManager.bind(this.linkedSwitchGroups, this.deviceInstances)

    if (discoveryIds.length > 0) {
      this.log.info('Starting discovery...')

      TuyaDiscovery.start({ ids: discoveryIds, log: this.log }).on('discover', (config: any) => {
        if (!config || !config.id) return
        if (!devices[config.id]) return this.log.warn('Discovered a device that has not been configured yet (%s@%s).', config.id, config.ip)
        if (devices[config.id].ip && devices[config.id].ip !== config.ip) {
          return this.log.warn('Ignoring discovery for %s from an unexpected address (%s).', config.id, config.ip)
        }

        connectedDevices.push(config.id)

        this.log.info('Discovered %s (%s) identified as %s (%s)', devices[config.id].name, config.id, devices[config.id].type, config.version)

        this.addDeviceAccessory(
          {
            ...devices[config.id],
            ip: config.ip,
            // UDP discovery is unauthenticated, so it may supply a version only
            // when the administrator did not configure one explicitly.
            ...(!devices[config.id].version && config.version ? { version: config.version } : {}),
          },
          config.id,
          'discovered accessory',
        )
        this.linkedSwitchManager.bind(this.linkedSwitchGroups, this.deviceInstances)
      })
    }

    fakeDevices.forEach((config) => {
      this.log.info('Adding fake device: %s', config.name)
      this.addAccessory(
        new TuyaAccessory({
          ...config,
          log: this.log,
          UUID: UUID.generate(UUID_NAMESPACE + ':fake:' + config.id),
          connect: false,
        }),
      )
    })

    // Nothing is waiting on discovery, so there is no window to time out.
    if (discoveryIds.length === 0) return

    setTimeout(() => {
      discoveryIds.forEach((deviceId) => {
        if (connectedDevices.includes(deviceId)) return

        if (devices[deviceId].ip) {
          this.log.info('Failed to discover %s (%s) in time but will connect via %s.', devices[deviceId].name, deviceId, devices[deviceId].ip)

          this.addDeviceAccessory(devices[deviceId], deviceId)
          this.linkedSwitchManager.bind(this.linkedSwitchGroups, this.deviceInstances)
        } else {
          this.log.warn('Failed to discover %s (%s) in time but will keep looking.', devices[deviceId].name, deviceId)
        }
      })
    }, 60000)
  }

  addDeviceAccessory(config: TuyaDeviceConfig & { name: string }, deviceId: string, label: string = 'accessory'): void {
    try {
      const parentId = config.parentId || config.gatewayId
      const parent = parentId ? this.deviceInstances.get(parentId) : undefined
      if (parentId && !parent) {
        this.log.warn('Parent gateway %s for %s is not configured or has not started yet.', parentId, deviceId)
      }
      const deviceConfig = this._withHomebridgeUiNames(config)
      const device = new TuyaAccessory({
        ...deviceConfig,
        groupedSwitchDPs: [...(this.groupedSwitchDataPoints.get(String(deviceId).trim()) || [])],
        key: config.key || parent?.context.key,
        ip: config.ip || parent?.context.ip,
        version: config.version || parent?.context.version,
        parent,
        log: this.log,
        UUID: UUID.generate(UUID_NAMESPACE + ':' + deviceId),
        connect: false,
      })
      this.deviceInstances.set(deviceId, device)
      const groupedName = this.groupedAccessoryNames.get(deviceId)
      const fullyGrouped = this._isGroupedAccessory(config)
      if (groupedName || fullyGrouped) {
        if (groupedName) this.log.info('Keeping %s connected as a member of grouped HomeKit light %s.', config.name, groupedName)
        else this.log.info('Keeping %s connected because its switch services are represented by grouped HomeKit controls.', config.name)
        device._connect()
        return
      }
      if (this._isHomeKitHidden(config)) {
        if (config.hideFromHome) this.log.info('Keeping %s connected without publishing it to Apple Home or Matter.', config.name)
        else this.log.info('Keeping %s connected for child devices without publishing it to HomeKit.', config.name)
        device._connect()
        return
      }
      this.addAccessory(device)
      this.matterManager.add(device)
    } catch (err: any) {
      this.log.error('Failed to add %s %s (%s): %s', label, config.name, deviceId, err && err.stack ? err.stack : err)
    }
  }

  private _isHomeKitHidden(device: TuyaDeviceConfig): boolean {
    const type = String(device.type || '')
      .trim()
      .toLowerCase()
    return Boolean(device.hideFromHome) || type === 'gateway' || type === 'zigbeegateway'
  }

  registerPlatformAccessories(platformAccessories: any | any[]): void {
    this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, Array.isArray(platformAccessories) ? platformAccessories : [platformAccessories])
  }

  configureAccessory(accessory: any): void {
    if (accessory instanceof PlatformAccessory && this._expectedUUIDs && this._expectedUUIDs.includes(accessory.UUID)) {
      this.cachedAccessories.set(accessory.UUID, accessory)
      const writePermission = Perms?.WRITE || Characteristic?.Perms?.WRITE
      const notifyPermission = Perms?.NOTIFY || Characteristic?.Perms?.NOTIFY
      accessory.services.forEach((service: any) => {
        if (service.UUID === Service.AccessoryInformation.UUID) return
        service.characteristics.some((characteristic: any) => {
          if (
            !characteristic.props ||
            !Array.isArray(characteristic.props.perms) ||
            characteristic.props.perms.length !== 3 ||
            !(characteristic.props.perms.includes(writePermission) && characteristic.props.perms.includes(notifyPermission))
          )
            return

          this.log.info('Marked %s unreachable by faulting Service.%s.%s', accessory.displayName, service.displayName, characteristic.displayName)

          characteristic.updateValue(new Error('Unreachable'))
          return true
        })
      })
    } else {
      setTimeout(() => {
        this.removeAccessory(accessory)
      }, 1000)
    }
  }

  configureMatterAccessory(accessory: any): void {
    this.matterManager.configureAccessory(accessory)
  }

  addAccessory(device: any): void {
    const deviceConfig = device.context
    const type = (deviceConfig.type || '').toLowerCase()

    const Accessory = CLASS_DEF[type]

    let accessory = this.cachedAccessories.get(deviceConfig.UUID)
    let isCached = true

    if (accessory && accessory.category !== Accessory.getCategory(Categories)) {
      this.log.info('%s has a different type (%s vs %s)', accessory.displayName, accessory.category, Accessory.getCategory(Categories))
      this.removeAccessory(accessory)
      accessory = null
    }

    if (!accessory) {
      accessory = new PlatformAccessory(deviceConfig.name, deviceConfig.UUID, Accessory.getCategory(Categories))
      accessory
        .getService(Service.AccessoryInformation)
        .setCharacteristic(Characteristic.Manufacturer, deviceConfig.manufacturer || 'Unknown')
        .setCharacteristic(Characteristic.Model, deviceConfig.model || 'Unknown')
        .setCharacteristic(Characteristic.SerialNumber, deviceConfig.id.slice(8))

      isCached = false
    }

    if (accessory) {
      const displayName = String(deviceConfig.name || '').trim()
      const displayNameChanged = Boolean(displayName && accessory.displayName !== displayName)
      const accessoryInformation = accessory.getService(Service.AccessoryInformation)
      const nameCharacteristic = accessoryInformation?.getCharacteristic(Characteristic.Name)
      const informationNameChanged = Boolean(displayName && nameCharacteristic && nameCharacteristic.value !== displayName)
      let serviceNameChanged = false

      if (displayNameChanged) {
        this.log.info('Updating cached accessory name from %s to %s.', accessory.displayName, displayName)
        if (typeof accessory.updateDisplayName === 'function') accessory.updateDisplayName(displayName)
        else accessory.displayName = displayName
      }
      if (informationNameChanged) nameCharacteristic.setValue(displayName)

      const powerServiceUUIDs = new Set([Service.Switch, Service.Outlet, Service.Lightbulb, Service.Fan].map((service: any) => service?.UUID).filter(Boolean))
      accessory.services.forEach((service: any) => {
        if (!powerServiceUUIDs.has(service.UUID)) return

        let serviceName = displayName
        const switchMatch = typeof service.subtype === 'string' ? service.subtype.match(/^switch (\d+)$/) : null
        if (switchMatch) {
          const configuredSwitchName = Array.isArray(deviceConfig.switchNames) ? deviceConfig.switchNames[Number(switchMatch[1]) - 1] : undefined
          serviceName = typeof configuredSwitchName === 'string' && configuredSwitchName.trim() ? configuredSwitchName.trim() : displayName ? `${displayName} ${switchMatch[1]}` : ''
        } else if (service.subtype) {
          return
        }

        if (!serviceName) return

        const serviceNameCharacteristic = service.getCharacteristic(Characteristic.Name)
        if (serviceNameCharacteristic.value !== serviceName) {
          serviceNameCharacteristic.setValue(serviceName)
          serviceNameChanged = true
        }
        if (service.displayName !== serviceName) {
          service.displayName = serviceName
          serviceNameChanged = true
        }
      })

      if (displayNameChanged || informationNameChanged || serviceNameChanged) this.api.updatePlatformAccessories?.([accessory])
    }

    this.cachedAccessories.set(deviceConfig.UUID, new Accessory(this, accessory, device, !isCached))
  }

  removeAccessory(homebridgeAccessory: any): void {
    if (!homebridgeAccessory) return

    this.log.warn('Unregistering', homebridgeAccessory.displayName)

    this.cachedAccessories.delete(homebridgeAccessory.UUID)
    const deviceId = [...this.deviceInstances.entries()].find(([, device]) => device.context.UUID === homebridgeAccessory.UUID)?.[0]
    if (deviceId) this.matterManager.remove(deviceId)
    this.api.unregisterPlatformAccessories(PLATFORM_NAME, PLATFORM_NAME, [homebridgeAccessory])
  }

  removeAccessoryByUUID(uuid: string): void {
    if (uuid) this.removeAccessory(this.cachedAccessories.get(uuid))
  }
}

export = registerPlatform
