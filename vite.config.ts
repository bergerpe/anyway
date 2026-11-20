import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

export default defineConfig({
  // relative Pfade, damit die App auch unter https://<user>.github.io/anyway/ läuft
  base: './',
  plugins: [svelte()],
})
