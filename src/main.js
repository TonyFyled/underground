import { Game } from './game/game.js';

const ui = document.getElementById('ui'), boot = ui.querySelector('.boot'), text = boot.querySelector('p'), bar = boot.querySelector('u');
const say = (s, k) => { text.textContent = s; bar.style.transform = `scaleX(${k})`; };
const fail = (m) => { text.textContent = m; bar.style.background = 'var(--brake)'; };

async function start() {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return fail('This game needs WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.');
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  try { await document.fonts?.ready; } catch { /* fallback fonts are fine */ }
  const game = new Game(document.getElementById('game'), ui);
  globalThis.underground = game; // handy in the console
  try { await game.boot(say); boot.classList.add('done'); setTimeout(() => boot.remove(), 900); } catch (e) { console.error(e); fail('Something went wrong while building the city. Reload the page to try again.'); }
}
start();
