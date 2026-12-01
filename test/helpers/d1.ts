import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/**
 * Minimal in-memory D1 for unit tests: node:sqlite with all migrations applied and
 * foreign keys enforced (as in D1). Covers prepare/bind/first/all/run/batch only.
 */
export function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  const dir = join(import.meta.dirname, '../../migrations')
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(join(dir, file), 'utf8'))
  }

  const statement = (sql: string, params: SQLInputValue[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...params) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...params) as T[], success: true, meta: {} }),
    run: async () => {
      const info = sqlite.prepare(sql).run(...params)
      return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } }
    },
  })

  return {
    prepare: (sql: string) => statement(sql),
    // Like D1: one transaction, and each result carries its rows (e.g. RETURNING).
    batch: async (statements: { all: () => Promise<unknown> }[]) => {
      sqlite.exec('BEGIN')
      try {
        const results = []
        for (const stmt of statements) results.push(await stmt.all())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  } as unknown as D1Database
}
