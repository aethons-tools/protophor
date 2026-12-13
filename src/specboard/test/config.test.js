import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { auditArgs, command } from '../src/check.js'
import { DEFAULTS, atMain, branchOf, load, parseConfig } from '../src/config.js'
import * as requests from '../src/requests.js'
import { FILES, fixture, git } from './fixture.js'

test('the spec board reads protophor.yml as the book build does: the defaults without one', async (t) => {
  const { root } = fixture(t)
  assert.deepEqual(await load(root), { ...DEFAULTS, site: { title: 'cove', customer: null } })
  assert.deepEqual(parseConfig('main: trunk\n'), { ...structuredClone(DEFAULTS), main: 'trunk' })
  assert.equal(branchOf(DEFAULTS, 'COV-700'), 'manual/request-COV-700')
  assert.deepEqual(auditArgs({ path: 'metafore/books/architecture', exclude: ['nav.md'], repo_url: 'https://x.test/blob/main' }), ['metafore/books/architecture', '--exclude', 'nav.md', '--repo-url', 'https://x.test/blob/main'])
})

test('command runs a checks.vale named by a relative path from the worktree', () => {
  assert.deepEqual(command('/wt', 'scripts/vale.sh --x'), ['/wt/scripts/vale.sh', ['--x']])
  assert.deepEqual(command('/wt', 'vale'), ['vale', []])
  assert.deepEqual(command('/wt', '/opt/vale'), ['/opt/vale', []])
})

test('a request reads protophor.yml from main when it opens: its own change applies to later requests', async (t) => {
  const { root } = fixture(t, { yml: 'request_branch: spec/{id}\n' })
  git(root, 'fetch', '--quiet', 'origin')
  assert.equal((await atMain(root, 'main')).request_branch, 'spec/{id}')
  const out = await requests.create(root, { id: 'COV-10', title: 'x', changelog: 'y' })
  assert.equal(out.branch, 'spec/COV-10')
  assert.equal((await requests.configOf(root, 'COV-10')).request_branch, 'spec/{id}')
  // The request changes protophor.yml: the request keeps the config it opened with.
  const wt = requests.worktree(root, 'COV-10')
  writeFileSync(join(wt, 'protophor.yml'), 'request_branch: other/{id}\n')
  assert.equal((await requests.configOf(root, 'COV-10')).request_branch, 'spec/{id}')
  // A protophor.yml with a key it no longer reads stops the request.
  const { root: old } = fixture(t, { yml: 'goal: goal\n' })
  await assert.rejects(requests.create(old, { id: 'COV-11', title: 'x', changelog: 'y' }), /protophor\.yml: goal: the spec board no longer reads it/)
})

test('a request on a main with a specboard.yml and no protophor.yml stops, so its settings aren\'t lost', async (t) => {
  const { root } = fixture(t, { files: { ...FILES, 'specboard.yml': 'request_branch: spec/{id}\n' } })
  git(root, 'fetch', '--quiet', 'origin')
  await assert.rejects(atMain(root, 'main'), /specboard\.yml on main: protophor\.yml replaces it: rename it protophor\.yml/)
  // Main's file counts, not the checkout's.
  rmSync(join(root, 'specboard.yml'))
  await assert.rejects(requests.create(root, { id: 'COV-12', title: 'x', changelog: 'y' }), /specboard\.yml on main: protophor\.yml replaces it/)
  // Beside a protophor.yml, specboard.yml is ignored.
  const { root: both } = fixture(t, { files: { ...FILES, 'specboard.yml': 'main: trunk\n' }, yml: 'request_branch: spec/{id}\n' })
  git(both, 'fetch', '--quiet', 'origin')
  assert.equal((await atMain(both, 'main')).request_branch, 'spec/{id}')
})

test('the team site\'s title is the repository\'s name, from origin\'s URL, not the checkout\'s folder', async (t) => {
  const { tmp, origin } = fixture(t)
  const elsewhere = join(tmp, 'workspace')
  git(tmp, 'clone', '--quiet', origin, elsewhere)
  assert.equal((await load(elsewhere)).site.title, 'cove')
  git(elsewhere, 'fetch', '--quiet', 'origin')
  assert.equal((await atMain(elsewhere, 'main')).site.title, 'cove')
})
