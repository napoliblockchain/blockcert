import { describe, expect, it } from 'vitest'
import { t } from '../src/i18n'

describe('i18n', () => {
  it('returns the English source for en', () => expect(t('en', 'Verify')).toBe('Verify'))
  it('translates to Italian', () => expect(t('it', 'Verify')).toBe('Verifica'))
  it('falls back to the source when missing', () => expect(t('it', 'Unknown text')).toBe('Unknown text'))
  it('replaces named placeholders', () => expect(t('en', 'Hello {name}', { name: 'x' })).toBe('Hello x'))
})

describe('Italian catalog coverage', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { it: italian } = await import('../src/i18n/it')

  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name: string) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
    })
  }

  // Literal messages passed to t(...) / jsonError(c, ...) plus notice messages.
  const pattern = /(?:\btr?\(\s*(?:[a-zA-Z.()']+,\s*)?|jsonError\(c,\s*|message:\s*|label:\s*)'((?:[^'\\]|\\.)+)'/g
  // UI sentences in message maps (e.g. `reverted: 'The transaction was…'`): capitalised, with spaces.
  const mapPattern = /^\s+[a-z_]+:\s*'([A-Z](?:[^'\\]|\\.)* (?:[^'\\]|\\.)*)'/gm
  const sources = new Set<string>()
  for (const file of files('src')) {
    const text = readFileSync(file, 'utf8')
    for (const match of [...text.matchAll(pattern), ...text.matchAll(mapPattern)]) {
      sources.add((match[1] as string).replace(/\\'/g, "'"))
    }
  }

  it('finds the messages', () => expect(sources.size).toBeGreaterThan(30))
  it.each([...sources])('has an Italian translation for "%s"', (source) => {
    expect(Object.hasOwn(italian, source)).toBe(true)
  })
})
