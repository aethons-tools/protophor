// Config: protophor.yml at the root of the repository the whiteboard runs
// in, as the book build reads it (../../bookbuild/config.js): its branches,
// its site, and Check's checks.
//
// A request takes its config from main when it opens (requests.js keeps it
// in the request's record), so a request that changes protophor.yml changes
// it for later requests only. The branch that is main comes from the file in
// the root's own checkout.
import { DEFAULTS, FILE, RETIRED_FILE, load as loadSync, named, parseConfig, retired } from '../../bookbuild/config.js'
import { git } from './git.js'

export { DEFAULTS, FILE, parseConfig }
// Where the books and the requests are, as the request tooling has them
// (manual/bookbuild/requests/model.js).
export const BOOKS = 'metafore/books'
export const REQUESTS = 'metafore/requests'
// CHECK_DIR starts the name of the folder Check writes a request's pages
// to, in their book, for Vale (check.js); UNCHECKED is a pathspec for git
// that leaves those folders out, so a checkpoint never commits one.
export const CHECK_DIR = '.specboard-check-'
export const UNCHECKED = `:(exclude,glob)**/${CHECK_DIR}*/**`

// load is the config in the root's checkout, or the defaults without one.
export async function load (root) {
  return loadSync(root)
}

// atMain is the config on origin's main branch (fetched), or the defaults
// when main has no protophor.yml; a specboard.yml without one is an error,
// as load's is.
export async function atMain (root, main) {
  const ref = `refs/remotes/origin/${main}`
  let text = null
  let files
  try {
    files = (await git(root, 'ls-tree', '--name-only', ref, '--', FILE, RETIRED_FILE)).split('\n')
    if (files.includes(FILE)) text = await git(root, 'show', `${ref}:${FILE}`)
  } catch (err) {
    throw new Error(`reading ${FILE} from origin/${main}: ${err.message}`)
  }
  if (text == null && files.includes(RETIRED_FILE)) throw retired(` on ${main}`)
  return named(parseConfig(text, `${FILE} on ${main}`), root)
}

// branchOf is a request's branch: request_branch with its id.
export const branchOf = (cfg, id) => cfg.request_branch.replaceAll('{id}', id)
