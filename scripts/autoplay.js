// Recording mode: fixed 16:9 frame; press Enter and the game plays itself from the main menu.
(() => {
  const css = document.createElement('style');
  css.textContent = `html{background:#000!important}body{position:fixed!important;inset:0;margin:auto!important;width:min(100vw,177.778vh)!important;height:min(100vh,56.25vw)!important;transform:translateZ(0)}
  #cur{position:fixed;left:0;top:0;width:26px;height:26px;z-index:99;pointer-events:none;opacity:0;transition:transform .85s cubic-bezier(.45,.05,.2,1),opacity .4s;filter:drop-shadow(0 2px 3px #000a)}
  #cue{position:fixed;left:50%;bottom:7%;transform:translateX(-50%);z-index:98;padding:14px 24px;border-radius:10px;background:#0b5644;color:#f6f2e6;font:600 20px/1.2 Overpass,sans-serif;text-align:center}`;
  document.head.appendChild(css);
  const add = (id, html) => { const e = document.createElement('div'); e.id = id; e.innerHTML = html; document.body.appendChild(e); return e; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const cur = add('cur', '<svg viewBox="0 0 24 24"><path d="M4 2l16 11-7 1.4L9 21z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>');
  const game = () => window.underground, stir = () => dispatchEvent(new Event('resize'));
  async function click(act, pause = 900) {
    const b = document.querySelector(`.menu [data-act="${act}"]`); if (!b) return; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), o = document.body.getBoundingClientRect();
    cur.style.transform = `translate(${r.left - o.left + Math.min(r.width * 0.55, 150)}px, ${r.top - o.top + r.height * 0.5}px)`; await wait(1050); b.click(); await wait(pause);
  }
  async function play() {
    const g = game(); g.audio.wake(); cur.style.transform = `translate(${document.body.clientWidth * 0.6}px, ${document.body.clientHeight * 0.75}px)`; await wait(3000); cur.style.opacity = 1; const keep = setInterval(() => { g.touched = performance.now(); }, 2000); await wait(600);
    await click('go:garage', 1600); await click('car:hayate', 1900); await click('car:fulmine', 2000); await click('car:kitsune', 2400); await click('back', 1000);
    await click('go:events', 1200); await click('opt:mode=street', 900); await click('opt:track=crown', 900); await click('opt:track=kanto', 900); await click('opt:laps=2', 700); await click('opt:time=night', 600); await click('opt:weather=damp', 800); await click('race', 0);
    cur.style.opacity = 0; while (!(g.mode === 'session' && g.session?.race)) await wait(50);
    g.skip(0); // hands the car to the game's own driver
    while (g.session && g.session.state !== 'done') await wait(500); clearInterval(keep);
  }
  const cue = add('cue', 'Loading'); cue.hidden = true; let ready = false;
  const poll = setInterval(() => { if (game()?.mode !== 'menu') return; clearInterval(poll); ready = true; cue.textContent = 'Start recording, then press Enter'; cue.hidden = false; stir(); }, 300);
  addEventListener('keydown', (e) => { if (!ready || e.code !== 'Enter') return; e.stopImmediatePropagation(); e.preventDefault(); ready = false; cue.remove(); play(); }, true);
})();
