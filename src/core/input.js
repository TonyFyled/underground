// Keyboard, mouse, gamepad and touch merged into one driving input.
import { clamp, damp } from './math.js';

export class Input {
  constructor(el) {
    this.keys = new Set(); this.el = el; this.on = {}; this.mouse = { x: 0, y: 0, b: 0, drag: null }; this.touch = { steer: 0, gas: 0, brake: 0, hand: 0, nos: 0, active: false }; this.mouseSteer = false; this.enabled = true; this.inMenu = false; this.state = { steer: 0, throttle: 0, brake: 0, handbrake: 0, nitro: false, back: false };
    const down = (e) => {
      const tg = e.target, typing = tg && (/TEXTAREA/.test(tg.tagName) || (tg.tagName === 'INPUT' && !['range', 'button', 'checkbox', 'radio'].includes(tg.type)));
      if (typing) { if (e.code === 'Escape') tg.blur(); return; } // text fields keep their keys
      if (tg && tg.tagName === 'SELECT' && e.code !== 'Escape' && e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
      const k = e.code; if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(k) && this.enabled && (!this.inMenu || (k !== 'Space' && k !== 'Tab' && !(tg?.type === 'range' && (k === 'ArrowLeft' || k === 'ArrowRight'))))) e.preventDefault();
      if (!this.keys.has(k)) this.on.key?.(k, e); this.keys.add(k); this.touch.active = false;
    };
    addEventListener('keydown', down); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.mouse.b = 0; this.mouse.drag = null; const T = this.touch; T.steer = T.gas = T.brake = T.hand = T.nos = 0; });
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; this.mouse.b |= 1 << e.button; this.mouse.drag = [e.clientX, e.clientY]; });
    addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') return; this.mouse.b &= ~(1 << e.button); this.mouse.drag = null; });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; this.mouse.x = (e.clientX / innerWidth) * 2 - 1; this.mouse.y = (e.clientY / innerHeight) * 2 - 1; if (this.mouse.drag && !this.mouseSteer) { this.on.drag?.(e.clientX - this.mouse.drag[0], e.clientY - this.mouse.drag[1]); this.mouse.drag = [e.clientX, e.clientY]; } });
    el.addEventListener('contextmenu', (e) => e.preventDefault()); el.addEventListener('wheel', (e) => this.on.wheel?.(e.deltaY), { passive: true });
  }
  has(...k) { for (const q of k) if (this.keys.has(q)) return 1; return 0; }
  read() {
    const s = this.state, T = this.touch; let steer = this.has('KeyD', 'ArrowRight') - this.has('KeyA', 'ArrowLeft'), th = this.has('KeyW', 'ArrowUp'), br = this.has('KeyS', 'ArrowDown'), hb = this.has('Space'), nos = this.has('ShiftLeft', 'ShiftRight', 'KeyN'), back = this.has('KeyB');
    if (this.mouseSteer) { const x = this.mouse.x, d = 0.04; if (Math.abs(x) > d && !steer) steer = clamp((Math.abs(x) - d) * 1.9, 0, 1) * Math.sign(x); if (this.mouse.b & 1) th = 1; if (this.mouse.b & 4) br = 1; }
    let pad = null; if (!this.noPad) try { pad = navigator.getGamepads?.()[0]; } catch { this.noPad = true; /* embedded pages may not be allowed to read gamepads */ }
    if (pad && pad.connected) {
      const a = pad.axes[0] || 0, b = (i) => pad.buttons[i]?.value || 0; if (Math.abs(a) > 0.12) steer = Math.sign(a) * Math.pow((Math.abs(a) - 0.12) / 0.88, 1.35); th = Math.max(th, b(7)); br = Math.max(br, b(6)); hb = Math.max(hb, b(0)); nos = nos || b(2) > 0.5 || b(5) > 0.5; back = back || b(1) > 0.5;
      for (const [i, k] of [[3, 'KeyC'], [9, 'Escape'], [1, 'Escape'], [8, 'KeyR'], [12, 'ArrowUp'], [13, 'ArrowDown'], [14, 'ArrowLeft'], [15, 'ArrowRight'], [0, 'Enter']]) { const p = b(i) > 0.5; this.pp ||= {}; if (p && !this.pp[i]) this.on.pad?.(k, true); this.pp[i] = p; }
    }
    if (T.active) { steer = T.steer || steer; th = Math.max(th, T.gas); br = Math.max(br, T.brake); hb = Math.max(hb, T.hand); nos = nos || T.nos; }
    s.steer = steer; s.throttle = th; s.brake = br; s.handbrake = hb; s.nitro = !!nos; s.back = !!back; return s;
  }
}
