import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getHomebridgeUiHiddenSerials, getHomebridgeUiLayoutPath, readHomebridgeUiAccessoryRecords, readHomebridgeUiHiddenSerials } from '../../src/platform/HomebridgeUi.layout'

const temporaryDirectories: string[] = []

function createLayoutFile(contents: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'homebridge-layout-'))
  temporaryDirectories.push(directory)
  const file = path.join(directory, 'uiAccessoriesLayout.json')
  fs.writeFileSync(file, contents)
  return file
}

afterEach(() => {
  temporaryDirectories.splice(0).forEach((directory) => fs.rmSync(directory, { recursive: true, force: true }))
})

describe('Homebridge UI layout helpers', () => {
  it('resolves Homebridge UI storage paths and tolerates unavailable storage APIs', () => {
    expect(getHomebridgeUiLayoutPath({ user: { storagePath: () => '/var/lib/homebridge' } })).toBe('/var/lib/homebridge/accessories/uiAccessoriesLayout.json')
    expect(getHomebridgeUiLayoutPath({ user: { storagePath: 'not a function' } })).toBeUndefined()
    expect(getHomebridgeUiLayoutPath({})).toBeUndefined()
    expect(
      getHomebridgeUiLayoutPath({
        user: {
          storagePath: () => {
            throw new Error('storage unavailable')
          },
        },
      }),
    ).toBeUndefined()
  })

  it('recursively reads hidden serials and accessory names from nested layout records', () => {
    const file = createLayoutFile(
      JSON.stringify({
        platforms: [{ accessories: [{ serial: ' device-1 ', name: 'Hallway', customName: 'Hallway Light', hidden: true }] }, { serial: 'device-2', name: 'Kitchen', hidden: false }, { serial: '  ', name: 'Ignored', hidden: true }],
      }),
    )

    expect(readHomebridgeUiHiddenSerials(file)).toEqual(new Set(['device-1']))
    expect(readHomebridgeUiAccessoryRecords(file)).toEqual([
      { serial: ' device-1 ', name: 'Hallway', customName: 'Hallway Light', hidden: true },
      { serial: 'device-2', name: 'Kitchen' },
      { serial: '  ', name: 'Ignored', hidden: true },
    ])
  })

  it('treats a missing layout as empty and retries malformed or unreadable hidden layouts', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'homebridge-layout-'))
    temporaryDirectories.push(directory)
    const missingFile = path.join(directory, 'missing.json')
    const malformedFile = createLayoutFile('{invalid json')
    const unreadableFile = path.join(directory, 'unreadable.json')
    fs.mkdirSync(unreadableFile)

    expect(readHomebridgeUiHiddenSerials(missingFile)).toEqual(new Set())
    expect(readHomebridgeUiHiddenSerials(malformedFile)).toBeUndefined()
    expect(readHomebridgeUiHiddenSerials(unreadableFile)).toBeUndefined()
    expect(readHomebridgeUiAccessoryRecords(malformedFile)).toEqual([])
  })

  it('returns an empty hidden set when the API has no usable layout path', () => {
    expect(getHomebridgeUiHiddenSerials({})).toEqual(new Set())
  })
})
