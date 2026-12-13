// build.js builds the protophor executable and what it loads into dist/,
// shaped as the plugin's bin/ and lib/ (protophor-plugin.md, "The
// repository"):
//
//   bin/protophor                     runs the executable in lib/ for the machine
//   lib/protophor-<os>-<arch>         main.js, the spec board's client and its
//                                     workers, as a Node single executable application
//   lib/specboard/node_modules/       the spec board's packages (src/specboard/package-lock.json)
//   lib/books/node_modules/           the book build's packages: unified and the rest,
//                                     and mermaid-cli (src/package-lock.json)
//   lib/bookbuild/                    a copy of src/bookbuild/ (not its tests), with
//                                     node_modules linking to ../books/node_modules
//
// It runs in src/cli/ after `npm ci` (esbuild and postject), and ends by
// running `bin/protophor --version`. It builds the executable for the
// machine it runs on.
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { inject } from 'postject'

// The Node the executable is built with, and so runs on. On Node 22 the
// executable's main can import() a file on disk (main.js's .js dispatch,
// which mmdc and the book build need); later Nodes' docs say it throws. A
// new major needs that, and test/dist.test.js, checked again.
const NODE_MAJOR = 22

const here = resolve(fileURLToPath(import.meta.url), '..', '..')
const src = resolve(here, '..')
const specboard = join(src, 'specboard')
const dist = join(here, 'dist')
const lib = join(dist, 'lib')

if (Number(process.versions.node.split('.')[0]) !== NODE_MAJOR) {
  console.error(`protophor: the executable is built with Node ${NODE_MAJOR}, not ${process.version}`)
  process.exit(1)
}

rmSync(dist, { recursive: true, force: true })
mkdirSync(join(dist, 'bin'), { recursive: true })
mkdirSync(lib)

// The two package trees, each `npm ci` from its own lockfile, because the
// two pin different versions of some packages. The spec board needs only
// its dependencies; the books' packages are all devDependencies.
const install = (from, to, args, env = {}) => {
  mkdirSync(to, { recursive: true })
  for (const f of ['package.json', 'package-lock.json']) copyFileSync(join(from, f), join(to, f))
  execFileSync('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error', ...args], { cwd: to, stdio: 'inherit', env: { ...process.env, ...env } })
}
install(specboard, join(lib, 'specboard'), ['--omit=dev'])
// mmdc runs the studio's headless Chrome: puppeteer downloads none
// (src/.puppeteerrc.cjs, which is not in lib/books/).
install(src, join(lib, 'books'), [], { PUPPETEER_SKIP_DOWNLOAD: 'true' })
// The book build finds its packages, and mmdc, in the books' tree: a link,
// relative, so it holds wherever dist/ is copied to.
const bookbuild = join(src, 'bookbuild')
cpSync(bookbuild, join(lib, 'bookbuild'), { recursive: true, filter: (f) => !['test', 'node_modules'].includes(relative(bookbuild, f).split(sep)[0]) })
symlinkSync(join('..', 'books', 'node_modules'), join(lib, 'bookbuild', 'node_modules'))

// The bundles. Packages stay out: the executable's require is one from
// lib/specboard/app/src/, which finds them in lib/specboard/node_modules/.
// Each module's import.meta.url is a file there too, so the paths the spec
// board's src/ takes from it land where they do in the repository (render.js
// finds lib/bookbuild/), and createRequire(import.meta.url) finds its
// packages.
const banner = `const __protophorFile = require('node:path').join(require('node:path').dirname(process.execPath), 'specboard', 'app', 'src', 'protophor.js')
require = require('node:module').createRequire(__protophorFile)
const __protophorURL = require('node:url').pathToFileURL(__protophorFile).href`
const server = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', packages: 'external', write: false, logLevel: 'error', banner: { js: banner }, define: { 'import.meta.url': '__protophorURL' } }
const text = async (opts) => (await build(opts)).outputFiles[0].text
const tmp = join(dist, 'sea')
mkdirSync(tmp)
const assets = {
  // As the spec board's server.js bundleClient bundles it from source.
  'app.js': await text({ entryPoints: [join(specboard, 'client', 'app.js')], bundle: true, format: 'esm', minify: true, write: false, logLevel: 'error' }),
  'diagram-worker.js': await text({ ...server, entryPoints: [join(specboard, 'src', 'diagram-worker.js')] }),
  'check-worker.js': await text({ ...server, entryPoints: [join(specboard, 'src', 'check-worker.js')] }),
}
for (const [name, data] of Object.entries(assets)) writeFileSync(join(tmp, name), data)
writeFileSync(join(tmp, 'main.js'), await text({ ...server, entryPoints: [join(here, 'sea', 'main.js')] }))
writeFileSync(join(tmp, 'sea-config.json'), JSON.stringify({
  main: join(tmp, 'main.js'),
  output: join(tmp, 'sea.blob'),
  disableExperimentalSEAWarning: true,
  assets: {
    ...Object.fromEntries(Object.keys(assets).map((name) => [name, join(tmp, name)])),
    ...Object.fromEntries(['index.html', 'style.css', 'preview.html'].map((name) => [name, join(specboard, 'client', name)])),
  },
}))
execFileSync(process.execPath, ['--experimental-sea-config', join(tmp, 'sea-config.json')], { stdio: 'inherit' })

const exe = join(lib, `protophor-${process.platform}-${process.arch}`)
copyFileSync(process.execPath, exe)
chmodSync(exe, 0o755)
await inject(exe, 'NODE_SEA_BLOB', readFileSync(join(tmp, 'sea.blob')), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' })
rmSync(tmp, { recursive: true })

const bin = join(dist, 'bin', 'protophor')
copyFileSync(join(here, 'bin', 'protophor'), bin)
chmodSync(bin, 0o755)
execFileSync(bin, ['--version'], { stdio: 'inherit' })
