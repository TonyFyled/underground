// In-race instruments: tachometer, nitrous, minimap, standings, messages. Canvas for the dials, DOM for text.
import { clamp, clamp01, damp, lerp, smoothstep } from '../core/math.js';
import { save } from '../game/save.js';

const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
export const fmt = (t) => { if (!Number.isFinite(t)) return '--:--.--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] || 'th');
const THREAT = { ATTACK: 'attacking', DIVE: 'diving in', RAM: 'ramming', SQUEEZE: 'squeezing', BLOCK: 'blocking', CROWN: 'defending', STRIKE: 'striking', STUDY: 'studying you', SEND: 'sending it', SETUP: 'setting up', POUNCE: 'pouncing', SHADOW: 'shadowing', HUNT: 'hunting you' };

export class Hud {
    constructor(t, e) {
      this.net = e, this.el = $(`<div class="hud" hidden>
      <div class="hud-pos" data-k="posbox"><div class="place" data-k="place"><b data-k="pos">1</b><sup data-k="ord">st</sup><span data-k="posn">of 9</span></div><ol class="board" data-k="board"></ol></div>
      <div class="hud-time"><div class="clock" data-k="clock">0:00.00</div><div class="laps" data-k="laps"></div><div class="lap-bar" data-k="lapbar" hidden><i data-k="lapfill"></i></div><div class="sectors" data-k="sectors" hidden><i>S1</i><i>S2</i><i>S3</i></div><div class="sub" data-k="sub"></div></div>
      <div class="hud-heat" data-k="heat" hidden><div class="stars" data-k="stars"></div><div class="cop" data-k="cop"></div><div class="bar"><i data-k="copbar"></i></div></div>
      <div class="hud-mode" data-k="mode" hidden><div class="m-kicker" data-k="mk"></div><div class="m-val" data-k="mv"></div><div class="m-sub" data-k="ms"></div><div class="m-bar" data-k="mbar" hidden><i data-k="mfill"></i></div><div class="m-pops" data-k="mpops"></div></div>
      <div class="hud-call" data-k="call"></div><div class="hud-warn" data-k="warn" hidden></div><div class="hud-feed" data-k="feed"></div><div class="hud-radio" data-k="radio"></div>
      <div class="hud-drift" data-k="drift"><div class="d-top"><span data-k="dlbl">DRIFT</span><em data-k="dang">0\xB0</em><b data-k="dmul">1.0\xD7</b></div><div class="d-pts" data-k="dpts">+0</div><div class="d-bar"><i data-k="dfill"></i></div></div>
      <div class="hud-miss" data-k="miss"></div>
      <div class="hud-count" data-k="count" hidden><div class="cd-lights" data-k="cdl"><i></i><i></i><i></i></div><div class="cd-num" data-k="cdn"></div><div class="cd-tip" data-k="cdt"></div></div>
      <div class="hud-intro" data-k="intro" hidden></div>
      <div class="hud-finish" data-k="finish" hidden></div>
      <div class="hud-prompt" data-k="prompt" hidden></div>
      <canvas class="map" data-k="map"></canvas><canvas class="tach" data-k="tach"></canvas><div class="place-name" data-k="street"></div></div>`), t.appendChild(this.el), this.k = {}, this.el.querySelectorAll("[data-k]").forEach((n) => this.k[n.dataset.k] = n), this.cache = {}, this.rpm = 0, this.nos = 0, this.gearPop = 0, this.lastGear = 1, this.driftFlash = null, this.posFlash = null, this.lastPosVal = null, this.sec = null, this.calls = [], this.mph = false, this.boardT = 0, this.bakeMap(), this.size(), addEventListener("resize", () => this.size());
    }
    size() {
      let t = Math.min(devicePixelRatio || 1, 2), e = clamp(Math.min(innerWidth / 1280, innerHeight / 720), 0.55, 1.25);
      this.s = e, this.d = t, this.el.style.setProperty("--s", e.toFixed(3));
      let n = (i, s, a) => {
        i.width = s * e * t, i.height = a * e * t, i.style.width = s * e + "px", i.style.height = a * e + "px";
      };
      n(this.k.map, 218, 218), n(this.k.tach, 300, 268), this._resized = true;
    }
    text(t, e) {
      this.cache[t] !== e && (this.cache[t] = e, this.k[t].textContent = e);
    }
    show(t) {
      if (this.el.hidden = !t, t) {
        for (let e of ["call", "feed", "radio", "miss", "mpops"]) this.k[e].replaceChildren();
        this.warn(null), this.prompt(null), this.intro(null), this.finishBanner(null), this.modeBox(null), this.countdown(null), this.driftFlash = null, this.posFlash = null, this.lastPosVal = null, this.sec = null, this.k.drift.className = "hud-drift", this.k.posbox.className = "hud-pos", this.k.place.className = "place", this.k.sectors.hidden = true, this.k.heat.hidden = true, this.el.classList.remove("heat-on"), this.k.street.textContent = "", this.cache.heatOn = false, this.cache.street = null, this.cache.pos = null, this.cache.board = null, this.cache.stars = null, this.cache.sectors = null;
      }
    }
    bakeMap() {
      let t = this.mapS = 0.62, e = 3100, n = 2760, i = this.mapC = document.createElement("canvas");
      this.mx = -1560, this.mz = -1340, i.width = e * t, i.height = n * t;
      let s = i.getContext("2d");
      s.scale(t, t), s.translate(-this.mx, -this.mz), s.lineCap = s.lineJoin = "miter";
      for (let h of this.net.loops) (h.kind === "water" || h.kind === "park") && (s.beginPath(), h.verts.forEach((c, u) => u ? s.lineTo(c.x, c.z) : s.moveTo(c.x, c.z)), s.closePath(), s.fillStyle = h.kind === "water" ? "rgba(0,112,150,.32)" : "rgba(24,78,56,.3)", s.fill());
      let a = [...this.net.edges].sort((h, c) => (h.level || 0) - (c.level || 0)), l = (h) => {
        s.beginPath(), h.poly.forEach((c, u) => u ? s.lineTo(c[0], c[1]) : s.moveTo(c[0], c[1]));
      };
      for (let h of a) l(h), s.strokeStyle = "rgba(6,8,12,.94)", s.lineWidth = h.hw * 2 + 12, s.stroke();
      for (let h of a) l(h), s.strokeStyle = h.level ? "#6c869c" : h.type === "express" ? "#556677" : h.type === "alley" ? "#262e38" : "#3c4754", s.lineWidth = h.hw * 2, s.stroke();
    }
    setRoute(t) {
      this.track = t;
    }
    call(t, e = "", n = "") {
      let i = $(`<div class="callout ${n}"><b></b><span></span></div>`);
      for (i.firstChild.textContent = t, i.lastChild.textContent = e, this.k.call.appendChild(i); this.k.call.children.length > 2; ) this.k.call.firstChild.remove();
      setTimeout(() => i.remove(), 2100);
    }
    feed(t, e = "", n = "") {
      let i = $(`<div class="feed ${n}"><span></span><b></b></div>`);
      for (i.firstChild.textContent = t, i.lastChild.textContent = e, this.k.feed.prepend(i); this.k.feed.children.length > 4; ) this.k.feed.lastChild.remove();
      setTimeout(() => i.remove(), 2600);
    }
    radio(t, e, n) {
      if (!n) return;
      let i = $('<div class="radio"><i></i><div><b></b><p></p></div></div>');
      for (i.querySelector("i").style.background = e, i.querySelector("b").textContent = t, i.querySelector("p").textContent = n, this.k.radio.appendChild(i); this.k.radio.children.length > 2; ) this.k.radio.firstChild.remove();
      setTimeout(() => i.remove(), 5200);
    }
    warn(t, e = "") {
      let n = t ? `${t}|${e}` : "";
      this.cache.warn !== n && (this.cache.warn = n, this.k.warn.hidden = !t, this.k.warn.className = "hud-warn" + (e ? " " + e : ""), this.k.warn.textContent = t || "");
    }
    prompt(t, e = false) {
      this.cache.prompt !== t && (this.cache.prompt = t, this.k.prompt.hidden = !t, this.k.prompt.className = e ? "hud-prompt tip" : "hud-prompt", this.k.prompt.innerHTML = t || "");
    }
    intro(t) {
      let e = t ? JSON.stringify(t) : "";
      if (this.cache.intro === e) return;
      this.cache.intro = e;
      let n = this.k.intro;
      if (!t) {
        n.hidden = true, n.innerHTML = "";
        return;
      }
      n.hidden = false, n.innerHTML = `<span class="in-mode">${t.mode}</span><h2>${t.title}</h2><p>${t.sub}</p><div class="in-tags">${(t.tags || []).map((i) => `<span>${i}</span>`).join("")}</div>`;
    }
    finishBanner(t, e = "", n = false) {
      let i = t ? `${t}|${e}|${n}` : "";
      if (this.cache.fin === i) return;
      this.cache.fin = i;
      let s = this.k.finish;
      if (!t) {
        s.hidden = true, s.innerHTML = "";
        return;
      }
      s.hidden = false, s.className = "hud-finish" + (n ? " lose" : ""), s.innerHTML = `<b>${t}</b>${e ? `<span>${e}</span>` : ""}`;
    }
    modeBox(t) {
      let e = this.k.mode;
      if (!t) {
        this.cache.mb && (this.cache.mb = null, e.hidden = true);
        return;
      }
      this.cache.mb = true, e.hidden = false, e.className = "hud-mode" + (t.state ? " " + t.state : ""), this.text("mk", t.kicker || ""), this.text("mv", t.val || ""), this.text("ms", t.sub || "");
      let n = t.bar != null;
      this.k.mbar.hidden = !n, n && (this.k.mfill.style.transform = `scaleX(${clamp01(t.bar)})`);
    }
    modePop(t) {
      let e = $(`<div class="m-pop"></div>`);
      e.textContent = t, this.k.mpops.appendChild(e), setTimeout(() => e.remove(), 1350);
    }
    missBadge(t, e, n) {
      let i = $(`<div class="miss-badge${n ? " oncoming" : ""}"><span></span><b></b><em>+N\u2082O</em></div>`);
      i.firstChild.textContent = t, i.children[1].textContent = e > 1 ? `\xD7${e}` : "", this.k.miss.replaceChildren(i), setTimeout(() => i.remove(), 1550);
    }
    driftEvent(t, e) {
      this.driftFlash = { kind: t, pts: e, t: 1.05 };
    }
    countdown(t, e = "") {
      if (this.cache.cd === t && this.cache.cdt === e) return;
      let n = this.cache.cd !== t;
      this.cache.cd = t, this.cache.cdt = e;
      let i = this.k.count;
      if (i.hidden = t === null, t === null) return;
      [...this.k.cdl.children].forEach((s, a) => {
        s.className = t === 0 ? "go" : a < 4 - t ? "on" : "";
      });
      if (n) {
        let s = this.k.cdn;
        s.textContent = t === 0 ? "GO!" : String(t), s.className = "cd-num" + (t === 0 ? " go" : ""), s.style.animation = "none", s.offsetHeight, s.style.animation = "";
      }
      this.k.cdt.textContent = e || "", this.k.cdt.hidden = !e;
    }
    update(t, e, n) {
      let i = n.race, s = i && i.entries.find((f) => f.v === e);
      this.draw(t, e), this.map(e, n);
      let o = e.edge, l = o ? o.name : this.cache.street;
      l && this.text("street", l);
      let h = n.cfg.mode;
      if (this.el.dataset.mode = h, i) {
        let f = h === "trial" || h === "checkpoint", elM = h === "elimination", stM = h === "speedtrap", drM = h === "drift", act = elM ? i.entries.filter((x) => !x.eliminated).length : i.entries.length, pVal = s.pos;
        if (drM) {
          let p = [...i.entries].sort((x, y) => (y.v.driftScore || 0) - (x.v.driftScore || 0));
          pVal = p.indexOf(s) + 1;
        } else if (stM) {
          let p = [...i.entries].sort((x, y) => (y.trapTotal || 0) - (x.trapTotal || 0) || y.prog - x.prog);
          pVal = p.indexOf(s) + 1;
        }
        let ps2 = String(pVal);
        if (this.lastPosVal !== null && this.lastPosVal !== pVal && !f && i.state === "run") {
          let cls = pVal < this.lastPosVal ? "gain" : "drop", pl2 = this.k.place;
          pl2.className = "place", pl2.offsetWidth, pl2.className = "place " + cls, this.posFlash = { cls, t: 0.9 }, this.k.posbox.className = "hud-pos " + cls;
        }
        this.lastPosVal = pVal, this.posFlash && (this.posFlash.t -= t, this.posFlash.t <= 0 && (this.posFlash = null, this.k.posbox.className = "hud-pos", this.k.place.className = "place")), this.text("pos", ps2), this.text("ord", ord(pVal).slice(ps2.length)), this.text("posn", f ? "" : elM && s.eliminated ? "ELIMINATED" : `of ${act}`), this.text("clock", fmt(i.state === "run" || i.state === "over" ? s.finished ? s.time : i.clock : 0));
        let curLap = clamp(s.lap + 1, 1, i.laps), isFin = i.track.loop && !elM && i.laps > 1 && curLap === i.laps;
        this.text("laps", elM ? `Lap ${Math.max(1, s.lap + 1)} \xB7 ${act} left` : i.track.loop ? `Lap ${curLap} of ${i.laps}` : `${Math.round(i.progress(s) * 100)}% of route`), this.k.laps.className = "laps" + (isFin ? " final" : ""), this.k.lapbar.hidden = false, this.k.lapfill.style.transform = `scaleX(${clamp01(s.finished ? 1 : i.track.loop ? s.lap < 0 ? 0 : s.s / i.track.length : i.progress(s))})`, this.text("sub", n.sub || "");
        let showSec = i.state === "run" || i.state === "over";
        if (this.k.sectors.hidden = !showSec, showSec) {
          let secLen = (i.track.loop ? i.track.length : i.total) / 3, maxSec = (i.track.loop ? i.laps : 1) * 3;
          if (!this.sec || this.sec.race !== i) {
            let ref = n.targets?.[0] ? n.targets[0] / (Math.max(1, i.laps) * 3) : (i.track.refTime || 90) / 3;
            this.sec = { race: i, tot: 0, cur: 0, startT: 0, ref, best: [1 / 0, 1 / 0, 1 / 0], cols: ["act", "", ""], holdT: 0 };
          }
          let sc2 = this.sec, totSec = Math.min(maxSec, Math.floor(Math.max(0, s.prog) / Math.max(1, secLen)));
          if (sc2.holdT > 0 && (sc2.holdT -= t, sc2.holdT <= 0 && (sc2.cols = ["act", "", ""])), totSec > sc2.tot && sc2.tot < maxSec) {
            if (totSec - sc2.tot === 1) {
              let k = sc2.tot % 3, dt = Math.max(0.1, i.clock - sc2.startT), b = sc2.best[k], col = "";
              b < 1 / 0 ? (col = dt <= b ? "purple" : dt <= b * 1.03 ? "green" : dt <= b * 1.09 ? "yellow" : "red", dt < b && (sc2.best[k] = dt)) : (col = h === "trial" ? dt <= sc2.ref * 0.96 ? "purple" : dt <= sc2.ref ? "green" : dt <= sc2.ref * 1.07 ? "yellow" : "red" : dt <= sc2.ref * 0.95 ? "purple" : dt <= sc2.ref * 1.06 ? "green" : dt <= sc2.ref * 1.15 ? "yellow" : "red", sc2.best[k] = dt), h === "trial" && this.feed(`Sector ${k + 1}`, `${dt - sc2.ref <= 0 ? "-" : "+"}${Math.abs(dt - sc2.ref).toFixed(2)}s`, col === "purple" ? "best" : col === "green" ? "good" : "bad"), sc2.cols[k] = col, k < 2 ? (sc2.cols[k + 1] = "act", sc2.holdT = 0) : sc2.holdT = totSec < maxSec ? 1.8 : 0;
            } else {
              let cur = totSec % 3;
              sc2.cols = [cur === 0 ? "act" : "", cur === 1 ? "act" : "", cur === 2 ? "act" : ""], sc2.holdT = 0;
            }
            sc2.tot = totSec, sc2.cur = totSec % 3, sc2.startT = i.clock;
          }
          let sk = sc2.cols.join("|");
          sk !== this.cache.sectors && (this.cache.sectors = sk, [...this.k.sectors.children].forEach((el2, idx) => el2.className = sc2.cols[idx] || ""));
        }
        if (h === "trial" && !n.over) {
          let gold = n.targets?.[0] || i.track.refTime, silv = n.targets?.[1] || gold * 1.07, pb = save.records[`${n.cfg.track}:${i.laps}`]?.time, refT = pb && pb < gold ? pb : gold, refLbl = pb && pb < gold ? "PB" : "GOLD", frac = clamp01(s.prog / Math.max(1, i.total));
          if (i.state !== "run" || frac < 0.015) this.modeBox({ kicker: `TIME TRIAL \xB7 VS ${refLbl}`, val: fmt(refT), sub: `GOLD ${fmt(gold)}${pb ? ` \xB7 PB ${fmt(pb)}` : ""}`, bar: frac });
          else {
            let dlt = i.clock - refT * frac, st = pb && i.clock <= pb * frac ? "best" : i.clock <= gold * frac ? "gain" : i.clock <= silv * frac ? "warn" : "danger", sIdx = Math.min(3, (this.sec?.cur ?? 0) + 1);
            this.modeBox({ kicker: `TIME TRIAL \xB7 S${sIdx} VS ${refLbl}`, val: `${dlt <= 0 ? "-" : "+"}${Math.abs(dlt).toFixed(2)}s`, sub: `GOLD ${fmt(gold)}${pb ? ` \xB7 PB ${fmt(pb)}` : ""}`, bar: frac, state: st });
          }
        } else if (drM && !n.over) {
          let p = [...i.entries].sort((x, y) => (y.v.driftScore || 0) - (x.v.driftScore || 0)), rk = p.indexOf(s) + 1, banked = Math.round(e.driftScore || 0), chain = Math.round(e.driftChain || 0), lead = Math.round(p[0]?.v.driftScore || 0), sec2 = Math.round(p[1]?.v.driftScore || 0), st = chain > 0 && chain > (save.stats.drift || 0) ? "best" : rk === 1 && banked > 0 ? "gain" : "drift", gapTxt = rk === 1 ? banked > 0 ? `LEADING +${Math.max(0, banked - sec2).toLocaleString("en-US")}` : "CHAIN ANGLES TO SCORE" : `P1 GAP -${Math.max(0, lead - banked).toLocaleString("en-US")}`, sub = chain > 15 ? `+${chain.toLocaleString("en-US")} LIVE \xB7 ${gapTxt}` : gapTxt;
          this.modeBox({ kicker: `DRIFT CHALLENGE \xB7 P${rk} OF ${p.length}`, val: `${banked.toLocaleString("en-US")} PTS`, sub, bar: clamp01(banked / Math.max(lead, 5e3)), state: st });
        }
        this.boardT -= t;
        if (this.boardT <= 0 && !f) {
          this.boardT = 0.2;
          let p = drM ? [...i.entries].sort((x, y) => (y.v.driftScore || 0) - (x.v.driftScore || 0)) : stM ? [...i.entries].sort((x, y) => (y.trapTotal || 0) - (x.trapTotal || 0) || y.prog - x.prog) : i.order, g = p.indexOf(s), mul = this.mph ? 0.621371 : 1, unit = this.mph ? " mph" : " km/h", m = p.map((x, y) => {
            let v = x.driver, M = v && v.focus && v.focus.o === e && !x.finished && !x.eliminated ? THREAT[v.mode] : "", _ = x.eliminated ? "OUT" : drM ? Math.round(x.v.driftScore || 0).toLocaleString("en-US") : stM ? `${Math.round((x.trapTotal || 0) * mul)}${unit}` : x.finished ? fmt(x.time) : x === s ? "" : `${x.prog > s.prog ? "+" : "-"}${(Math.abs(x.prog - s.prog) / Math.max(18, Math.min(x.v.speed, e.speed) || 18)).toFixed(1)}`;
            return `<li class="${x === s ? "me" : ""}${M ? " hot" : ""}${x.eliminated ? " out" : ""}${Math.abs(y - g) < 2 ? " nr" : ""}"><em>${y + 1}</em><i style="background:${x.color || "#fff"}"></i><span>${x.name}</span>${M ? `<u>${M}</u>` : ""}<b>${_}</b></li>`;
          }).join("");
          m !== this.cache.board && (this.cache.board = m, this.k.board.innerHTML = m);
        }
      } else this.k.lapbar.hidden = true, this.k.sectors.hidden = true, this.k.posbox.className = "hud-pos", this.text("clock", n.clockText || ""), this.text("laps", n.lapText || ""), this.k.laps.className = "laps", this.text("sub", n.sub || "");
      let c = n.police, u = c && (c.active || c.state === "busted");
      if (this.cache.heatOn !== u && (this.cache.heatOn = u, this.k.heat.hidden = !u, this.el.classList.toggle("heat-on", !!u)), u) {
        if (this.cache.stars !== c.heat) {
          this.cache.stars = c.heat;
          let pips = "";
          for (let k = 1; k <= 5; k++) pips += `<i class="${k <= c.heat ? "on" : ""}"></i>`;
          this.k.stars.innerHTML = `<span class="heat-lbl">HEAT ${c.heat}</span><span class="heat-pips">${pips}</span>`;
        }
        let d = c.bust > 0.15, p = c.state === "search";
        this.text("cop", c.state === "busted" ? "BUSTED" : d ? "BUSTING \xB7 MOVE" : p ? c.hidden ? "HIDDEN \xB7 COOLING" : "OUT OF SIGHT" : `${c.cops.length} ${c.cops.length === 1 ? "UNIT" : "UNITS"} ACTIVE`), this.k.heat.className = "hud-heat " + (d || c.state === "busted" ? "bust" : p ? c.hidden ? "search hidden-cool" : "search" : ""), this.k.copbar.style.transform = `scaleX(${d ? clamp01(c.bust / 3.4) : p ? clamp01(c.cool / c.coolMax) : 0})`;
      }
      let dEl = this.k.drift, ang = Math.round(Math.abs(e.beta) * 57.3), ch2 = Math.round(e.driftChain || 0), slid = (ch2 > 15 || ang > 11 && e.speed > 11 && e.grounded >= 2) && !e.frozen && n.state === "run" && !n.over;
      if (slid) {
        this.driftFlash = null, dEl.className = "hud-drift on";
        let mul = 1 + Math.min(2, (e.driftTime || 0) * 0.3);
        this.text("dlbl", ang > 32 ? "BIG ANGLE" : "DRIFT"), this.text("dang", `${ang}\xB0`), this.text("dmul", `${mul.toFixed(1)}\xD7`), this.text("dpts", `+${ch2.toLocaleString("en-US")}`), this.k.dfill.style.transform = `scaleX(${clamp01(ang / 48)})`;
      } else if (this.driftFlash) {
        this.driftFlash.t -= t;
        let df2 = this.driftFlash;
        dEl.className = "hud-drift " + (df2.kind === "bank" ? "bank" : "lost"), this.text("dlbl", df2.kind === "bank" ? "DRIFT BANKED" : "DRIFT LOST"), this.text("dang", ""), this.text("dmul", df2.kind === "bank" ? "+N\u2082O" : "WALL"), this.text("dpts", df2.kind === "bank" ? `+${df2.pts.toLocaleString("en-US")}` : "0"), this.k.dfill.style.transform = `scaleX(${df2.kind === "bank" ? 1 : 0})`, df2.t <= 0 && (this.driftFlash = null, dEl.className = "hud-drift");
      } else dEl.className !== "hud-drift" && (dEl.className = "hud-drift");
    }
    draw(t, e) {
      let n = this.k.tach, i = n.getContext("2d"), s = this.s * this.d;
      i.setTransform(s, 0, 0, s, 0, 0), i.clearRect(0, 0, 300, 268);
      let a = e.spec, o = a.redline, l = Math.ceil((o + 600) / 1e3) * 1e3;
      this.rpm = damp(this.rpm, e.rpm, 22, t), this.nos = damp(this.nos, e.nos, 10, t), e.gear !== this.lastGear && (this.lastGear = e.gear, this.gearPop = 1), this.gearPop = Math.max(0, this.gearPop - t * 5.5);
      let m = this.rpm > o * 0.93, rpmPct = clamp01(this.rpm / o), dr2 = clamp01((Math.abs(e.beta) - 0.15) / 0.4) * smoothstep(8, 14, e.speed), ac2 = m ? "#ff2436" : e.nosActive ? "#00e5ff" : dr2 > 0.28 ? "#ff1e8e" : "#e5ff00", ch2 = (x, y3, w, h, c12, c2) => {
        i.beginPath(), i.moveTo(x + c12, y3), i.lineTo(x + w, y3), i.lineTo(x + w, y3 + h - c2), i.lineTo(x + w - c2, y3 + h), i.lineTo(x, y3 + h), i.lineTo(x, y3 + c12), i.closePath();
      };
      i.save(), ch2(12, 24, 280, 230, 14, 14), i.fillStyle = "rgba(9,11,15,.88)", i.fill(), i.clip(), i.strokeStyle = "rgba(255,255,255,.028)", i.lineWidth = 2;
      for (let k = -240; k < 340; k += 8) i.beginPath(), i.moveTo(k, 24), i.lineTo(k + 230, 254), i.stroke();
      i.fillStyle = ac2, i.fillRect(288, 24, 4, 230), i.fillStyle = "#00e5ff", i.fillRect(12, 251, 116, 3), i.fillStyle = "#e5ff00", i.fillRect(128, 251, 92, 3), i.fillStyle = "#ff1e8e", i.fillRect(220, 251, 72, 3), i.restore(), ch2(12, 24, 280, 230, 14, 14), i.strokeStyle = "rgba(241,244,248,.18)", i.lineWidth = 1, i.stroke();
      let flashOn = Math.floor(performance.now() / 70) % 2 === 0;
      for (let E = 0; E < 5; E++) {
        let th2 = 0.74 + E * 0.05, on2 = rpmPct >= th2 && (!m || flashOn || E < 3), lx2 = 28 + E * 24, ly2 = 36;
        i.fillStyle = on2 ? E >= 4 ? "#ff2436" : E >= 3 ? "#ff1e8e" : E >= 2 ? "#e5ff00" : "#00e87b" : "rgba(241,244,248,.12)", i.beginPath(), i.moveTo(lx2 + 3, ly2), i.lineTo(lx2 + 21, ly2), i.lineTo(lx2 + 18, ly2 + 6), i.lineTo(lx2, ly2 + 6), i.closePath(), i.fill();
      }
      i.textAlign = "right", i.textBaseline = "middle", i.font = '700 13px "Barlow Condensed", sans-serif', i.fillStyle = m ? "#ff2436" : "rgba(148,160,178,.9)", i.fillText(`${(this.rpm / 1e3).toFixed(1)}K RPM`, 278, 39);
      let segs = 24, lit = Math.round(clamp01(this.rpm / l) * segs), redIdx = Math.floor(o * 0.94 / l * segs);
      for (let E = 0; E < segs; E++) {
        let sf2 = E / (segs - 1), sx2 = 26 + E * 10.5, sh2 = 11 + sf2 * 18, sy2 = 86 - sh2, isRed = E >= redIdx, on2 = E < lit;
        i.fillStyle = on2 ? isRed ? "#ff2436" : sf2 > 0.76 ? "#ff1e8e" : sf2 > 0.52 ? "#e5ff00" : "#00e5ff" : isRed ? "rgba(255,36,54,.24)" : "rgba(241,244,248,.11)", i.beginPath(), i.moveTo(sx2 + 2.5, sy2), i.lineTo(sx2 + 9.5, sy2), i.lineTo(sx2 + 7, 86), i.lineTo(sx2, 86), i.closePath(), i.fill();
      }
      i.fillStyle = "rgba(241,244,248,.12)", i.fillRect(26, 90, 252, 1), ch2(26, 102, 68, 84, 8, 8), i.fillStyle = "rgba(241,244,248,.05)", i.fill(), i.strokeStyle = ac2, i.lineWidth = 1.5, i.stroke(), i.textAlign = "center", i.font = '700 11px "Barlow Condensed", sans-serif', i.fillStyle = "rgba(148,160,178,.9)", i.fillText("GEAR", 60, 114);
      let v = e.gear < 0 ? "R" : e.frozen ? "N" : String(e.gear);
      i.save(), i.translate(60, 152), i.scale(1 + this.gearPop * 0.2, 1 + this.gearPop * 0.2), i.fillStyle = ac2, i.font = 'italic 700 58px "Barlow Condensed", sans-serif', i.fillText(v, 0, 0), i.restore();
      let y = Math.round(Math.abs(e.vLong) * (this.mph ? 2.23694 : 3.6));
      i.textAlign = "right", i.textBaseline = "alphabetic", i.fillStyle = e.nosActive ? "#7cf3ff" : "#f1f4f8", i.font = 'italic 700 90px "Barlow Condensed", sans-serif', i.fillText(y, 278, 168), i.font = '700 14px "Barlow Condensed", sans-serif', i.fillStyle = e.nosActive ? "#00e5ff" : "rgba(148,160,178,.92)", i.fillText(this.mph ? "MPH" : "KM/H", 278, 185);
      if (e.draft > 0.28) {
        let da2 = clamp01(e.draft);
        i.save(), i.fillStyle = `rgba(0,232,123,${da2 * 0.92})`, i.beginPath(), i.moveTo(106, 171), i.lineTo(180, 171), i.lineTo(175, 187), i.lineTo(101, 187), i.closePath(), i.fill(), i.textAlign = "center", i.textBaseline = "middle", i.fillStyle = "#090b0f", i.font = '700 11px "Barlow Condensed", sans-serif', i.fillText("SLIPSTREAM", 140, 179), i.restore();
      }
      i.fillStyle = "rgba(241,244,248,.12)", i.fillRect(26, 198, 252, 1), i.textBaseline = "middle", i.textAlign = "left", i.font = '700 12px "Barlow Condensed", sans-serif', i.fillStyle = e.nosActive ? "#00e5ff" : "rgba(148,160,178,.95)", i.fillText(e.nosActive ? "BOOST ENGAGED" : "N\u2082O NITROUS", 26, 212), i.textAlign = "right", i.fillStyle = e.nosActive ? "#f1f4f8" : "#00e5ff", i.fillText(`${Math.round(this.nos * 100)}%`, 278, 212);
      let nSeg = 14, nLit = Math.round(clamp01(this.nos) * nSeg);
      for (let E = 0; E < nSeg; E++) {
        let nx2 = 26 + E * 18.1, on2 = E < nLit;
        i.fillStyle = on2 ? e.nosActive ? "#ffffff" : "#00e5ff" : "rgba(241,244,248,.10)", i.beginPath(), i.moveTo(nx2 + 3, 223), i.lineTo(nx2 + 16, 223), i.lineTo(nx2 + 13, 235), i.lineTo(nx2, 235), i.closePath(), i.fill();
      }
    }
    map(t, e) {
      let n = this.k.map, i = n.getContext("2d"), s = this.s * this.d, a = 218, o = lerp(0.56, 0.34, clamp01(t.speed / 75));
      this.zoom = damp(this.zoom || o, o, 2, 0.016);
      let l = this.zoom, h = Math.atan2(t.fz, t.fx), c = a / 2, u = a * 0.62, oct = (m, k) => {
        i.beginPath(), i.moveTo(m + k, m), i.lineTo(a - m - k, m), i.lineTo(a - m, m + k), i.lineTo(a - m, a - m - k), i.lineTo(a - m - k, a - m), i.lineTo(m + k, a - m), i.lineTo(m, a - m - k), i.lineTo(m, m + k), i.closePath();
      };
      i.setTransform(s, 0, 0, s, 0, 0), i.clearRect(0, 0, a, a), i.save(), oct(4, 16), i.fillStyle = "rgba(9,11,15,.88)", i.fill(), i.clip(), i.translate(c, u), i.rotate(-h - Math.PI / 2), i.scale(l, l), i.translate(-t.px, -t.pz), i.globalAlpha = 0.96, i.drawImage(this.mapC, this.mx, this.mz, this.mapC.width / this.mapS, this.mapC.height / this.mapS), i.globalAlpha = 1;
      let f = e.race && e.race.track;
      if (f) {
        if (this.pathT !== f) {
          this.pathT = f;
          let x = this.path = new Path2D();
          for (let y = 0; y < f.N; y += 2) y ? x.lineTo(f.x[y], f.z[y]) : x.moveTo(f.x[y], f.z[y]);
          f.loop && x.closePath();
        }
        i.lineJoin = "miter", i.strokeStyle = "rgba(9,11,15,.92)", i.lineWidth = 13, i.stroke(this.path), i.strokeStyle = "#00e5ff", i.lineWidth = 7.5, i.stroke(this.path);
        let g = f.x[0], m = f.z[0];
        i.save(), i.translate(g, m), i.rotate(Math.PI / 4), i.fillStyle = "#e5ff00", i.strokeStyle = "#090b0f", i.lineWidth = 3, i.fillRect(-8, -8, 16, 16), i.strokeRect(-8, -8, 16, 16), i.restore();
      }
      for (let g of e.markers || []) {
        let r = 5.5 / l;
        i.save(), i.translate(g.x, g.z), i.rotate(Math.PI / 4), i.fillStyle = "#e5ff00", i.fillRect(-r, -r, r * 2, r * 2), i.restore();
      }
      if (e.mapTarget) {
        let mt = e.mapTarget, pl2 = 0.75 + 0.25 * Math.sin(performance.now() * 9e-3), tc2 = mt.color || "#00e87b", r12 = 8 + pl2 * 4, r2 = 4.5;
        i.save(), i.translate(mt.x, mt.z), i.scale(1 / l, 1 / l), i.rotate(Math.PI / 4), i.strokeStyle = tc2, i.lineWidth = 2.2, i.strokeRect(-r12, -r12, r12 * 2, r12 * 2), i.fillStyle = tc2, i.fillRect(-r2, -r2, r2 * 2, r2 * 2), i.restore();
      }
      let d = (g, m, x, y, al2 = 1) => {
        i.save(), i.globalAlpha = al2, i.translate(g.px, g.pz), i.scale(1 / l, 1 / l), i.fillStyle = m, i.strokeStyle = "rgba(9,11,15,.88)", i.lineWidth = 1.6, y ? (i.rotate(Math.atan2(g.fz, g.fx)), i.beginPath(), i.moveTo(x * 1.6, 0), i.lineTo(-x, x * 0.95), i.lineTo(-x * 0.45, 0), i.lineTo(-x, -x * 0.95), i.closePath()) : (i.rotate(Math.PI / 4), i.beginPath(), i.rect(-x * 0.85, -x * 0.85, x * 1.7, x * 1.7)), i.fill(), i.stroke(), i.restore();
      }, p = Math.floor(performance.now() / 150) % 2;
      if (e.police) for (let g of e.police.cops) g.dead || d(g.car, p ? "#ff2436" : "#00e5ff", 5.4);
      if (e.traffic) for (let g of e.traffic.cars) g.type === "cruiser" && d(g, "#6ca6d9", 4.2);
      if (e.race) for (let g of e.race.entries) g.v !== t && d(g.v, g.eliminated ? "#555" : g.color || "#f1f4f8", 5.2, true, g.eliminated ? 0.35 : 1);
      d(t, "#e5ff00", 7.2, true), i.restore(), oct(5, 16), i.strokeStyle = "rgba(241,244,248,.38)", i.lineWidth = 1.5, i.stroke(), i.strokeStyle = "#00e5ff", i.lineWidth = 2.5, i.beginPath(), i.moveTo(21, 5), i.lineTo(5, 21), i.lineTo(5, 44), i.moveTo(a - 21, a - 5), i.lineTo(a - 5, a - 21), i.lineTo(a - 5, a - 44), i.stroke(), i.fillStyle = "#e5ff00", i.beginPath(), i.moveTo(c, 2), i.lineTo(c + 5, 8), i.lineTo(c - 5, 8), i.closePath(), i.fill();
    }
  }
export { ord };
