// Copies browser libraries from node_modules to public/vendor (served locally: CSP allows only 'self').
// Run after upgrading @tabler/*, pdf-lib or uqr: npm run vendor:sync
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const out = 'public/vendor'
rmSync(out, { recursive: true, force: true })

function copy(src, dest) {
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(src, dest)
}

// Tabler core: drop sourceMappingURL (maps are not shipped).
for (const [src, dest] of [
  ['node_modules/@tabler/core/dist/css/tabler.min.css', `${out}/tabler/tabler.min.css`],
  ['node_modules/@tabler/core/dist/js/tabler.min.js', `${out}/tabler/tabler.min.js`],
]) {
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, readFileSync(src, 'utf8').replace(/\n?\/[*/]# sourceMappingURL=.*$/m, ''))
}

// Icons webfont: only the files referenced by the CSS.
const iconsDir = 'node_modules/@tabler/icons-webfont/dist'
const css = readFileSync(join(iconsDir, 'tabler-icons.min.css'), 'utf8')
copy(join(iconsDir, 'tabler-icons.min.css'), `${out}/tabler-icons/tabler-icons.min.css`)
const fonts = new Set([...css.matchAll(/url\("?\.\/(fonts\/[^"?)]+)/g)].map((m) => m[1]))
for (const font of fonts) {
  copy(join(iconsDir, font), `${out}/tabler-icons/${font}`)
}
// PDF attestation (SIP-013), generated in the browser and loaded only on demand.
for (const [src, dest] of [
  ['node_modules/pdf-lib/dist/pdf-lib.esm.min.js', `${out}/pdf-lib/pdf-lib.esm.min.js`],
  ['node_modules/uqr/dist/index.mjs', `${out}/uqr/uqr.mjs`],
]) {
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, readFileSync(src, 'utf8').replace(/\n?\/[*/]# sourceMappingURL=.*$/m, ''))
}

console.log(`vendor: tabler core + ${fonts.size} icon font files + pdf-lib + uqr`)
