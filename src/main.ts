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

// Offline use (only in the finished build; in the dev server it would hold on to old states)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker not registered:', e));
  });
}
