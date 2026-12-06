import fs from 'fs'
import path from 'path'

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

export function getHomebridgeUiHiddenSerials(api: any): Set<string> {
  const layoutPath = getHomebridgeUiLayoutPath(api)
  return layoutPath ? readHomebridgeUiHiddenSerials(layoutPath) || new Set<string>() : new Set<string>()
}
