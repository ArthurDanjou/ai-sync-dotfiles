import { describe, expect, test } from 'bun:test'
import {
  deepEqual,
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

describe('deepEqual', () => {
  test('compares objects without regard to key order', () => {
    expect(deepEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true)
  })

  test('distinguishes values, arrays and shapes', () => {
    expect(deepEqual({ a: 1 }, { a: 2 })).toBe(false)
    expect(deepEqual([1, 2], [2, 1])).toBe(false)
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(deepEqual(null, {})).toBe(false)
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


