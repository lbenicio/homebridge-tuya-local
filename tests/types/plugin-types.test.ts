import { describe, expect, it } from 'vitest'
import { TuyaCommand, TuyaProtocolVersion } from '../../src/types'

describe('plugin runtime types', () => {
  it('exports supported Tuya protocol versions and command identifiers', () => {
    expect(Object.values(TuyaProtocolVersion)).toEqual(['3.1', '3.3', '3.4', '3.5'])
    expect(TuyaCommand.CONTROL).toBe(7)
    expect(TuyaCommand.STATUS).toBe(8)
    expect(TuyaCommand.HEART_BEAT).toBe(9)
    expect(TuyaCommand.DP_QUERY).toBe(10)
    expect(TuyaCommand.DP_QUERY_NEW).toBe(16)
    expect(TuyaCommand.SESS_KEY_NEG_START).toBe(3)
    expect(TuyaCommand.SESS_KEY_NEG_RES).toBe(4)
    expect(TuyaCommand.SESS_KEY_NEG_FINISH).toBe(5)
  })
})
