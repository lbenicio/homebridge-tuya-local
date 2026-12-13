import BaseAccessory from './Base.accessory'
import type { DPSState, DPSValue, HomebridgeCallback, HSBColor } from '../types'

interface PendingColorUpdate {
  props: Partial<HSBColor>
  callbacks: HomebridgeCallback[]
  timer?: ReturnType<typeof setTimeout>
}

type RGBColorFormat = 'HSB' | 'JSON'

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

class RGBLightAccessory extends BaseAccessory {
  static getCategory(Categories: any): number {
    return Categories.LIGHTBULB
  }

  dpPower!: string
  dpMode!: string
  declare dpColor: string
  cmdColor!: string
  private _colorFormat: RGBColorFormat = 'HSB'
  private _pendingColorUpdate: PendingColorUpdate | null = null

  constructor(...props: any[]) {
    super(...props)
  }

  _registerPlatformAccessory(): void {
    const { Service } = this.hap
    this.accessory.addService(Service.Lightbulb, this.device.context.name)
    super._registerPlatformAccessory()
  }

  _registerCharacteristics(dps: DPSState): void {
    const { Service, Characteristic } = this.hap
    const service = this.accessory.getService(Service.Lightbulb)
    this._checkServiceName(service, this.device.context.name)

    this.dpPower = this._getCustomDP(this.device.context.dpPower) || '20'
    this.dpMode = this._getCustomDP(this.device.context.dpMode) || '21'
    this.dpColor = this._getCustomDP(this.device.context.dpColor) || '24'
    this._colorFormat = this._getColorFormat(dps[this.dpColor])
    this.cmdColor = typeof this.device.context.cmdColor === 'string' && this.device.context.cmdColor.trim() ? this.device.context.cmdColor.trim() : 'colour'

    const initialColor = this._decodeColor(dps[this.dpColor])
    const characteristicOn = service.getCharacteristic(Characteristic.On).updateValue(this._getHomeKitBoolean(dps[this.dpPower])).on('get', this.getBooleanState.bind(this, this.dpPower)).on('set', this.setState.bind(this, this.dpPower))
    const characteristicBrightness = service.getCharacteristic(Characteristic.Brightness).updateValue(initialColor.b).on('get', this.getBrightness.bind(this)).on('set', this.setBrightness.bind(this))
    const characteristicHue = service.getCharacteristic(Characteristic.Hue).updateValue(initialColor.h).on('get', this.getHue.bind(this)).on('set', this.setHue.bind(this))
    const characteristicSaturation = service.getCharacteristic(Characteristic.Saturation).updateValue(initialColor.s).on('get', this.getSaturation.bind(this)).on('set', this.setSaturation.bind(this))

    this.device.on('change', (changes: DPSState, state: DPSState) => {
      if (Object.prototype.hasOwnProperty.call(changes, this.dpPower)) this._updateBooleanCharacteristic(characteristicOn, changes[this.dpPower])
      if (!Object.prototype.hasOwnProperty.call(changes, this.dpColor)) return

      const color = this._decodeColor(state[this.dpColor])
      if (characteristicBrightness.value !== color.b) characteristicBrightness.updateValue(color.b)
      if (characteristicHue.value !== color.h) characteristicHue.updateValue(color.h)
      if (characteristicSaturation.value !== color.s) characteristicSaturation.updateValue(color.s)
    })
  }

  getBrightness(callback: HomebridgeCallback): void {
    this._getColorCharacteristic('b', callback)
  }

  setBrightness(value: DPSValue, callback: HomebridgeCallback): void {
    this._queueColorUpdate({ b: Number(value) }, callback)
  }

  getHue(callback: HomebridgeCallback): void {
    this._getColorCharacteristic('h', callback)
  }

  setHue(value: DPSValue, callback: HomebridgeCallback): void {
    this._queueColorUpdate({ h: Number(value) }, callback)
  }

  getSaturation(callback: HomebridgeCallback): void {
    this._getColorCharacteristic('s', callback)
  }

  setSaturation(value: DPSValue, callback: HomebridgeCallback): void {
    this._queueColorUpdate({ s: Number(value) }, callback)
  }

  private _getColorCharacteristic(property: keyof HSBColor, callback: HomebridgeCallback): void {
    this.getState(this.dpColor, (err, value) => {
      if (err) return callback(err)
      callback(null, this._decodeColor(value)[property])
    })
  }

  private _decodeColor(value: unknown): HSBColor {
    let parsed = value
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value)
      } catch (_error) {
        if (/^[0-9a-f]{12}$/i.test(value)) {
          return {
            h: clamp(parseInt(value.slice(0, 4), 16), 0, 360),
            s: clamp(parseInt(value.slice(4, 8), 16) / 10, 0, 100),
            b: clamp(parseInt(value.slice(8, 12), 16) / 10, 0, 100),
          }
        }
        return { h: 0, s: 0, b: 0 }
      }
    }

    if (!parsed || typeof parsed !== 'object') return { h: 0, s: 0, b: 0 }

    const color = parsed as Record<string, unknown>
    const hue = Number(color.h)
    const saturation = Number(color.s)
    const brightness = Number(color.v)

    return {
      h: clamp(Number.isFinite(hue) ? hue : 0, 0, 360),
      s: clamp(Number.isFinite(saturation) ? saturation / 10 : 0, 0, 100),
      b: clamp(Number.isFinite(brightness) ? brightness / 10 : 0, 0, 100),
    }
  }

  private _queueColorUpdate(props: Partial<HSBColor>, callback: HomebridgeCallback): void {
    if (!this._pendingColorUpdate) this._pendingColorUpdate = { props: {}, callbacks: [] }

    if (this._pendingColorUpdate.timer) clearTimeout(this._pendingColorUpdate.timer)
    this._pendingColorUpdate.props = { ...this._pendingColorUpdate.props, ...props }
    this._pendingColorUpdate.callbacks.push(callback)
    this._pendingColorUpdate.timer = setTimeout(() => this._flushColorUpdate(), 100)
  }

  private _flushColorUpdate(): void {
    const pending = this._pendingColorUpdate
    if (!pending) return
    this._pendingColorUpdate = null

    const color = { ...this._decodeColor(this.device.state[this.dpColor]), ...pending.props }
    const h = Math.round(clamp(Number(color.h) || 0, 0, 360))
    const s = Math.round(clamp(Number(color.s) || 0, 0, 100) * 10)
    const v = Math.round(clamp(Number(color.b) || 0, 0, 100) * 10)
    const value =
      this._colorFormat === 'JSON'
        ? JSON.stringify({ h, s, v })
        : [h, s, v]
            .map((component) => component.toString(16).padStart(4, '0'))
            .join('')
            .toUpperCase()

    this.setMultiState({ [this.dpMode]: this.cmdColor, [this.dpColor]: value }, (err) => {
      pending.callbacks.forEach((callback) => {
        try {
          callback(err || null)
        } catch (_error) {
          // A callback failure should not prevent the other pending writes from completing.
        }
      })
    })
  }

  private _getColorFormat(value: unknown): RGBColorFormat {
    const setting = this.device.context.rgbColorFormat || this.device.context.colorFunction
    const configuredFormat = typeof setting === 'string' ? setting.trim().toUpperCase() : ''
    if (configuredFormat === 'HSB' || configuredFormat === 'JSON') return configuredFormat
    if (configuredFormat) throw new Error(`The RGB color format must be HSB or JSON: ${setting}`)

    if (value && typeof value === 'object') return 'JSON'
    if (typeof value === 'string' && value.trim().startsWith('{')) return 'JSON'
    return 'HSB'
  }
}

export default RGBLightAccessory
