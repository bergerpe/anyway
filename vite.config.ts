import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig, type Plugin } from 'vite'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// version.json for the update check (src/lib/update.svelte.ts): file name of the entry script, which carries a
// content hash – it changes with the code, not with the daily data run.
const versionFile = (): Plugin => ({
  name: 'anyway-version-file',
  apply: 'build',
  generateBundle(_, bundle) {
    const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry)
    if (!entry) this.error('no entry chunk')
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({
      version, entry: entry.fileName.split('/').pop(),
      // all hashed files of this release, for the offline cache (public/sw.js)
      assets: Object.keys(bundle).filter((f) => f.startsWith('assets/')),
    }) })
  },
})

export default defineConfig({
  // relative paths, so that the app also runs at https://<user>.github.io/anyway/
  base: './',
  plugins: [svelte(), versionFile()],
  define: { __APP_VERSION__: JSON.stringify(version) },
})
