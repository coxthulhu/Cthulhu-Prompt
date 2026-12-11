import { createPlaywrightTestSuite } from '../helpers/PlaywrightTestFramework'
import { readLibraryState, runSqlQuery, seedLibraryState, toSqlText } from '../helpers/UserPersistenceHelpers'

/** Real Electron SQLite verifies the unified state table's storage constraints. */
const { test, describe, expect } = createPlaywrightTestSuite()

describe('Unified library state', () => {
  test('enforces nullable identities and distinguishes null from empty IDs', async ({ electronApp }) => {
    for (const libraryId of [null, '', 'library']) {
      for (const entityId of [null, '', 'entity']) {
        await seedLibraryState(electronApp, libraryId, 'identity-test', entityId, { value: 1 })
        await seedLibraryState(electronApp, libraryId, 'identity-test', entityId, { value: 2 })
        expect(await readLibraryState(electronApp, libraryId, 'identity-test', entityId)).toEqual({ value: 2 })
      }
    }
    expect((await runSqlQuery(electronApp, "SELECT COUNT(*) AS count FROM library_state WHERE state_type = 'identity-test'")).rows).toEqual([{ count: 9 }])
    /** Raw duplicate inserts must fail even when both key components are null. */
    const duplicate = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'identity-test', NULL, 'user-specific', '{}')`)
    expect(duplicate.success).toBe(false)
    expect(duplicate.error).toContain('UNIQUE constraint failed')
  })

  test('rejects non-object payloads and unknown storage scopes', async ({ electronApp }) => {
    for (const payload of ['[]', '1', 'null', '{broken']) {
      /** Invalid payloads must never enter the unified JSON object storage. */
      const result = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'constraint-test', NULL, 'user-specific', ${toSqlText(payload)})`)
      expect(result.success).toBe(false)
    }
    /** Classification is restricted to the two supported storage scopes. */
    const scopeResult = await runSqlQuery(electronApp, `INSERT INTO library_state VALUES (NULL, 'constraint-test', NULL, 'unknown', '{}')`)
    expect(scopeResult.success).toBe(false)
    expect((await runSqlQuery(electronApp, "SELECT * FROM library_state WHERE state_type = 'constraint-test'")).rows).toEqual([])
  })
})
