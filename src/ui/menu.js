// Every menu screen. Markup is generated from data; one click handler routes data-act attributes.
import { CARS, CAR } from '../sim/carspecs.js';
import { RIVALS, RIVAL } from '../ai/rivals.js';
import { TRACKS } from '../world/track.js';
import { WHEELS } from '../gfx/carbuild.js';
import { save, persist, lookOf } from '../game/save.js';
import { WEATHER } from '../game/session.js';
import { fmt, ord } from './hud.js';
import { MODES } from '../game/modes.js';
import { clamp01 } from '../core/math.js';

const ARROW = { n: 'M12 3l7 8h-5v10h-4V11H5z', ne: 'M8 4h12v12h-4V10.8L6.8 20 4 17.2 13.2 8H8z', wrench: 'M20.7 6.2a5.4 5.4 0 01-7.3 6.6L7 19.2a2.3 2.3 0 01-3.2-3.2l6.4-6.4a5.4 5.4 0 016.6-7.3l-3.3 3.3.6 2.7 2.7.6z' };
const icon = (k) => (k === 'p' ? '<i class="ic p">P</i>' : `<i class="ic"><svg viewBox="0 0 24 24"><path d="${ARROW[k]}"/></svg></i>`);
const PAINTS = ['#d4410c', '#8a1016', '#c78a00', '#8fb800', '#1d6b4c', '#17a39a', '#1d3f94', '#24476b', '#4a2a86', '#c43a78', '#e4e6e6', '#8b9096', '#3a3d42', '#0e0f11', '#6b4a2c', '#b9a36a'];
const GLOWS = ['', '#17c3ff', '#2a5bff', '#a45cff', '#ff2a7a', '#ff3b1e', '#ff9a1e', '#b6ff2a', '#19f0a0'];
const RIMS = ['#b8bcc2', '#8d9095', '#17181a', '#a88a45', '#7d1a12', '#e9e6dc'];

export class Menu {
    constructor(t, e) {
      this.g = e, this.root = t, this.el = document.createElement("div"), this.el.className = "menu", t.appendChild(this.el), this.current = null, this.stack = [], this.set = { mode: "street", track: "kanto", rival: "raze", weather: "damp", traffic: 1, police: 0, laps: 0, heat: 2, time: save.settings.time }, this.tab = "paint", this.el.addEventListener("click", (n) => {
        let i = n.target.closest("[data-act]");
        if (!i) return;
        let [s, a] = i.dataset.act.split(":");
        e.audio.click(), this[s]?.(a, i);
      }), this.el.addEventListener("input", (n) => {
        let i = n.target.dataset.set;
        if (!i) return;
        let s = n.target, a = save.settings;
        a[i] = s.type === "checkbox" ? s.checked : s.type === "range" ? +s.value : s.value, i === "difficulty" && (a[i] = +s.value), i === "time" && (this.set.time = a.time), e.applySettings();
      }), this.el.addEventListener("pointerover", (n) => {
        let i = n.target.closest("[data-act]");
        i && i !== this.hov && (this.hov = i, e.audio.hover());
      });
    }
    open(t, e) {
      let prev = this.current;
      this.current = t, this.g.input && (this.g.input.inMenu = true), this.el.className = "menu on s-" + t + (prev !== t ? " enter" : ""), this.el.innerHTML = this["view_" + t](e), this.after?.[t]?.(), this.draw(), prev !== t && t === "garage" && this.g.garageShot?.(this.tab);
      let n = this.el.querySelector("[data-first]") || this.el.querySelector("button");
      n && !matchMedia("(pointer: coarse)").matches && n.focus({ preventScroll: true });
    }
    close() {
      this.current = null, this.g.input && (this.g.input.inMenu = false), this.el.className = "menu", this.el.innerHTML = "";
    }
    go(t) {
      this.stack.push(this.current), this.open(t);
    }
    back() {
      let t = this.current;
      if (t === "pause") return this.g.pause(false);
      if (t === "replay") {
        let n = this.g.session;
        return n.replaying = false, this.lastRes && !this.lastRes.won && (this.lastRes.kind === "pursuit" || this.lastRes.kind === "checkpoint") && (n.player.frozen = true), this.results(this.lastRes, n.cfg);
      }
      if (t === "main" || t === "results") return;
      let e = this.stack.pop() || "main";
      (e === "main" || e === "pause") && (this.stack = []), t === "garage" && (save.car = this.g.show.spec.id, persist()), this.open(e);
    }
    key(t, pad = false) {
      if (t === "Escape") return this.back(), true;
      if (this.current === "replay") return false;
      if (pad && t === "Enter") {
        let a = document.activeElement;
        return a && this.el.contains(a) && a.click?.(), true;
      }
      if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(t)) {
        let e = [...this.el.querySelectorAll("button:not([disabled]), input, select")].filter((h) => h.offsetParent), n = document.activeElement;
        if (n && n.type === "range" && (t === "ArrowLeft" || t === "ArrowRight")) return false;
        if (!e.length) return true;
        let i = n && e.includes(n) ? n.getBoundingClientRect() : null;
        if (!i) return e[0].focus(), true;
        let s = i.left + i.width / 2, a = i.top + i.height / 2, o = null, l = 1e9;
        for (let h of e) {
          if (h === n) continue;
          let c = h.getBoundingClientRect(), u = c.left + c.width / 2 - s, f = c.top + c.height / 2 - a, d = t === "ArrowDown" ? f : t === "ArrowUp" ? -f : t === "ArrowRight" ? u : -u, p = Math.abs(t === "ArrowDown" || t === "ArrowUp" ? u : f);
          if (d < 6) continue;
          let g = d + p * 2.2;
          g < l && (l = g, o = h);
        }
        return o && (o.focus(), this.g.audio.hover()), true;
      }
      return !(t !== "Enter" && t !== "Space");
    }
    view_main() {
      let t = save.stats, c = CAR[save.car], e = RIVALS.map((i) => [i, this.g.memory.rel(i.id)]).filter(([, i]) => i.races).sort((i, s) => s[1].heat - i[1].heat)[0], n = (act, num, code, title, sub, ac2, first) => `<button class="sign" data-act="${act}" style="--ac:${ac2}" ${first ? "data-first" : ""}><span class="d-tag"><em>${num}</em><u>${code}</u></span><span class="d-copy"><b>${title}</b><small>${sub}</small></span></button>`, rivChip = e ? `<span class="rec-chip rivalry" style="--rc:${e[0].paint.glow}"><small>Rivalry</small><i></i><b>${e[0].name}</b><em>${this.g.memory.label(e[0].id)}</em></span>` : `<span class="rec-chip rivalry" style="--rc:var(--magenta)"><small>Rivalry</small><i></i><b>Open Grid</b><em>No grudge</em></span>`;
      return `<div class="mast"><div class="mast-kicker"><i></i><span>Halden Bay // Timing</span><b>Class ${c.cls}</b></div><h1>Underground</h1><div class="mast-bar"><i></i><i></i><i></i></div><p>Midnight Street Racing</p></div><nav class="gantry" aria-label="Main menu">${n("go:events", "01", "RACE", "Start Race", "Circuits, knockout, blitz, speed trap, pursuits", "var(--yellow)", 1)}${n("roam", "02", "CITY", "Free Roam", "Cruise Halden Bay, challenge street gates", "var(--cyan)")}${n("go:garage", "03", "SPEC", "Garage", `${c.maker} ${c.name} \xB7 ${c.hp} HP`, "var(--magenta)")}${n("go:settings", "04", "SYS", "Settings", "Graphics, audio, telemetry & controls", "#94a0b2")}</nav>
    <footer class="foot"><div class="rec-strip"><span class="rec-chip" style="--rc:var(--yellow)"><small>Wins</small><b>${t.wins}</b></span><span class="rec-chip" style="--rc:var(--cyan)"><small>Races</small><b>${t.races}</b></span><span class="rec-chip" style="--rc:var(--sec-green)"><small>Escapes</small><b>${t.escapes}</b></span>${rivChip}</div><div class="foot-keys"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span><span><kbd>Space</kbd> Drift</span><span><kbd>Shift</kbd> N\u2082O</span><span><kbd>C</kbd> Cam</span></div></footer>`;
    }
    roam() {
      this.g.start({ mode: "roam", weather: "damp" });
    }
    driveNow() {
      save.car = this.g.show.spec.id, persist(), this.stack = ["main"], this.open("events");
    }
    top(t, e = "", n = "") {
      return `<header class="top"><button class="back" data-act="back"><svg viewBox="0 0 24 24"><path d="M14 4l-8 8 8 8V14h6v-4h-6z"/></svg>Back</button><h2>${t}</h2>${e ? `<p>${e}</p>` : ""}${n ? `<div class="top-right">${n}</div>` : ""}</header>`;
    }
    view_events() {
      let t = this.set, e = MODES[t.mode] || MODES.street, i = (l, h, hotFn) => `<div class="chips" role="group" aria-label="${l}">${h.map(([c, u]) => {
        let on2 = String(t[l]) === String(c), hot = on2 && hotFn?.(c);
        return `<button data-act="opt:${l}=${c}" class="${on2 ? "on" : ""}${hot ? " hot" : ""}" aria-pressed="${on2}">${u}</button>`;
      }).join("")}</div>`, s = (l, h) => `<div class="row"><label>${l}</label>${h}</div>`, a = ["street", "elimination", "checkpoint", "speedtrap", "trial", "rival", "drift"].includes(t.mode), o = TRACKS.filter((l) => t.mode === "drift" ? ["kanto", "heights", "canal", "crown"].includes(l.id) : t.mode === "elimination" ? l.loop : true);
      a && !o.some((l) => l.id === t.track) && (t.track = o[0].id);
      let n = TRACKS.find((l) => l.id === t.track);
      a && n.loop && t.laps === n.laps && (t.laps = 0);
      let goLbl = { pursuit: "Launch Chase", elimination: "Start Knockout", checkpoint: "Start Blitz", speedtrap: "Launch Traps", trial: "Start Trial", drift: "Start Drift", rival: "Start Outrun" }[t.mode] || "Start Race";
      return `${this.top("Start Race", `${CAR[save.car].maker} ${CAR[save.car].name} \xB7 ${CAR[save.car].hp} HP`)}<div class="cols"><nav class="modes">${Object.entries(MODES).map(([l, h]) => `<button data-act="opt:mode=${l}" class="${l === t.mode ? "on" : ""}" style="--ac:${h.ac || "var(--cyan)"}" ${l === t.mode ? "data-first" : ""}><span class="m-row"><em class="mnum">${h.num}</em><span class="mname">${h.name}</span>${h.tag ? `<i class="mtag${h.hot ? " hot" : h.isNew ? " new" : ""}">${h.tag}</i>` : ""}</span><span class="msub">${h.sub || ""}</span></button>`).join("")}</nav>
    <section class="panel"><div class="mode-head" style="--ac:${e.ac || "var(--cyan)"}"><div class="mode-head-top"><h3>${e.name}</h3><span>${e.num} // ${e.tag}</span></div><p class="lead">${e.text}</p>${e.rules ? `<div class="mode-rules">${e.rules.map((r) => `<span>${r}</span>`).join("")}</div>` : ""}</div>
    ${t.mode === "rival" ? `<div class="sec-lbl"><i></i>Outrun Rival // Select Head-to-Head Grudge</div><div class="plates">${RIVALS.map((l) => `<button class="plate ${l.id === t.rival ? "on" : ""}" data-act="opt:rival=${l.id}" style="--c:${l.paint.glow}"><small>${l.title}</small><b>${l.name}</b><span class="p-stat">${this.g.memory.label(l.id)}</span></button>`).join("")}</div>${((l) => `<div class="bio"><p>${l.bio}</p><q>${l.quote}</q><dl><dt>Drives</dt><dd>${CAR[l.car].maker} ${CAR[l.car].name}</dd><dt>Record</dt><dd>You ${this.g.memory.rel(l.id).wins}, ${l.name} ${this.g.memory.rel(l.id).losses}</dd></dl></div>`)(RIVAL[t.rival])}` : ""}
    ${a ? `<div class="sec-lbl"><i></i>${t.mode === "street" ? "Specific Races // Select Circuit or Sprint" : "Select Course"}</div><div class="tracks">${o.map((l) => `<button class="track ${l.id === t.track ? "on" : ""}" data-act="opt:track=${l.id}"><span class="tk-type">${l.loop ? "CIRCUIT" : "SPRINT"}</span><canvas data-track="${l.id}" width="132" height="92"></canvas><span><b>${l.name}</b><small>${l.area}</small></span></button>`).join("")}</div><div class="info"><p>${n.blurb}</p><dl data-info></dl></div>` : ""}
    ${t.mode !== "quick" ? `<div class="opts">${a && n.loop && t.mode !== "elimination" ? s("Laps", i("laps", [[0, n.laps], [1, 1], [2, 2], [3, 3], [5, 5]].filter((l, h, c) => h === 0 || l[1] !== c[0][1]).sort((l, h) => l[1] - h[1]))) : ""}${t.mode === "pursuit" ? s("Starting heat", i("heat", [[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]], () => true)) : ""}${s("Time", i("time", [["night", "Night"], ["dusk", "Sunset"], ["day", "Day"]]))}${s("Weather", i("weather", Object.entries(WEATHER).map(([l, h]) => [l, h.name])))}${t.mode !== "trial" ? s("Traffic", i("traffic", [[0, "None"], [1, "Light"], [2, "Busy"]])) : ""}${["street", "rival", "elimination", "checkpoint", "speedtrap"].includes(t.mode) ? s("Police", i("police", [[0, "Off duty"], [1, "On patrol"]], (c) => +c === 1)) : ""}</div>` : ""}
    <div class="gobar"><button class="go${t.mode === "pursuit" ? " danger" : ""}" data-act="race">${goLbl}</button></div></section></div>`;
    }
    opt(t) {
      let [e, n] = t.split("=");
      this.set[e] = ["mode", "track", "rival", "weather", "time"].includes(e) ? n : +n, e === "mode" && n === "checkpoint" && this.set.traffic === 0 && (this.set.traffic = 2), e === "time" && (save.settings.time = n, this.g.applySettings());
      let i = this.el.querySelector(".panel")?.scrollTop || 0;
      this.open("events");
      let s = this.el.querySelector(".panel");
      s && e !== "mode" && (s.scrollTop = i), this.el.querySelector(`[data-act="opt:${t}"]`)?.focus({ preventScroll: true });
    }
    race() {
      let t = this.set, e = TRACKS.find((n) => n.id === t.track), noRiv = ["trial", "checkpoint"].includes(t.mode), cnt = { drift: 5, elimination: 5, speedtrap: 5 }[t.mode] ?? 8;
      this.stack = [], this.g.start({ mode: t.mode, track: t.track, laps: !e.loop ? 1 : t.mode === "elimination" ? 99 : t.laps || e.laps, weather: t.weather, time: t.time, traffic: t.mode === "trial" ? 0 : t.traffic, police: !!t.police && ["street", "rival", "elimination", "checkpoint", "speedtrap"].includes(t.mode), rivals: t.mode === "rival" ? [t.rival] : noRiv ? [] : void 0, heat: t.heat, count: cnt });
    }
    view_garage() {
      let t = this.g.show.spec, e = lookOf(t.id), n = (o, l, h) => `<div class="stat"><span>${o}</span><i><u style="transform:scaleX(${clamp01(l)})"></u></i><b>${h}</b></div>`, i = (o, l) => `<div class="swatches">${l.map((h) => `<button data-act="look:${o}=${h}" class="${(e[o] || "") === h ? "on" : ""}" style="--c:${h || "transparent"}" aria-label="${h || "None"}">${h ? "" : "Off"}</button>`).join("")}</div>`, s = (o, l) => `<div class="chips">${l.map(([h, c]) => `<button data-act="look:${o}=${h}" class="${(e[o] || "") === h ? "on" : ""}">${c}</button>`).join("")}</div>`, a = { paint: `<h3>Body colour</h3>${i("color", PAINTS)}<h3>Finish</h3>${s("finish", [["gloss", "Gloss"], ["metallic", "Metallic"], ["pearl", "Pearl"], ["matte", "Matte"], ["chrome", "Chrome"]])}<h3>Second colour</h3>${i("accent", ["#111111", "#e4e6e6", "#8a1016", "#c78a00", "#1d3f94", "#17a39a", "#4a2a86", "#f1c86a"])}`, wheels: `<h3>Design</h3>${s("wheel", Object.entries(WHEELS).map(([o, l]) => [o, l.name]))}<h3>Finish</h3>${i("rim", RIMS)}`, extras: `<h3>Underglow</h3>${i("glow", GLOWS)}<h3>Rear wing</h3>${s("spoiler", [["stock", "Factory"], ["none", "Delete"]])}<h3>Plate</h3><input class="plate-in" data-plate maxlength="8" value="${e.plate.replace(/"/g, "")}" aria-label="Licence plate">` };
      return `${this.top("Garage", `${t.maker} ${t.name}`, `<span class="cam-hint">Drag to orbit \xB7 Scroll to zoom</span><button class="top-go" data-act="driveNow">Race this car</button>`)}<aside class="cars">${CARS.map((o) => `<button data-act="car:${o.id}" class="${o.id === t.id ? "on" : ""}" ${o.id === t.id ? "data-first" : ""}><span><small>${o.cls}</small><b>${o.maker} ${o.name}</b></span><em class="hp">${o.hp} HP</em></button>`).join("")}</aside>
    <section class="custom"><div class="tabs">${[["paint", "Paint"], ["wheels", "Wheels"], ["extras", "Extras"]].map(([o, l]) => `<button data-act="tabTo:${o}" class="${this.tab === o ? "on" : ""}">${l}</button>`).join("")}</div><div class="tab">${a[this.tab]}</div></section>
    <section class="spec"><div class="spec-head"><p>${t.blurb}</p><div class="spec-tags"><span>${t.cls}</span><span>${t.driveF ? "AWD" : "RWD"}</span><span>${t.country}</span></div></div><div>${n("Power", t.hp / 800, t.hp + " hp")}${n("Top speed", t.topKmh / 350, t.topKmh + " km/h")}${n("Grip", ((t.gripF + t.gripR) / 2 - 1.1) / 0.52, ((t.gripF + t.gripR) / 2).toFixed(2) + " g")}${n("Drift", (1 - t.driftGrip) / 0.28 * 0.9 + 0.1, t.driveF ? "AWD" : "RWD")}${n("Nitrous", t.nosPower / 1.22, t.nosTime.toFixed(1) + " s")}${n("Weight", t.mass / 2e3, t.mass.toLocaleString("en-US") + " kg")}</div></section>`;
    }
    tabTo(t) {
      this.tab = t, this.g.garageShot?.(t), this.open("garage"), this.el.querySelector(`[data-act="tabTo:${t}"]`)?.focus();
    }
    car(t) {
      save.car = t, persist(), this.g.showroom(t), this.g.stage.pipe.fx.flash = 0.14, this.g.audio.blip(this.g.show.spec), this.open("garage"), this.el.querySelector(`[data-act="car:${t}"]`)?.focus({ preventScroll: true });
    }
    look(t) {
      let e = t.indexOf("="), n = t.slice(0, e), i = t.slice(e + 1), s = this.g.show.spec.id;
      save.looks[s] = { ...save.looks[s] || {}, [n]: i }, persist(), this.g.restyle(n === "spoiler"), this.open("garage"), this.el.querySelector(`[data-act="look:${t}"]`)?.focus({ preventScroll: true });
    }
    view_settings() {
      let t = save.settings, e = (s, a, o = 0, l = 1, h = 0.05) => `<div class="row"><label for="s-${s}">${a}</label><input id="s-${s}" type="range" data-set="${s}" min="${o}" max="${l}" step="${h}" value="${t[s]}"></div>`, n = (s, a, o) => `<div class="row"><label for="s-${s}">${a}</label><select id="s-${s}" data-set="${s}">${o.map(([l, h]) => `<option value="${l}" ${String(t[s]) === String(l) ? "selected" : ""}>${h}</option>`).join("")}</select></div>`, i = (s, a, o) => `<div class="row"><label for="s-${s}">${a}${o ? `<small>${o}</small>` : ""}</label><input id="s-${s}" type="checkbox" data-set="${s}" ${t[s] ? "checked" : ""}></div>`;
      return `${this.top("Settings", "Telemetry & Systems")}<div class="sets"><section><h3><em>01</em>Driving</h3>${n("difficulty", "Rivals", [[0, "Relaxed"], [1, "Street"], [2, "Serious"], [3, "Underground"]])}${i("assist", "Stability help", "Catches big slides for you")}${i("mouse", "Mouse steering", "Left button gas, right button brake")}${n("units", "Speed", [["kmh", "km/h"], ["mph", "mph"]])}</section><section><h3><em>02</em>Picture</h3>${n("time", "Time of day", [["night", "Night"], ["dusk", "Sunset"], ["day", "Day"]])}${n("quality", "Detail", [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]])}${i("adaptive", "Hold frame rate", "Lowers resolution when the scene is heavy")}${e("blur", "Motion blur")}${e("shake", "Camera shake")}</section><section><h3><em>03</em>Sound</h3>${e("master", "Everything")}${e("engine", "Engines")}${e("sfx", "Effects")}${e("music", "Music")}</section>
    <section class="keys"><h3><em>04</em>Controls</h3><dl><dt>W A S D or arrows</dt><dd>Drive</dd><dt>Space</dt><dd>Handbrake</dd><dt>Shift</dt><dd>Nitrous</dd><dt>C</dt><dd>Change camera</dd><dt>B</dt><dd>Look back</dd><dt>R</dt><dd>Back on the road</dd><dt>T</dt><dd>Night, sunset or day</dd><dt>H</dt><dd>Horn</dd><dt>Esc</dt><dd>Pause</dd></dl></section><section class="keys"><h3><em>05</em>Credits</h3><p>Music by MintoDog. Crash sounds by qubodup and rubberduck. Engine recordings by LUNI Classic Cars, Luciano\u2019s Classics, FiExhaust and D9 x, and tyre sounds by Tom Haigh and Mike Koenig, all CC BY 3.0, edited. Surfaces from ambientCG.</p></section></div>`;
    }
    view_pause() {
      return '<div class="card"><div class="card-tag">SESSION PAUSED // TIMING HELD</div><h2>Paused</h2><button data-act="resume" style="--ac:var(--yellow)" data-first><em>01</em>Resume</button><button data-act="retry" style="--ac:var(--cyan)"><em>02</em>Restart</button><button data-act="go:settings" style="--ac:var(--magenta)"><em>03</em>Settings</button><button data-act="quit" style="--ac:var(--red)"><em>04</em>Leave for Garage</button></div>';
    }
    resume() {
      this.g.pause(false);
    }
    retry() {
      this.close(), this.g.retry();
    }
    quit() {
      this.stack = [], this.g.quit();
    }
    watch() {
      this.g.watch();
    }
    view_replay() {
      return '<div class="rep"><button data-act="back">Back to results</button><button data-act="rate">Slow motion</button><button data-act="shot">Next shot</button><i><u></u></i></div>';
    }
    rate(t, e) {
      let n = this.g.session;
      n.rate = n.rate < 1 ? 1 : 0.3, e.textContent = n.rate < 1 ? "Normal speed" : "Slow motion";
    }
    shot() {
      this.g.stage.rig.spot = null, this.g.stage.pipe.cut = true;
    }
    replayTime(t) {
      let e = this.el.querySelector(".rep u");
      e && (e.style.transform = `scaleX(${t})`);
    }
    results(t, e) {
      this.lastRes = t, this.current = "results", this.g.input && (this.g.input.inMenu = true), this.el.className = "menu on s-results enter";
      let hasRep = (this.g.session?.replay?.frames?.length || 0) > 1, n = `<div class="acts"><button class="pri" data-act="retry" data-first>${t.kind === "pursuit" ? "Run again" : "Race again"}</button>${hasRep ? '<button data-act="watch">Watch replay</button>' : ""}<button data-act="quit">Garage</button></div>`, i = String(1e3 + save.stats.races * 7 + save.stats.escapes * 13).padStart(5, "0"), s = "", a = "", gr2 = "", grCls = "", mul = this.g.hud.mph ? 0.621371 : 1, unit = this.g.hud.mph ? "mph" : "km/h";
      if (t.kind === "pursuit") a = t.won ? "Escaped" : "Busted", gr2 = t.won ? "FREE" : "BUST", grCls = t.won ? "win" : "bad", s = `<table class="kv"><tr><td>Time on the run</td><td>${fmt(t.time)}</td></tr><tr><td>Cost to the state</td><td>$${t.cost.toLocaleString("en-US")}</td></tr><tr><td>Units wrecked</td><td>${t.smashed}</td></tr><tr><td>Roadblocks met</td><td>${t.blocks}</td></tr><tr><td>Heat reached</td><td>${t.heat} of 5</td></tr></table>`;
      else if (t.kind === "elimination") a = t.won ? "Last car standing" : `Eliminated ${ord(t.place)}`, gr2 = t.won ? "WIN" : "OUT", grCls = t.won ? "win" : "bad", s = `<table>${t.list.map((l) => `<tr class="${l.me ? "me" : ""}${l.out ? " out" : ""}"><td>${l.place}</td><td><i style="background:${l.color}"></i>${l.name}</td><td>${l.out ? `Out ${fmt(l.time)}` : "Survivor"}</td></tr>`).join("")}</table>`;
      else if (t.kind === "checkpoint") a = t.won ? "All gates cleared" : "Time expired", gr2 = t.grade || "DNF", grCls = t.won ? t.record ? "best" : "win" : "bad", s = `<table class="kv"><tr class="me"><td>Gates cleared</td><td>${t.cleared} of ${t.total}</td></tr><tr><td>Run time</td><td>${fmt(t.time)}</td></tr><tr><td>Time remaining</td><td>${t.won ? t.left.toFixed(1) + " s" : "0.0 s"}</td></tr></table>`;
      else {
        let o = t.mode === "trial", st = t.mode === "speedtrap";
        a = o ? ["Gold", "Silver", "Bronze"][t.medal] || "Off the pace" : t.place === 1 ? st ? "Speed King" : "First place" : `${ord(t.place)} place`, gr2 = o ? ["G", "S", "B"][t.medal] || "\u2014" : t.place === 1 ? "1ST" : t.place <= 3 ? ord(t.place).toUpperCase() : "", grCls = o ? t.medal === 0 ? "best" : t.medal > 0 ? "win" : "bad" : t.record ? "best" : t.place === 1 ? "win" : t.place > 3 ? "bad" : "", s = o ? `<table class="kv"><tr class="me"><td>Your time</td><td>${fmt(t.time)}</td></tr>${["Gold", "Silver", "Bronze"].map((l, h) => `<tr><td>${l}</td><td>${fmt(t.targets[h])}</td></tr>`).join("")}</table>` : `<table>${t.list.map((l) => `<tr class="${l.me ? "me" : ""}"><td>${l.place}</td><td><i style="background:${l.color}"></i>${l.name}</td><td>${t.mode === "drift" ? l.pts.toLocaleString("en-US") + " pts" : st ? `${Math.round(l.trap * mul)} ${unit}` : l.place === 1 ? fmt(l.time) : "+" + (l.time - t.list[0].time).toFixed(2)}</td></tr>`).join("")}</table>`, st && t.traps && t.traps.length && (s += `<p class="best">Traps: ${t.traps.map((v) => Math.round(v * mul)).join(" \xB7 ")} ${unit}</p>`), !st && Number.isFinite(t.best) && (s += `<p class="best">Best lap ${fmt(t.best)}</p>`);
      }
      let recTag = t.record ? '<span class="rec-tag">NEW RECORD</span>' : "", stRow = t.stats ? `<div class="run-stats"><div><small>Top speed</small><b>${t.stats.top}</b></div><div><small>Near misses</small><b>${t.stats.misses}</b></div><div><small>Best drift</small><b>${t.stats.drift ? t.stats.drift.toLocaleString("en-US") : "\u2014"}</b></div></div>` : "";
      this.el.innerHTML = `<div class="slip"><header><b>Halden Bay Timing</b><span>Session #${i}</span></header><div class="slip-top"><h2>${a}</h2>${gr2 ? `<span class="grade ${grCls}">${gr2}</span>` : ""}</div><p>${t.track || "City streets"}${recTag}</p>${s}${stRow}${t.quote && t.quote.text ? `<blockquote><i style="background:${t.quote.color}"></i><b>${t.quote.name}</b> ${t.quote.text}</blockquote>` : ""}</div>${n}`, this.el.querySelector("[data-first]")?.focus({ preventScroll: true });
    }
    loading(t) {
      let e = t.track && TRACKS.find((s) => s.id === t.track);
      this.el.className = "menu on s-load", this.el.innerHTML = `<div class="ld"><h2>${e ? e.name : MODES[t.mode]?.name || "Free Roam"}</h2><p></p><i><u></u></i></div>`;
      let n = this.el.querySelector("p"), i = this.el.querySelector("u");
      return (s, a) => {
        n.textContent = s, i.style.transform = `scaleX(${a})`;
      };
    }
    draw() {
      this.el.querySelectorAll("canvas[data-track]").forEach((n) => {
        let i = this.g.track(n.dataset.track), s = n.getContext("2d"), a = n.width, o = n.height, l = 1e9, h = -1e9, c = 1e9, u = -1e9;
        for (let d = 0; d < i.N; d++) l = Math.min(l, i.x[d]), h = Math.max(h, i.x[d]), c = Math.min(c, i.z[d]), u = Math.max(u, i.z[d]);
        let f = Math.min((a - 22) / (h - l), (o - 22) / (u - c));
        s.clearRect(0, 0, a, o), s.translate(a / 2 - (l + h) / 2 * f, o / 2 - (c + u) / 2 * f), s.lineJoin = s.lineCap = "miter", s.beginPath();
        for (let d = 0; d < i.N; d++) d ? s.lineTo(i.x[d] * f, i.z[d] * f) : s.moveTo(i.x[d] * f, i.z[d] * f);
        i.loop && s.closePath(), s.strokeStyle = "rgba(9,11,15,.9)", s.lineWidth = 6.5, s.stroke(), s.strokeStyle = "#00e5ff", s.lineWidth = 3.2, s.stroke(), s.fillStyle = "#e5ff00", s.strokeStyle = "#090b0f", s.lineWidth = 1.5, s.fillRect(i.x[0] * f - 4, i.z[0] * f - 4, 8, 8), s.strokeRect(i.x[0] * f - 4, i.z[0] * f - 4, 8, 8);
      });
      let t = this.el.querySelector("[data-info]");
      if (t) {
        let n = this.g.track(this.set.track), i = n.loop ? this.set.laps || n.def.laps : 1, m = this.set.mode, mul = this.g.hud.mph ? 0.621371 : 1, unit = this.g.hud.mph ? "mph" : "km/h", rec = m === "checkpoint" ? save.records[`cp:${n.id}:${i}`] : m === "speedtrap" ? save.records[`st:${n.id}:${i}`] : save.records[`${n.id}:${i}`], recTxt = rec ? m === "speedtrap" ? `${Math.round(rec.trap * mul)} ${unit}` : fmt(rec.time) : "Not run yet";
        t.innerHTML = `<div><dt>Length</dt><dd>${(n.length / 1e3).toFixed(1)} km</dd></div><div><dt>Corners</dt><dd>${n.corners.length}</dd></div><div><dt>Your best</dt><dd>${recTxt}</dd></div>`;
      }
      let e = this.el.querySelector("[data-plate]");
      if (e) {
        let applyPlate = () => {
          let n = this.g.show.spec.id, v = e.value.toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, 8) || "UG 0451";
          save.looks[n] = { ...save.looks[n] || {}, plate: v }, persist(), this.g.setPlate ? this.g.setPlate(v) : this.g.restyle(true);
        };
        e.addEventListener("input", applyPlate), e.addEventListener("change", applyPlate), e.addEventListener("keydown", (ev2) => ev2.key === "Enter" && e.blur());
      }
    }
  }
