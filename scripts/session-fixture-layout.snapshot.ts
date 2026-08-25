/** Repository-wide canonical-layout check for committed session snapshots. */

import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { inspectSessionFixtureLayouts } from './session-fixture-layout.ts'

const root = resolve(import.meta.dirname, '..')

it('keeps every session-format JSONL fixture projected into canonical packed layout', () => {
  const nonCanonical = inspectSessionFixtureLayouts(root)
    .filter(fixture => fixture.source !== fixture.canonical)
    .map(fixture => fixture.path)
  expect(
    nonCanonical,
    'Project session fixtures into canonical packed layout before committing them.',
  ).toEqual([])
})
