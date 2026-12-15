// cli.js: the protophor command's subcommands (protophor-plugin.md, "The
// protophor command"), for both of its entries: protophor.js, from source,
// and sea/main.js, the executable sea/build.js builds. Each runs a tool with
// the arguments it takes on its own:
//
//   protophor build [--requests <id,…|all>] [<cli.js option>...] [<book>...]
//       the book build (src/bookbuild/cli.js) of the books, the working
//       tree as the version its branch is
//   protophor site [--customer] [<cli.js option>...] [<book>...]
//       the book build of the team site, or the customer site, to publish
//   protophor request check|apply|remove|overlay ...
//       the request commands (src/bookbuild/requests/cli.js)
//   protophor board serve|new|open|tidy ...
//       the spec board (src/specboard/bin/cli.js)
//   protophor --version
//       the plugin's version, the spec board's, unified's and mermaid-cli's
//
// Every subcommand runs in the repository at --root, else the git
// repository of the current directory, else the current directory.
//
// build and site fill in what cli.js needs and isn't given: --out, under
// the repository's .protophor/; the books, every folder under
// metafore/books/ that holds a book.yml, in what it builds; and the
// versions. build builds the working tree as the version its branch is
// (main Next, release Released, another branch its own name). site
// builds the branches protophor.yml names, release as Released and main as
// Next, and, when main has requests, main with all of them applied as
// Goal, as cove's `just manual-site` does; the customer site is release as
// Released. A --tree or --branch replaces them. cli.js and
// requests/cli.js run as a child, as `node <file>` would (sea/main.js runs
// a .js file so).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const BOOKS = 'metafore/books'
const REQUESTS = 'metafore/requests'
// Where build and site write when not given --out, in the repository.
const OUT = '.protophor'

function fail (message) {
  console.error(`protophor: ${message}`)
  process.exit(2)
}

const git = (root, ...args) => {
  try {
    return execFileSync('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim()
  } catch {
    return null
  }
}

// rootOf is the repository a subcommand runs in.
const rootOf = (root) => resolve(root ?? git(process.cwd(), 'rev-parse', '--show-toplevel') ?? process.cwd())

// booksIn is the books in the working tree at root, by their paths in it.
function booksIn (root) {
  const dir = join(root, BOOKS)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'book.yml'))).map((e) => `${BOOKS}/${e.name}`)
}

// booksAt is the books on ref.
const booksAt = (root, ref) => (git(root, 'ls-tree', '--name-only', `${ref}:${BOOKS}`) ?? '').split('\n').filter(Boolean)
  .filter((name) => git(root, 'cat-file', '-e', `${ref}:${BOOKS}/${name}/book.yml`) !== null).map((name) => `${BOOKS}/${name}`)

// booksBuilt is the books in what cli.js builds with values, as it picks
// them: the working tree at --root for --tree, and for each --branch, the
// working tree when it is the branch checked out and there is no --tree,
// else the branch's commit; and missing, each --branch name that names no
// commit, which cli.js only warns of. It fails on a --branch cli.js fails on.
function booksBuilt (values) {
  const root = values.root
  const current = git(root, 'branch', '--show-current')
  const books = values.tree ? booksIn(root) : []
  const missing = []
  for (const b of values.branch ?? []) {
    const [name, version] = b.split('=')
    if (!name || !version) fail(`--branch ${b}: not <branch>=<version>`)
    if (name === current && !values.tree) books.push(...booksIn(root))
    else {
      const ref = refOf(root, name) ?? (git(root, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`) !== null ? name : undefined)
      if (ref) books.push(...booksAt(root, ref))
      else missing.push(name)
    }
  }
  return { books: [...new Set(books)].sort(), missing }
}

// refOf is the commit branch name is: the local branch, else origin's.
const refOf = (root, name) => [`refs/heads/${name}`, `refs/remotes/origin/${name}`].find((r) => git(root, 'rev-parse', '--verify', '--quiet', `${r}^{commit}`) !== null)

// versionOf is the version the working tree builds as, from its branch.
function versionOf (branch, cfg) {
  if (!branch || branch === cfg.main) return 'next'
  if (branch === cfg.release) return 'released'
  return branch.replaceAll('/', '-')
}

// node runs file as `node <file> <args>` would, and exits as it does.
function node (file, args, { cleanup = () => {} } = {}) {
  // The child gets a signal sent to the terminal's process group too: wait
  // for it, then clean up.
  const ignore = () => {}
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, ignore)
  const r = spawnSync(process.execPath, [file, ...args], { stdio: 'inherit' })
  cleanup()
  if (r.error) fail(`${file}: ${r.error.message}`)
  process.exit(r.status ?? 128 + constants.signals[r.signal])
}

// toArgs is cli.js's command line for parseArgs' values and positionals.
function toArgs (values, positionals) {
  const args = []
  for (const [k, v] of Object.entries(values)) {
    for (const one of [v].flat()) {
      if (one === true) args.push(`--${k}`)
      else if (typeof one === 'string') args.push(`--${k}`, one)
    }
  }
  return [...args, '--', ...positionals]
}

// run runs the command in argv. bookbuild is the book build's folder;
// books the folder whose node_modules holds its packages; version the
// plugin's; board the spec board's {home, version, app}, its run()'s
// options (bin/cli.js).
export async function run (argv, { name = 'protophor', bookbuild, books, version, board }) {
  const usage = `usage: ${name} build [--requests <id,…|all>] [<option>...] [<book>...]
       ${name} site [--customer] [<option>...] [<book>...]
       ${name} request check|apply|remove|overlay ...
       ${name} board serve|new|open|tidy ...
       ${name} --version
The options of build and site are the book build's: ${(await import(pathToFileURL(join(bookbuild, 'options.js')).href)).USAGE}`
  const [cmd, ...args] = argv
  switch (cmd) {
    case 'build':
    case 'site':
      return bookBuild(cmd, args, { usage, bookbuild })
    case 'request': {
      // Only before a --: after it, --root is an argument.
      const dashes = args.indexOf('--')
      const rooted = args.slice(0, dashes < 0 ? args.length : dashes).some((a) => a === '--root' || a.startsWith('--root='))
      // In front, so an argument after a -- is still one.
      return node(join(bookbuild, 'requests', 'cli.js'), rooted ? args : ['--root', rootOf(), ...args])
    }
    case 'board': {
      let specboard
      try {
        specboard = await import('../specboard/bin/cli.js')
      } catch (err) {
        fail(`the spec board doesn't load: ${err.message}\nRun npm ci in src/specboard/.`)
      }
      return specboard.run(args, { name: `${name} board`, root: rootOf(), home: board.home, books, bookbuild, version: board.version, app: board.app })
    }
    case '--version': {
      if (args.length) fail(usage)
      if (!existsSync(join(books, 'node_modules'))) fail(`no ${join(books, 'node_modules')}: the book build's packages are not installed`)
      // mermaid-cli exports only its main module: its package.json is read by path.
      const pkg = (p) => JSON.parse(readFileSync(join(books, 'node_modules', p, 'package.json'), 'utf8')).version
      console.log(`protophor ${version}\nspecboard ${board.version}\nunified ${pkg('unified')}\n@mermaid-js/mermaid-cli ${pkg('@mermaid-js/mermaid-cli')}\nnode ${process.versions.node}`)
      return
    }
    default:
      fail(usage)
  }
}

// bookBuild is build and site: cli.js on the repository's books.
async function bookBuild (cmd, argv, { usage, bookbuild }) {
  const { OPTIONS } = await import(pathToFileURL(join(bookbuild, 'options.js')).href)
  const { load } = await import(pathToFileURL(join(bookbuild, 'config.js')).href)
  let values, positionals
  try {
    ({ values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS }))
  } catch (err) {
    fail(`${err.message}\n${usage}`)
  }
  const root = rootOf(values.root)
  let cfg
  try {
    cfg = load(root)
  } catch (err) {
    fail(err.message)
  }
  values.root = root
  if (!values.out) {
    values.out = join(root, OUT, cmd === 'build' ? 'build' : values.customer ? 'customer' : 'site')
    rmSync(values.out, { recursive: true, force: true })
  } else {
    values.out = resolve(values.out)
  }
  const given = values.tree || values.branch
  let cleanup
  let missing = []
  if (cmd === 'build') {
    if (!given) values.tree = versionOf(git(root, 'branch', '--show-current'), cfg)
    if (!positionals.length && !values.customer) positionals.push(...booksIn(root).sort())
  } else {
    if (!given) {
      values.branch = [`${cfg.release}=released`, ...(values.customer ? [] : [`${cfg.main}=next`])]
      // Goal: main's committed books, checked out in a temporary worktree,
      // with its requests applied. The worktree's detached HEAD makes
      // release and main build from their branches.
      const main = refOf(root, cfg.main)
      if (!values.customer && main && git(root, 'ls-tree', '--name-only', `${main}:${REQUESTS}`)) {
        const worktree = mkdtempSync(join(tmpdir(), 'protophor-goal-'))
        if (git(root, 'worktree', 'add', '--quiet', '--detach', worktree, main) === null) {
          rmSync(worktree, { recursive: true, force: true })
          fail(`can't check out ${cfg.main} for Goal`)
        }
        cleanup = () => { if (git(root, 'worktree', 'remove', '--force', worktree) === null) rmSync(worktree, { recursive: true, force: true }) }
        values.root = worktree
        values.tree = 'goal'
        values.requests ??= 'all'
      }
    }
    if (!positionals.length && !values.customer) {
      let books
      ({ books, missing } = booksBuilt(values))
      positionals.push(...books)
    }
  }
  if (!positionals.length && !values.customer) {
    cleanup?.()
    if (missing.length) fail(`${missing.map((name) => `no branch ${name}, nor origin/${name}`).join('; ')}: no book to build`)
    fail(`no book in ${root}: a folder under ${BOOKS}/ that holds a book.yml`)
  }
  return node(join(bookbuild, 'cli.js'), toArgs(values, positionals), { cleanup })
}
