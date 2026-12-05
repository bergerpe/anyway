import { mount } from 'svelte'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './app.css'
import App from './App.svelte'
import { startUpdateCheck } from './lib/update.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

startUpdateCheck()

export default app

// Offline-Betrieb (nur im fertigen Build; im Entwicklungsserver würde er alte Stände festhalten)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker nicht registriert:', e));
  });
}
