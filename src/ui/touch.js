// On-screen controls for phones and tablets; only appear on touch devices while driving.
export class Touch {
  constructor(root, game) {
    this.g = game; this.has = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window; const T = (this.t = game.input.touch), el = (this.el = document.createElement('div')); el.className = 'touch'; el.hidden = true;
    el.innerHTML = `<div class="t-steer" data-z="steer"><i></i></div><button class="t-b gas" data-b="gas">Gas</button><button class="t-b brk" data-b="brake">Brake</button><button class="t-b hnd" data-b="hand">Drift</button><button class="t-b nos" data-b="nos">N₂O</button><button class="t-s a" data-k="KeyC">Camera</button><button class="t-s b" data-k="KeyR">Reset</button><button class="t-s c" data-k="Escape">Pause</button>`; root.appendChild(el);
    const pad = el.querySelector('.t-steer'), knob = pad.firstChild; let id = null, x0 = 0; const move = (e) => { const r = pad.clientWidth * 0.42, d = Math.max(-1, Math.min(1, (e.clientX - x0) / r)); T.steer = Math.sign(d) * Math.pow(Math.abs(d), 1.25); knob.style.transform = `translate(calc(-50% + ${d * r}px), -50%)`; };
    pad.addEventListener('pointerdown', (e) => { id = e.pointerId; const b = pad.getBoundingClientRect(); x0 = b.left + b.width / 2; T.active = true; pad.setPointerCapture(id); move(e); }); pad.addEventListener('pointermove', (e) => e.pointerId === id && move(e)); const up = () => { id = null; T.steer = 0; knob.style.transform = 'translate(-50%,-50%)'; }; pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
    el.querySelectorAll('[data-b]').forEach((b) => { const k = b.dataset.b, on = (v) => (e) => { e.preventDefault(); T[k] = v; T.active = true; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', on(1)); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, on(0)); });
    el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => game.key(b.dataset.k)));
  }
  show(v) { this.el.hidden = !(v && this.has); }
  update() {}
}
