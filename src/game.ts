export const game = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<meta name="theme-color" content="#141422" />
<title>Color Cascade</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #141422; overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
  #game { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
  #game canvas { display: block; }
  .err { color: #efeaff; font-family: Verdana, sans-serif; text-align: center; padding-top: 38vh; font-size: 16px; line-height: 1.7; }
</style>
</head>
<body>
<div id="game"></div>
<script src="https://cdn.jsdelivr.net/npm/phaser@3.80.1/dist/phaser.min.js"></script>
<script>
"use strict";
/* ============================================================
   COLOR CASCADE - tap a color to flood the board from the
   top-left corner. Turn the whole grid one color before the
   moves run out. The move limit is always beatable.
   ============================================================ */
(function () {

  var W = 450, H = 800;
  var FONT = '"Arial Rounded MT Bold","Segoe UI",Verdana,Arial,sans-serif';
  var LS_KEY = 'colorcascade_best';

  var CFG = {
    n: 12, cell: 30,
    colors: [0xef476f, 0xffd166, 0x06d6a0, 0x4cc9f0, 0x9d6bff, 0xff9770],
    slack: 5
  };
  var GX0 = (W - CFG.n * CFG.cell) / 2, GY0 = 168;

  function loadBest() {
    try { var v = parseInt(localStorage.getItem(LS_KEY) || '0', 10); return (Number.isFinite(v) && v > 0) ? v : 0; }
    catch (e) { return 0; }
  }
  function saveBest(v) { try { localStorage.setItem(LS_KEY, String(v)); } catch (e) {} }

  var SFX = function () { this.ctx = null; };
  SFX.prototype.unlock = function () {
    try {
      if (!this.ctx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) this.ctx = new AC(); }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(function () {});
    } catch (e) { this.ctx = null; }
  };
  SFX.prototype.ok = function () { return this.ctx && this.ctx.state === 'running'; };
  SFX.prototype.tone = function (f, d, type, v, slide, delay) {
    if (!this.ok()) return;
    var t0 = this.ctx.currentTime + (delay || 0);
    var o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t0 + d);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v || 0.22, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t0); o.stop(t0 + d + 0.05);
  };
  SFX.prototype.click = function () { this.tone(700, 0.05, 'sine', 0.16); };
  SFX.prototype.flood = function (i) { this.tone(300 + i * 55, 0.14, 'triangle', 0.2, 420 + i * 55); };
  SFX.prototype.same = function () { this.tone(200, 0.1, 'sine', 0.1, 160); };
  SFX.prototype.win = function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { this.tone(f, 0.22, 'triangle', 0.22, null, i * 0.11); }, this); };
  SFX.prototype.over = function () { this.tone(392, 0.2, 'sine', 0.26); this.tone(311, 0.24, 'sine', 0.26, null, 0.16); this.tone(233, 0.4, 'sine', 0.26, null, 0.32); };

  function makeTextures(scene) {
    var g1 = scene.add.graphics();
    g1.fillStyle(0xffffff, 1); g1.fillCircle(12, 12, 11);
    g1.generateTexture('p_circle', 24, 24); g1.destroy();
    var g2 = scene.add.graphics();
    g2.fillStyle(0xffffff, 1); g2.fillRoundedRect(0, 0, 14, 14, 4);
    g2.generateTexture('p_sq', 14, 14); g2.destroy();
  }

  function makeBg(scene, grad, blobs) {
    var tex = scene.textures.createCanvas('bg', W, H);
    var ctx = tex.getContext();
    var grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, grad[0]); grd.addColorStop(0.55, grad[1]); grd.addColorStop(1, grad[2]);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    tex.refresh();
    scene.add.image(0, 0, 'bg').setOrigin(0, 0).setDepth(-100);
    scene.rebuildAmbient = function () {
      if (scene.bgC) scene.bgC.destroy(true);
      scene.bgC = scene.add.container(0, 0).setDepth(-90);
      for (var i = 0; i < blobs.length; i++) {
        var b = blobs[i];
        var img = scene.add.image(b[0], b[1], 'p_circle').setScale(b[2]).setAlpha(b[3]).setTint(b[4]);
        scene.bgC.add(img);
        scene.tweens.add({ targets: img, x: b[0] + 40, y: b[1] - 36, duration: b[5], yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      }
    };
    scene.rebuildAmbient();
  }

  var ColorCascade = new Phaser.Class({
    Extends: Phaser.Scene,
    initialize: function ColorCascade() { Phaser.Scene.call(this, { key: 'game' }); },

    create: function () {
      makeTextures(this);
      makeBg(this, ['#1e1e33', '#141422', '#0b0b14'],
        [[90, 140, 15, 0.045, 0x9d6bff, 5600], [370, 600, 18, 0.04, 0x4cc9f0, 6600]]);
      this.sfx = new SFX();
      this.best = loadBest();   // fewest moves used in a win
      this.menuC = null; this.overC = null; this.playC = null;
      this.MENU_WORDS = ['COLOR', 'CASCADE'];
      this.state = 'menu';
      this.buildHud();
      this.showMenu();
      this.input.on('pointerdown', this.onDown, this);
      // hidden-boot defense: some panes boot the scene while hidden so the
      // loop callback and sys.sceneUpdate stay NOOPs; drive update via the
      // UPDATE event instead so the game can never freeze on a dark canvas
      var self = this;
      this.sys.events.on('update', function (t, d) { self.update(t, d); });
      this.time.delayedCall(1, function () { self.sys.sceneUpdate = function () {}; });
    },

    buildHud: function () {
      this.scoreTxt = this.add.text(W / 2, 58, '', { fontFamily: FONT, fontSize: '44px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5).setDepth(100).setVisible(false);
      this.scoreTxt.setShadow(0, 3, 'rgba(0,0,0,0.35)', 6, true, true);
      this.subTxt = this.add.text(W / 2, 106, '', { fontFamily: FONT, fontSize: '17px', fontStyle: 'bold', color: '#9a9ad0' }).setOrigin(0.5).setDepth(100).setVisible(false);
      this.pctTxt = this.add.text(W / 2, 580, '', { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#d0d0ff' }).setOrigin(0.5).setDepth(100).setVisible(false);
    },

    burst: function (x, y, tint, count) {
      var em = this.add.particles(0, 0, 'p_circle', {
        speed: { min: 50, max: 210 }, angle: { min: 0, max: 360 },
        lifespan: { min: 300, max: 560 }, scale: { start: 0.8, end: 0 }, tint: tint, emitting: false
      }).setDepth(140);
      em.explode(count || 12, x, y);
      this.time.delayedCall(800, function () { em.destroy(); });
    },

    showMenu: function () {
      this.clearAll();
      this.state = 'menu';
      this.scoreTxt.setVisible(false); this.subTxt.setVisible(false); this.pctTxt.setVisible(false);
      var c = this.add.container(0, 0).setDepth(60);
      this.menuC = c;
      var words = this.MENU_WORDS, li = 0;
      var words2 = [this.MENU_WORDS[0], this.MENU_WORDS[1]];
      for (var r = 0; r < words2.length; r++) {
        var n = words2[r].length, gap = 7;
        var size = n > 8 ? 38 : Math.min(52, Math.floor((W - 60 - (n - 1) * gap) / n));
        var total = n * size + (n - 1) * gap;
        var x0 = W / 2 - total / 2 + size / 2;
        var yy = 250 + r * (size + 14) - (words2.length - 1) * (size + 14) / 2;
        for (var i = 0; i < n; i++) {
          li++;
          var col = CFG.colors[(li - 1) % CFG.colors.length];
          var g = this.add.graphics();
          g.fillStyle(col, 1);
          g.fillRoundedRect(-size / 2, -size / 2, size, size, Math.min(12, size * 0.2));
          g.fillStyle(0xffffff, 0.25);
          g.fillRoundedRect(-size / 2 + 3, -size / 2 + 3, size - 6, size * 0.3, 6);
          g.lineStyle(2, 0x000000, 0.25);
          g.strokeRoundedRect(-size / 2 + 1, -size / 2 + 1, size - 2, size - 2, Math.min(12, size * 0.2));
          g.setPosition(x0 + i * (size + gap), yy).setScale(0);
          var t = this.add.text(x0 + i * (size + gap), yy, words2[r][i], { fontFamily: FONT, fontSize: Math.floor(size * 0.56) + 'px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5).setAlpha(0);
          t.setShadow(0, 3, 'rgba(0,0,0,0.45)', 6, true, true);
          c.add([g, t]);
          this.tweens.add({ targets: g, scale: { from: 0, to: 1 }, duration: 420, delay: 120 + li * 55, ease: 'Back.Out' });
          this.tweens.add({ targets: t, alpha: { from: 0, to: 1 }, duration: 300, delay: 180 + li * 55 });
          this.tweens.add({ targets: [g, t], y: yy - 8, duration: 1000, delay: 1250 + li * 40, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
        }
      }
      var tag1 = this.add.text(W / 2, 420, 'Flood the grid from the top-left corner', { fontFamily: FONT, fontSize: '17px', fontStyle: 'bold', color: '#d0d0ff' }).setOrigin(0.5).setAlpha(0);
      var tag2 = this.add.text(W / 2, 444, 'One color before the moves run out', { fontFamily: FONT, fontSize: '13px', color: '#8a8ac0' }).setOrigin(0.5).setAlpha(0);
      c.add([tag1, tag2]);
      this.tweens.add({ targets: [tag1, tag2], alpha: { from: 0, to: 1 }, duration: 400, delay: 800 });
      if (this.best > 0) {
        var chip = this.add.graphics();
        chip.fillStyle(0xffffff, 0.1); chip.fillRoundedRect(-110, -21, 220, 42, 21);
        chip.lineStyle(1.5, 0xffffff, 0.22); chip.strokeRoundedRect(-110, -21, 220, 42, 21);
        chip.setPosition(W / 2, 492);
        var bt = this.add.text(W / 2, 492, 'BEST WIN MOVES  ' + this.best, { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: '#ffd166' }).setOrigin(0.5);
        c.add([chip, bt]);
      }
      var tp = this.add.text(W / 2, 562, 'TAP TO PLAY', { fontFamily: FONT, fontSize: '30px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5).setAlpha(0);
      tp.setShadow(0, 3, 'rgba(0,0,0,0.4)', 6, true, true);
      c.add(tp);
      this.tweens.add({ targets: tp, alpha: { from: 0, to: 1 }, duration: 300, delay: 650 });
      this.tweens.add({ targets: tp, scale: 1.07, duration: 620, yoyo: true, repeat: -1, ease: 'Sine.inOut', delay: 950 });
    },

    clearAll: function () {
      if (this.menuC) { this.menuC.destroy(true); this.menuC = null; }
      if (this.overC) { this.overC.destroy(true); this.overC = null; }
      if (this.playC) { this.playC.destroy(true); this.playC = null; }
      this.tweens.killAll();
      this.time.removeAllEvents();
      this.rebuildAmbient();
    },

    /* greedy solver used to size the move limit (always beatable) */
    greedyLen: function (grid) {
      var g = grid.map(function (row) { return row.slice(); });
      var moves = 0;
      while (!this.uniform(g) && moves < 250) {
        var adj = {};
        var seen = this.regionOf(g, 0, 0);
        var seenKey = {};
        seen.forEach(function (cell) { seenKey[cell[0] + ',' + cell[1]] = 1; });
        seen.forEach(function (cell) {
          var r = cell[0], c = cell[1];
          var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
          for (var d = 0; d < 4; d++) {
            var nr = r + dirs[d][0], nc = c + dirs[d][1];
            if (nr < 0 || nr >= CFG.n || nc < 0 || nc >= CFG.n) continue;
            if (!seenKey[nr + ',' + nc]) adj[g[nr][nc]] = 1;
          }
        });
        var keys = Object.keys(adj);
        if (!keys.length) break;
        var bestColor = -1, bestSize = -1;
        for (var k = 0; k < keys.length; k++) {
          var cand = parseInt(keys[k], 10);
          var test = g.map(function (row) { return row.slice(); });
          seen.forEach(function (cell) { test[cell[0]][cell[1]] = cand; });
          var size = this.regionOf(test, 0, 0).length;
          if (size > bestSize) { bestSize = size; bestColor = cand; }
        }
        var seen2 = this.regionOf(g, 0, 0);
        seen2.forEach(function (cell) { g[cell[0]][cell[1]] = bestColor; });
        moves++;
      }
      return moves;
      function seenSet(list, r, c) {
        for (var i = 0; i < list.length; i++) if (list[i][0] === r && list[i][1] === c) return true;
        return false;
      }
    },

    uniform: function (g) {
      var v0 = g[0][0];
      for (var r = 0; r < CFG.n; r++) for (var c = 0; c < CFG.n; c++) if (g[r][c] !== v0) return false;
      return true;
    },

    regionOf: function (g, r0, c0) {
      var col = g[r0][c0];
      var seen = [], out = [], stack = [[r0, c0]];
      for (var rr = 0; rr < CFG.n; rr++) { seen.push([]); for (var cc = 0; cc < CFG.n; cc++) seen[rr].push(false); }
      seen[r0][c0] = true;
      while (stack.length) {
        var cur = stack.pop();
        out.push(cur);
        var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        for (var d = 0; d < 4; d++) {
          var nr = cur[0] + dirs[d][0], nc = cur[1] + dirs[d][1];
          if (nr < 0 || nr >= CFG.n || nc < 0 || nc >= CFG.n) continue;
          if (seen[nr][nc] || g[nr][nc] !== col) continue;
          seen[nr][nc] = true;
          stack.push([nr, nc]);
        }
      }
      return out;
    },

    startGame: function () {
      this.clearAll();
      this.state = 'play';
      this.playC = this.add.container(0, 0).setDepth(5);
      this.data = [];
      for (var r = 0; r < CFG.n; r++) {
        var row = [];
        for (var c = 0; c < CFG.n; c++) row.push(Phaser.Math.Between(0, CFG.colors.length - 1));
        this.data.push(row);
      }
      var need = this.greedyLen(this.data);
      this.limit = need + CFG.slack;
      this.moves = 0;
      this.boardG = this.add.graphics().setDepth(10);
      this.playC.add(this.boardG);
      this.buildButtons();
      this.drawBoard();
      this.scoreTxt.setVisible(true); this.subTxt.setVisible(true); this.pctTxt.setVisible(true);
      this.updateHud();
      this.sfx.tone(440, 0.12, 'triangle', 0.22, 660);
    },

    buildButtons: function () {
      var self = this;
      this.btns = [];
      var total = CFG.colors.length * 68;
      for (var i = 0; i < CFG.colors.length; i++) {
        var x = W / 2 - total / 2 + 34 + i * 68;
        var g = this.add.graphics();
        // draw relative to (0,0) — the container provides the (x, 640) offset
        g.fillStyle(0x000000, 0.3); g.fillCircle(1, 2, 29);
        g.fillStyle(CFG.colors[i], 1); g.fillCircle(0, 0, 28);
        g.fillStyle(0xffffff, 0.3); g.fillCircle(-8, -8, 10);
        g.lineStyle(3, 0xffffff, 0.5); g.strokeCircle(0, 0, 28);
        var cont = this.add.container(x, 640);
        cont.add(g);
        cont.setInteractive(new Phaser.Geom.Circle(0, 0, 30), Phaser.Geom.Circle.Contains);
        cont.on('pointerdown', function () { self.sfx.unlock(); });
        (function (ci) {
          cont.on('pointerdown', function () { self.pickColor(ci); });
        })(i);
        this.playC.add(cont);
        this.btns.push(cont);
      }
    },

    pickColor: function (ci) {
      if (this.state !== 'play') return;
      if (this.data[0][0] === ci) { this.sfx.same(); return; }
      var region = this.regionOf(this.data, 0, 0);
      region.forEach(function (cell) { this.data[cell[0]][cell[1]] = ci; }, this);
      this.moves++;
      this.sfx.flood(ci);
      var newRegion = this.regionOf(this.data, 0, 0);
      newRegion.forEach(function (cell) {
        var x = GX0 + cell[1] * CFG.cell + CFG.cell / 2, y = GY0 + cell[0] * CFG.cell + CFG.cell / 2;
        if (Math.random() < 0.12) this.burst(x, y, CFG.colors[ci], 3);
      }, this);
      this.drawBoard();
      this.updateHud();
      if (this.uniform(this.data)) { this.winGame(); return; }
      if (this.moves >= this.limit) this.loseGame();
    },

    drawBoard: function () {
      var g = this.boardG;
      g.clear();
      g.fillStyle(0x141422, 0.9);
      g.fillRoundedRect(GX0 - 8, GY0 - 8, CFG.n * CFG.cell + 16, CFG.n * CFG.cell + 16, 14);
      g.lineStyle(3, 0x3a3a5c, 1);
      g.strokeRoundedRect(GX0 - 8, GY0 - 8, CFG.n * CFG.cell + 16, CFG.n * CFG.cell + 16, 14);
      var region = this.regionOf(this.data, 0, 0);
      var regionKey = {};
      region.forEach(function (cell) { regionKey[cell[0] + ',' + cell[1]] = 1; });
      for (var r = 0; r < CFG.n; r++) for (var c = 0; c < CFG.n; c++) {
        var x = GX0 + c * CFG.cell, y = GY0 + r * CFG.cell;
        var col = CFG.colors[this.data[r][c]];
        g.fillStyle(col, 1);
        g.fillRoundedRect(x + 1.5, y + 1.5, CFG.cell - 3, CFG.cell - 3, 6);
        if (regionKey[r + ',' + c]) {
          g.fillStyle(0xffffff, 0.28);
          g.fillRoundedRect(x + 1.5, y + 1.5, CFG.cell - 3, 7, 3);
        }
      }
    },

    updateHud: function () {
      var region = this.regionOf(this.data, 0, 0);
      this.scoreTxt.setText('MOVES ' + this.moves + ' / ' + this.limit);
      this.subTxt.setText('Flood from the corner - one color wins');
      var pct = Math.round(region.length / (CFG.n * CFG.n) * 100);
      this.pctTxt.setText('FLOODED  ' + pct + '%');
    },

    onDown: function (p) {
      this.sfx.unlock();
      if (this.state === 'menu') { this.startGame(); return; }
    },

    winGame: function () {
      var self = this;
      this.state = 'won';
      if (this.best === 0 || this.moves < this.best) { this.best = this.moves; saveBest(this.best); }
      this.sfx.win();
      this.burst(GX0 + CFG.n * CFG.cell / 2, GY0 + CFG.n * CFG.cell / 2, [0xffd166, 0xffffff, 0x4cc9f0], 26);
      this.time.delayedCall(500, function () {
        self.showModal(true, 'CASCADE COMPLETE!', [
          { label: 'MOVES USED', value: self.moves + ' of ' + self.limit, big: true },
          { label: 'BEST WIN MOVES', value: String(self.best) }
        ]);
      });
    },

    loseGame: function () {
      var self = this;
      this.state = 'over';
      this.sfx.over();
      this.time.delayedCall(300, function () {
        self.showModal(false, 'OUT OF MOVES', [
          { label: 'FLOODED', value: Math.round(self.regionOf(self.data, 0, 0).length / (CFG.n * CFG.n) * 100) + '%', big: true },
          { label: 'BEST WIN MOVES', value: self.best > 0 ? String(self.best) : '-' }
        ]);
      });
    },

    showModal: function (win, headline, rows) {
      var self = this;
      this.state = 'over';
      var c = this.add.container(0, 0).setDepth(300);
      this.overC = c;
      var overlay = this.add.rectangle(W / 2, H / 2, W, H, 0x05071c, 0.62).setAlpha(0);
      c.add(overlay);
      this.tweens.add({ targets: overlay, alpha: { from: 0, to: 1 }, duration: 260 });
      var pw = 332, ph = 440, py = 380;
      var pc = this.add.container(W / 2, py).setAlpha(0).setScale(0.82);
      c.add(pc);
      var panelG = this.add.graphics();
      panelG.fillStyle(0x181830, 0.97);
      panelG.fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 26);
      panelG.lineStyle(2, 0x3a3a5c, 0.9);
      panelG.strokeRoundedRect(-pw / 2 + 1, -ph / 2 + 1, pw - 2, ph - 2, 26);
      panelG.fillStyle(0xffffff, 0.05);
      panelG.fillRoundedRect(-pw / 2 + 12, -ph / 2 + 12, pw - 24, 64, 16);
      pc.add(panelG);
      var hl = this.add.text(0, -172, headline, { fontFamily: FONT, fontSize: '30px', fontStyle: 'bold', color: win ? '#ffd166' : '#ffffff' }).setOrigin(0.5);
      hl.setShadow(0, 3, 'rgba(0,0,0,0.4)', 6, true, true);
      pc.add(hl);
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i], yL = -118 + i * 76;
        var lab = this.add.text(0, yL, row.label, { fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#8a8ac0' }).setOrigin(0.5).setAlpha(0.9);
        var val = this.add.text(0, yL + 34, row.value, { fontFamily: FONT, fontSize: row.big ? '36px' : '24px', fontStyle: 'bold', color: row.big ? (win ? '#ffe08a' : '#ffffff') : '#d0d0ff' }).setOrigin(0.5);
        pc.add([lab, val]);
      }
      var retry = this.makeButton(0, 124, 252, 58, win ? 'PLAY AGAIN' : 'RETRY', 1, function () {
        self.overC.destroy(true); self.overC = null; self.startGame();
      });
      var menu = this.makeButton(0, 196, 252, 44, 'MENU', 0, function () {
        self.overC.destroy(true); self.overC = null; self.showMenu();
      });
      pc.add([retry, menu]);
      var sfFix = function (obj) { if (obj.setScrollFactor) obj.setScrollFactor(0); if (obj.list) for (var i = 0; i < obj.list.length; i++) sfFix(obj.list[i]); };
      sfFix(c);
      this.tweens.add({ targets: pc, alpha: { from: 0, to: 1 }, scale: { from: 0.82, to: 1 }, duration: 320, ease: 'Back.Out' });
      if (win) this.confetti();
    },

    makeButton: function (x, y, w, h, label, kind, cb) {
      var c = this.add.container(x, y);
      var g = this.add.graphics();
      var main = kind === 1;
      var base = main ? 0x9d6bff : 0x2a2a4a;
      var dark = main ? 0x7d4fd9 : 0x1c1c30;
      var draw = function (down) {
        g.clear();
        g.fillStyle(0x000000, 0.28);
        g.fillRoundedRect(-w / 2, -h / 2 + 4, w, h, h / 2);
        g.fillStyle(down ? dark : base, 1);
        g.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
        g.fillStyle(0xffffff, down ? 0.1 : 0.18);
        g.fillRoundedRect(-w / 2 + 4, -h / 2 + 3, w - 8, h * 0.42, h * 0.2);
        g.lineStyle(2, main ? 0xd6bfff : 0x3a3a5c, 0.9);
        g.strokeRoundedRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, h / 2);
      };
      draw(false);
      var t = this.add.text(0, 1, label, { fontFamily: FONT, fontSize: (h >= 52 ? '22px' : '19px'), fontStyle: 'bold', color: main ? '#2b0a5c' : '#d0d0ff' }).setOrigin(0.5);
      t.setShadow(0, 2, 'rgba(0,0,0,0.25)', 4, true, true);
      c.add([g, t]);
      c.setInteractive(new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h), Phaser.Geom.Rectangle.Contains);
      c.on('pointerdown', function () { draw(true); c.setScale(0.95); this.sfx.unlock(); this.sfx.click(); }, this);
      c.on('pointerout', function () { draw(false); c.setScale(1); });
      c.on('pointerup', function () { draw(false); c.setScale(1); cb(); });
      return c;
    },

    confetti: function () {
      var em = this.add.particles(0, 0, 'p_sq', {
        speed: { min: 130, max: 360 }, angle: { min: 205, max: 335 }, gravityY: 520,
        lifespan: { min: 900, max: 1700 }, scale: { start: 1, end: 0.15 }, rotate: { start: 0, end: 360 },
        tint: [0xffd166, 0xef476f, 0x06d6a0, 0x4cc9f0, 0xff9770, 0xffffff], emitting: false
      }).setDepth(330);
      em.explode(24, W * 0.3, 240);
      em.explode(24, W * 0.7, 240);
      this.time.delayedCall(2000, function () { em.destroy(); });
    }
  });

  if (window.Phaser) {
    var game = new Phaser.Game({
      type: Phaser.AUTO, parent: 'game', width: W, height: H,
      backgroundColor: '#141422', banner: false, audio: { noAudio: true },
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      render: { antialias: true },
      scene: [ColorCascade]
    });
    window.G = { get scene() { return game.scene.getScene('game'); } };
  } else {
    document.getElementById('game').innerHTML = '<div class="err">Needs internet: Phaser CDN could not be loaded.<br>Please reconnect and refresh the page.</div>';
  }

})();
</script>
</body>
</html>

`;
