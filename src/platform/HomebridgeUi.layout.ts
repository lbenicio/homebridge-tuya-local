import fs from 'fs'
import path from 'path'

export interface HomebridgeUiAccessoryRecord {
  serial: string
  name: string
  customName?: string
  customType?: string
  hidden?: boolean
}

export function getHomebridgeUiLayoutPath(api: any): string | undefined {
  const storagePath = api?.user?.storagePath
  if (typeof storagePath !== 'function') return undefined

  try {
    return path.join(storagePath.call(api.user), 'accessories', 'uiAccessoriesLayout.json')
  } catch (_error) {
    return undefined
  }
}

export function readHomebridgeUiHiddenSerials(layoutPath: string): Set<string> | undefined {
  const hiddenSerials = new Set<string>()

  try {
    const layout: unknown = JSON.parse(fs.readFileSync(layoutPath, 'utf8'))

    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit)
        return
      }
      if (!value || typeof value !== 'object') return

      const record = value as Record<string, unknown>
      if (record.hidden === true && typeof record.serial === 'string' && record.serial.trim()) {
        hiddenSerials.add(record.serial.trim())
      }
      Object.values(record).forEach(visit)
    }

    visit(layout)
  } catch (_error) {
    // A missing layout is a valid empty layout; malformed or unreadable files are retried later.
    if (!fs.existsSync(layoutPath)) return hiddenSerials
    return undefined
  }

  return hiddenSerials
}

export function readHomebridgeUiAccessoryRecords(layoutPath: string): HomebridgeUiAccessoryRecord[] {
  const records: HomebridgeUiAccessoryRecord[] = []

  try {
    const layout: unknown = JSON.parse(fs.readFileSync(layoutPath, 'utf8'))

    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit)
        return
      }
      if (!value || typeof value !== 'object') return

      const record = value as Record<string, unknown>
      if (typeof record.serial === 'string' && typeof record.name === 'string') {
        records.push({
          serial: record.serial,
          name: record.name,
          ...(typeof record.customName === 'string' ? { customName: record.customName } : {}),
          ...(typeof record.customType === 'string' ? { customType: record.customType } : {}),
          ...(record.hidden === true ? { hidden: true } : {}),
        })
      }

      Object.values(record).forEach(visit)
    }

    visit(layout)
  } catch (_error) {
    // The Homebridge UI layout is optional and may not exist yet.
  }

  return records
}

export function getHomebridgeUiHiddenSerials(api: any): Set<string> {
  const layoutPath = getHomebridgeUiLayoutPath(api)
  return layoutPath ? readHomebridgeUiHiddenSerials(layoutPath) || new Set<string>() : new Set<string>()
}
