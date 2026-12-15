// The tests' helpers: a fixture's files, and running the command.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FILES } from '../../specboard/test/fixture.js'

const BIN = fileURLToPath(new URL('../protophor.js', import.meta.url))

// The help book alone, which builds with no error, and COV-1, which changes
// a page of the architecture book: left out of what it is applied to.
export const HELP = Object.fromEntries(Object.entries(FILES).filter(([f]) => !f.startsWith('metafore/books/architecture/')))

// protophor runs the command with args in cwd, with more in its
// environment and no headless Chrome, so a diagram is a note.
export function protophor (args, { bin = [process.execPath, BIN], cwd, env: more } = {}) {
  const env = { ...process.env, ...more }
  delete env.JAM_BROWSER
  const r = spawnSync(bin[0], [...bin.slice(1), ...args], { cwd, env, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
