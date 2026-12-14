import fs from 'fs'
import path from 'path'

const CONFIG_UI_PLATFORM = 'config'
const TUYA_PLATFORM = 'TuyaLocalPlatform'
const PLUGIN_MARKER_FILE = '.homebridge-tuya-local-ui-matter-filter.json'

interface MatterFilterMarker {
  username: string
  addedByPlugin: boolean
}

export type HomebridgeUiMatterFilterResult = 'added' | 'removed' | 'unchanged' | 'unavailable-storage-path' | 'unavailable-config-file' | 'unavailable-config-ui-platform' | 'unavailable-bridge-username'

function getIndentation(contents: string): number | string {
  const propertyIndentation = contents.match(/\n([\t ]+)"[^\n"]+"\s*:/)?.[1]
  if (!propertyIndentation) return 2
  return propertyIndentation.includes('\t') ? '\t' : propertyIndentation.length
}

function readMarker(markerPath: string): MatterFilterMarker | undefined {
  try {
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as Partial<MatterFilterMarker>
    if (typeof marker.username !== 'string' || typeof marker.addedByPlugin !== 'boolean') return undefined
    return { username: marker.username, addedByPlugin: marker.addedByPlugin }
  } catch (_error) {
    return undefined
  }
}

function writeJsonAtomically(filePath: string, contents: string, mode: number): void {
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(temporaryPath, contents, { mode })
    fs.renameSync(temporaryPath, filePath)
  } catch (error) {
    try {
      fs.rmSync(temporaryPath, { force: true })
    } catch (_cleanupError) {
      // Keep the original write error.
    }
    throw error
  }
}

/**
 * Config UI X only filters Matter rows using its own platform configuration.
 * Manage this bridge's username there when the user enables the plugin option.
 */
export function synchronizeHomebridgeUiMatterFilter(api: any, bridgeUsername: string | undefined, enabled: boolean, platformName?: string): HomebridgeUiMatterFilterResult {
  let storagePath: unknown
  try {
    storagePath = api?.user?.storagePath?.()
  } catch (_error) {
    return 'unavailable-storage-path'
  }
  if (typeof storagePath !== 'string' || !storagePath) return 'unavailable-storage-path'

  const markerPath = path.join(storagePath, PLUGIN_MARKER_FILE)
  const marker = readMarker(markerPath)
  let username = enabled ? String(bridgeUsername || '').trim() : ''
  if (!enabled && !marker) return 'unchanged'

  const configPathCandidates = [
    ...(process.env.UIX_CONFIG_PATH ? [path.resolve(process.env.UIX_CONFIG_PATH)] : []),
    ...(typeof api?.user?.configPath === 'function' ? [api.user.configPath.call(api.user)] : []),
    path.join(storagePath, 'config.json'),
  ]
  const configPath = [...new Set(configPathCandidates)].find((candidate) => {
    try {
      return fs.statSync(candidate).isFile()
    } catch (_error) {
      return false
    }
  })
  if (!configPath) return 'unavailable-config-file'

  let contents: string
  let config: Record<string, any>
  try {
    contents = fs.readFileSync(configPath, 'utf8')
    config = JSON.parse(contents) as Record<string, any>
  } catch (_error) {
    return 'unavailable-config-file'
  }

  const configUi = Array.isArray(config.platforms) ? config.platforms.find((platform) => platform?.platform === CONFIG_UI_PLATFORM) : undefined
  if (!configUi) return 'unavailable-config-ui-platform'

  if (enabled && !username) {
    const pluginPlatforms = Array.isArray(config.platforms) ? config.platforms.filter((platform) => platform?.platform === TUYA_PLATFORM) : []
    const namedPlatforms = platformName ? pluginPlatforms.filter((platform) => platform?.name === platformName) : []
    const candidates = namedPlatforms.length ? namedPlatforms : pluginPlatforms
    const bridgeUsernames = candidates.map((platform) => String(platform?._bridge?.username || '').trim()).filter(Boolean)
    if (bridgeUsernames.length !== 1) return 'unavailable-bridge-username'
    username = bridgeUsernames[0]
  }

  const controlSettings = configUi.accessoryControl && typeof configUi.accessoryControl === 'object' ? configUi.accessoryControl : {}
  const blacklist = Array.isArray(controlSettings.instanceBlacklist) ? [...controlSettings.instanceBlacklist] : []
  const includesUsername = (candidate: string): boolean => blacklist.some((item) => typeof item === 'string' && item.trim().toLowerCase() === candidate.toLowerCase())
  let changed = false
  let nextMarker: MatterFilterMarker | undefined

  if (username) {
    if (marker?.addedByPlugin && marker.username !== username && includesUsername(marker.username)) {
      const previousIndex = blacklist.findIndex((item) => typeof item === 'string' && item.trim().toLowerCase() === marker.username.toLowerCase())
      if (previousIndex >= 0) {
        blacklist.splice(previousIndex, 1)
        changed = true
      }
    }

    if (!includesUsername(username)) {
      blacklist.push(username)
      changed = true
      nextMarker = { username, addedByPlugin: true }
    } else {
      // Preserve entries that were already configured by the user. The plugin
      // removes an entry later only when it recorded that it added it.
      nextMarker = marker?.username === username ? marker : { username, addedByPlugin: false }
    }
  } else if (marker?.addedByPlugin && includesUsername(marker.username)) {
    const previousIndex = blacklist.findIndex((item) => typeof item === 'string' && item.trim().toLowerCase() === marker.username.toLowerCase())
    if (previousIndex >= 0) {
      blacklist.splice(previousIndex, 1)
      changed = true
    }
  }

  if (changed) {
    controlSettings.instanceBlacklist = blacklist
    configUi.accessoryControl = controlSettings
    const mode = fs.statSync(configPath).mode & 0o777
    writeJsonAtomically(configPath, `${JSON.stringify(config, null, getIndentation(contents))}\n`, mode)
  }

  if (nextMarker) {
    writeJsonAtomically(markerPath, `${JSON.stringify(nextMarker, null, 2)}\n`, 0o600)
  } else if (marker) {
    fs.rmSync(markerPath, { force: true })
  }

  if (changed) return username ? 'added' : 'removed'
  return 'unchanged'
}
