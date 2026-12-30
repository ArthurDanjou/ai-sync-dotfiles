import { describe, expect, test } from 'bun:test'
import {
  mergeServers,
  stripJsonc,
} from '../scripts/setup/install'

describe('stripJsonc', () => {
  test('removes line and block comments', () => {
    const parsed = JSON.parse(stripJsonc('{ // hello\n"a": 1, /* world */ "b": 2 }'))
    expect(parsed).toEqual({ a: 1, b: 2 })
  })

  test('removes trailing commas', () => {
    expect(JSON.parse(stripJsonc('{"a": [1, 2,],}'))).toEqual({ a: [1, 2] })
  })

  test('keeps comment markers inside strings', () => {
    expect(JSON.parse(stripJsonc('{"a": "x // y /* z */"}'))).toEqual({ a: 'x // y /* z */' })
  })
})

describe('mergeServers', () => {
  test('generated entries win, local extras survive', () => {
    expect(mergeServers({ keep: 1, over: 'old' }, { over: 'new' })).toEqual({
      keep: 1,
      over: 'new',
    })
  })

  test('retired names are deleted, other extras survive', () => {
    expect(mergeServers({ keep: 1, 'old-name': 2 }, { current: 3 }, ['old-name'])).toEqual({
      keep: 1,
      current: 3,
    })
  })
})


