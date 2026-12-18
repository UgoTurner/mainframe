// Screenshots of fixed scenes, for checking the look: node scripts/shots.mjs [scene…] (no argument: every scene).
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = fileURLToPath(new URL('../e2e-shots/', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
// The software renderer draws about one frame a second at high quality.
const TIMEOUT_MS = 120_000;
const SETTINGS = JSON.stringify({ quality: 'high', volume: 0, tips: false });
const GALLERY_FRAMES = 10;
const BASE_FRAMES = 30;
const ROBOTS = ['worker', 'soldier', 'saboteur', 'heavy'];
const ROBOT_ROW = { x: -4, y: 7, step: 3 };
const BATTLE = {
  give: 1000, soldiers: 6, pillards: 20, tireurs: 6, distance: 15, runTicks: 80,
  turrets: [[-3, -5], [2, -5], [-3, 4], [2, 4]],
};
const ZOOM_OUT_NOTCHES = 12;
const STORM_FAR = 1000;
const FOG_DISTANCE = 30;
const FOG_WAIT_MS = 2500;

// Screen corners of a box drawn over the base, to select the starting workers.
const SELECT_BOX = { from: [240, 160], to: [1040, 640] };

const afterFrames = (n) => new Promise((resolve) => {
  let left = n;
  const tick = () => (--left <= 0 ? resolve(true) : requestAnimationFrame(tick));
  requestAnimationFrame(tick);
});

async function setUpBattle(page) {
    await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
    // Defenders around the socket, raiders coming from the map centre side.
    await page.evaluate((b) => {
      const { client, camera } = window.__mainframe;
      const owner = client.playerId;
      const me = client.latest.players[owner];
      const socket = client.latest.entities.find((e) => e.id === me.socketId);
      const sx = socket.x + 0.5, sy = socket.y + 0.5;
      const half = client.map.size / 2, len = Math.hypot(half - sx, half - sy) || 1;
      const dx = (half - sx) / len, dy = (half - sy) / len;
      const spawn = (kind, o, x, y) => client.send({ type: 'debug', action: { type: 'spawn', kind, owner: o, x, y } });
      client.send({ type: 'debug', action: { type: 'give', electricity: b.give, materials: b.give } });
      for (const [ox, oy] of b.turrets) spawn('turret', owner, sx + ox, sy + oy);
      for (let i = 0; i < b.soldiers; i++) spawn('soldier', owner, sx + dx * 3 + Math.cos(i) * 2, sy + dy * 3 + Math.sin(i) * 2);
      const fx = sx + dx * b.distance, fy = sy + dy * b.distance;
      const raiders = [...Array(b.pillards).fill('pillard'), ...Array(b.tireurs).fill('tireur'), 'belier'];
      raiders.forEach((kind, i) => spawn(kind, 255, fx + Math.cos(i * 2.4) * (1 + i * 0.15), fy + Math.sin(i * 2.4) * (1 + i * 0.15)));
      camera.focus(sx + dx * b.distance * 0.45, sy + dy * b.distance * 0.45);
    }, BATTLE);
  // Ticks, not wall-clock time: the outcome must not depend on machine load.
  const start = await page.evaluate(() => window.__mainframe.client.latest.tick);
  await page.waitForFunction((t) => window.__mainframe.client.latest.tick >= t, { timeout: TIMEOUT_MS }, start + BATTLE.runTicks);
}

// Storm lifted and everything revealed, then the camera on the decor item nearest the player's base that `pick` returns from the decor plan.
async function lookAtDecor(page, pick, zoomOutNotches = 0) {
  await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
  await page.evaluate(() => {
    const seeAll = [...document.querySelectorAll('.debug-panel label')].find((l) => l.textContent.startsWith('See all'))?.querySelector('input');
    if (seeAll && !seeAll.checked) seeAll.click();
    window.__mainframe.client.send({ type: 'debug', action: { type: 'liftStorm' } });
  });
  await page.waitForFunction(() => window.__mainframe.client.latest.stormActive === false, { timeout: TIMEOUT_MS });
  await page.evaluate(async (pickSource) => {
    const { client, camera } = window.__mainframe;
    const { planDecor } = await import('/src/render/decor.ts');
    const plan = planDecor(client.map, client.seed);
    const base = client.map.bases[client.playerId];
    const items = new Function('plan', 'map', `return (${pickSource})(plan, map);`)(plan, client.map);
    items.sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
    if (!items.length) throw new Error('nothing to look at');
    camera.focus(items[0].x, items[0].y);
  }, pick.toString());
  if (zoomOutNotches) {
    await page.mouse.move(760, 400);
    for (let i = 0; i < zoomOutNotches; i++) await page.mouse.wheel({ deltaY: 100 });
  }
  await new Promise((resolve) => setTimeout(resolve, FOG_WAIT_MS));
  await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
}

const SCENES = {
  gallery: {
    path: '/?gallery',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  'gallery-move': {
    path: '/?gallery&anim=move',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  'gallery-fire': {
    path: '/?gallery&anim=fire',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  'gallery-close': {
    path: '/?gallery&close',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  'gallery-close-move': {
    path: '/?gallery&close&anim=move',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  'gallery-close-fire': {
    path: '/?gallery&close&anim=fire',
    ready: (page) => page.evaluate(afterFrames, GALLERY_FRAMES),
  },
  base: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      // One robot of each kind in a row in front of the base, to compare their silhouettes.
      await page.evaluate((kinds, row) => {
        const { client } = window.__mainframe;
        const owner = client.playerId;
        const base = client.map.bases[owner];
        kinds.forEach((kind, i) => client.send({ type: 'debug', action: { type: 'spawn', kind, owner, x: base.x + row.x + i * row.step, y: base.y + row.y } }));
      }, ROBOTS, ROBOT_ROW);
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  decor: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.evaluate(() => {
        const seeAll = [...document.querySelectorAll('.debug-panel label')].find((l) => l.textContent.startsWith('See all'))?.querySelector('input');
        if (!seeAll) throw new Error('no "see everything" checkbox');
        if (!seeAll.checked) seeAll.click();
        const { client, camera } = window.__mainframe;
        const { map } = client;
        const base = map.bases[client.playerId];
        let best = null;
        for (let i = 0; i < map.blocked.length; i++) {
          if (!map.blocked[i]) continue;
          const x = (i % map.size) + 0.5, y = Math.floor(i / map.size) + 0.5;
          const d = Math.hypot(x - base.x, y - base.y);
          if (!best || d < best.d) best = { x, y, d };
        }
        if (best) camera.focus(best.x, best.y);
      });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  battle: {
    path: '/?debug&solo&seed=7',
    ready: setUpBattle,
  },
  overlays: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      for (const id of ['ranges', 'zones', 'targets', 'field']) await page.click(`[data-testid="overlay-${id}"]`);
      await page.waitForFunction(() => window.__mainframe.client.debugView?.field, { timeout: TIMEOUT_MS });
      // Zoomed out so that the outline of the base disk, 40 m from its centre, fits in the picture.
      await page.mouse.move(760, 400);
      for (let i = 0; i < ZOOM_OUT_NOTCHES; i++) await page.mouse.wheel({ deltaY: 100 });
      await setUpBattle(page);
      // Frozen, so that the slow software renderer cannot let the fight run on.
      await page.evaluate(() => window.__mainframe.client.control({ paused: true }));
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  storm: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      // Aimed far north: the camera bounds stop it on the edge of the base disk, facing the wall.
      await page.evaluate((far) => {
        const { client, camera } = window.__mainframe;
        const me = client.latest.players[client.playerId];
        camera.focus(me.baseX, me.baseY - far);
      }, STORM_FAR);
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  fog: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.evaluate(() => window.__mainframe.client.send({ type: 'debug', action: { type: 'liftStorm' } }));
      await page.waitForFunction(() => window.__mainframe.client.latest.stormActive === false, { timeout: TIMEOUT_MS });
      await page.evaluate((d) => {
        const { client, camera } = window.__mainframe;
        const me = client.latest.players[client.playerId];
        const half = client.map.size / 2, len = Math.hypot(half - me.baseX, half - me.baseY) || 1;
        camera.focus(me.baseX + ((half - me.baseX) / len) * d, me.baseY + ((half - me.baseY) / len) * d);
      }, FOG_DISTANCE);
      // Past the storm's 2 s fade.
      await new Promise((resolve) => setTimeout(resolve, FOG_WAIT_MS));
    },
  },
  hud: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      await page.mouse.move(...SELECT_BOX.from);
      await page.mouse.down();
      await page.mouse.move(...SELECT_BOX.to, { steps: 5 });
      await page.mouse.up();
      await page.click('[data-testid="settings-toggle"]');
      await page.waitForSelector('.hud-action', { timeout: TIMEOUT_MS });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  // One worker selected by a click: the preview frame at the bottom left, with a help tip above it.
  preview: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      const [x, y] = await page.evaluate(() => {
        const { client, camera } = window.__mainframe;
        const worker = client.latest.entities.find((e) => e.kind === 'worker' && e.owner === client.playerId);
        const v = camera.camera.position.clone().set(worker.x, 0.3, worker.y).project(camera.camera);
        return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
      });
      await page.mouse.click(x, y);
      await page.waitForSelector('[data-testid="preview"]:not([hidden])', { timeout: TIMEOUT_MS });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  // One deposit selected by a click: its preview frame with the materials left.
  deposit: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      await page.evaluate(() => {
        const { client, camera } = window.__mainframe;
        const me = client.latest.players[client.playerId];
        const deposit = client.latest.entities.filter((e) => e.kind === 'deposit')
          .sort((a, b) => Math.hypot(a.x - me.baseX, a.y - me.baseY) - Math.hypot(b.x - me.baseX, b.y - me.baseY))[0];
        window.__depositShot = deposit.id;
        camera.focus(deposit.x + 0.5, deposit.y + 0.5);
      });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, BASE_FRAMES + 10);
      const [x, y] = await page.evaluate(() => {
        const { client, camera } = window.__mainframe;
        const deposit = client.latest.entities.find((e) => e.id === window.__depositShot);
        const v = camera.camera.position.clone().set(deposit.x + 0.5, 0.2, deposit.y + 0.5).project(camera.camera);
        return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
      });
      await page.mouse.click(x, y);
      await page.waitForSelector('[data-testid="preview"]:not([hidden])', { timeout: TIMEOUT_MS });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  help: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      const [x, y] = await page.evaluate(() => {
        const { client, camera } = window.__mainframe;
        const worker = client.latest.entities.find((e) => e.kind === 'worker' && e.owner === client.playerId);
        const v = camera.camera.position.clone().set(worker.x, 0.4, worker.y).project(camera.camera);
        return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
      });
      await page.mouse.click(x, y);
      await page.waitForSelector('[data-testid="help-4"]', { timeout: TIMEOUT_MS });
      await page.hover('.hud-action-slot:nth-child(4)');
      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-testid="help-4"]')).opacity === '1', { timeout: TIMEOUT_MS });
    },
  },
  mainframe: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      const [x, y] = await page.evaluate(() => {
        const { client, camera } = window.__mainframe;
        const mainframe = client.latest.entities.find((e) => e.kind === 'mainframe' && e.owner === client.playerId);
        const v = camera.camera.position.clone().set(mainframe.x + 1.5, 1, mainframe.y + 1.5).project(camera.camera);
        return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
      });
      await page.mouse.click(x, y);
      await page.waitForSelector('[data-testid="preview"]:not([hidden])', { timeout: TIMEOUT_MS });
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  // Decor close-ups: a shelled block with its craters, a rock outcrop, a leaking pipe and its greenery, a crashed plane, a billboard site.
  ruins: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.props.filter((p) => p.type === 'crater')),
  },
  pond: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.meadows.filter((m) => m.pond !== undefined)),
  },
  towers: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.ruins.filter((r) => r.height > 5).map((r) => ({ x: r.cx + 0.5, y: r.cy + 0.5 }))),
  },
  outcrop: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.ruins.filter((r) => r.cover === 'rock').map((r) => ({ x: r.cx + 0.5, y: r.cy + 0.5 }))),
  },
  oasis: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.props.filter((p) => p.type === 'pipe')),
  },
  landmark: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan, map) => plan.props.filter((p) => p.type === 'plane' && p.x > 0 && p.y > 0 && p.x < map.size && p.y < map.size)),
  },
  lava: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.lavaFields.map((f) => f.vents[0] ?? f.discs[0])),
  },
  jungle: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.jungles.map((j) => j.discs[0])),
  },
  billboard: {
    path: '/?debug&solo&seed=7',
    ready: (page) => lookAtDecor(page, (plan) => plan.props.filter((p) => p.type === 'billboard' && p.solo)),
  },
  // The storm lifted and the camera fully zoomed out over the base: the light must be even across the fog of war.
  lifted: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      // Waves follow the storm: without this the base falls during the wait and its sight goes with it.
      await page.evaluate(() => {
        const { client } = window.__mainframe;
        client.send({ type: 'debug', action: { type: 'invincibleSocket', on: true } });
        client.send({ type: 'debug', action: { type: 'liftStorm' } });
      });
      await page.waitForFunction(() => window.__mainframe.client.latest.stormActive === false, { timeout: TIMEOUT_MS });
      await page.mouse.move(760, 400);
      for (let i = 0; i < ZOOM_OUT_NOTCHES; i++) await page.mouse.wheel({ deltaY: 100 });
      if (process.env.FAR) await page.evaluate((d) => {
        const { camera, client } = window.__mainframe;
        const me = client.latest.players[client.playerId];
        camera.apply = () => {};
        camera.camera.far = 2000; camera.camera.updateProjectionMatrix();
        camera.camera.position.set(me.baseX, d * 0.9, me.baseY + d * 0.45);
        camera.camera.lookAt(me.baseX, 0, me.baseY);
        camera.camera.updateMatrixWorld();
      }, Number(process.env.FAR));
      await new Promise((resolve) => setTimeout(resolve, FOG_WAIT_MS));
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  // Robots fresh out of the mainframe and a factory: each must stand clear of its building, on the side the camera sees.
  spawn: {
    path: '/?debug&solo&seed=7',
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      await page.keyboard.press('F3');
      await page.evaluate(() => {
        const { client } = window.__mainframe;
        const me = client.latest.players[client.playerId];
        client.send({ type: 'debug', action: { type: 'give', electricity: 2000, materials: 2000 } });
        client.send({ type: 'debug', action: { type: 'spawn', kind: 'factory', owner: client.playerId, x: me.baseX - 9, y: me.baseY - 2 } });
        client.send({ type: 'debug', action: { type: 'spawn', kind: 'workshop', owner: client.playerId, x: me.baseX + 8, y: me.baseY - 6 } });
      });
      await page.waitForFunction(() => window.__mainframe.client.latest.entities.some((e) => e.kind === 'factory'), { timeout: TIMEOUT_MS });
      const start = await page.evaluate(() => {
        const { client } = window.__mainframe;
        const mine = (kind) => client.latest.entities.find((e) => e.kind === kind && e.owner === client.playerId);
        for (const kind of ['soldier', 'heavy', 'saboteur']) client.send({ type: 'produce', buildingId: mine('factory').id, kind });
        client.send({ type: 'produce', buildingId: mine('mainframe').id, kind: 'worker' });
        client.control({ speed: 4 });
        return client.latest.tick;
      });
      await page.waitForFunction((t) => window.__mainframe.client.latest.tick >= t, { timeout: TIMEOUT_MS }, start + (Number(process.env.SPAWN_TICKS) || 700));
      await page.evaluate(() => window.__mainframe.client.control({ paused: true }));
      await page.waitForFunction((n) => window.__mainframe.frames > n, { timeout: TIMEOUT_MS }, 2 * BASE_FRAMES);
    },
  },
  // A line of pipes laid from the relay to the hull: the player wins and every camera frames the ship lifting off.
  liftoff: {
    path: '/?debug&solo&seed=7',
    settings: { quality: 'low' },
    ready: async (page) => {
      await page.waitForFunction((n) => (window.__mainframe?.frames ?? 0) > n && window.__mainframe.client.latest, { timeout: TIMEOUT_MS }, BASE_FRAMES);
      const laid = await page.evaluate(async () => {
        const { BALANCE } = await import('/src/sim/balance.ts');
        const { gapToHull } = await import('/src/sim/pipeline.ts');
        const { client } = window.__mainframe;
        const map = client.map, snap = client.latest, me = snap.players[client.playerId];
        const taken = new Set();
        for (const e of snap.entities) {
          const n = BALANCE.kinds[e.kind].footprint;
          for (let dx = 0; dx < n; dx++) for (let dy = 0; dy < n; dy++) taken.add((Math.floor(e.y) + dy) * map.size + Math.floor(e.x) + dx);
        }
        const free = (x, y) => x >= 0 && y >= 0 && x < map.size && y < map.size && !map.blocked[y * map.size + x] && !taken.has(y * map.size + x);
        const relay = snap.entities.find((e) => e.id === me.socketId);
        const n = BALANCE.kinds.socket.footprint, from = new Map(), queue = [];
        for (let i = -1; i <= n; i++) for (const [x, y] of [[relay.x + i, relay.y - 1], [relay.x + i, relay.y + n], [relay.x - 1, relay.y + i], [relay.x + n, relay.y + i]]) {
          if (free(x, y) && !from.has(y * map.size + x) && (i >= 0 && i < n)) { from.set(y * map.size + x, -1); queue.push([x, y]); }
        }
        while (queue.length) {
          const [x, y] = queue.shift();
          if (gapToHull(map, x, y) === 0) {
            const path = [];
            for (let c = y * map.size + x; c !== -1; c = from.get(c)) path.push(c);
            client.send({ type: 'debug', action: { type: 'liftStorm' } });
            for (const c of path) client.send({ type: 'debug', action: { type: 'spawn', kind: 'pipeline', owner: client.playerId, x: c % map.size, y: Math.floor(c / map.size) } });
            return path.length;
          }
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, k = ny * map.size + nx;
            if (free(nx, ny) && !from.has(k)) { from.set(k, y * map.size + x); queue.push([nx, ny]); }
          }
        }
        return 0;
      });
      if (!laid) throw new Error('no free path from the relay to the hull');
      await page.waitForFunction(() => window.__mainframe.camera.cinematic, { timeout: TIMEOUT_MS, polling: 50 }).catch(async (e) => {
        const me = await page.evaluate(() => { const { client } = window.__mainframe; const p = client.latest.players[client.playerId]; return { laidPipes: client.latest.entities.filter((x) => x.kind === 'pipeline').length, linked: p.pipeLinked, total: p.pipeTotal, gap: p.pipeGap, storm: client.latest.stormActive }; });
        throw new Error(`${e.message} (laid ${laid}, ${JSON.stringify(me)})`);
      });
      // Shoot once the engines burn and the ship climbs, before it leaves the picture (LIFTOFF_MS: another moment of the shot).
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.LIFTOFF_MS) || 6500));
      await page.evaluate(afterFrames, 1);
    },
  },
  // Just after the click on Start, before the game has drawn.
  loading: {
    path: '/?debug&net=local',
    ready: async (page) => {
      await page.waitForSelector('[data-testid="create"]', { timeout: TIMEOUT_MS });
      await page.click('[data-testid="color-5"]');
      await page.click('[data-testid="create"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="lobby-players"]')?.children.length === 1, { timeout: TIMEOUT_MS });
      await page.evaluate(() => document.querySelector('[data-testid="lobby-start"]').click());
      await page.waitForSelector('.home-loading:not([hidden])', { timeout: TIMEOUT_MS });
    },
  },
  home: {
    path: '/?debug',
    ready: async (page) => {
      await page.waitForSelector('[data-testid="name"]', { timeout: TIMEOUT_MS });
      await page.evaluate(afterFrames, 20);
    },
  },
  lobby: {
    path: '/?debug&net=local',
    ready: async (page) => {
      await page.waitForSelector('[data-testid="create"]', { timeout: TIMEOUT_MS });
      await page.click('[data-testid="color-3"]');
      await page.click('[data-testid="create"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="lobby-players"]')?.children.length === 1, { timeout: TIMEOUT_MS });
      // The lobby is rebuilt on every change, so each click looks the button up again.
      for (const n of [2, 3]) {
        await page.evaluate(() => document.querySelector('[data-testid="add-bot"]').click());
        await page.waitForFunction((k) => document.querySelector('[data-testid="lobby-players"]')?.children.length === k, { timeout: TIMEOUT_MS }, n);
      }
      await page.evaluate(afterFrames, 20);
    },
  },
};

async function main() {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((s) => !(s in SCENES));
  if (unknown.length) {
    console.log(`unknown scene: ${unknown.join(', ')} (known: ${Object.keys(SCENES).join(', ')})`);
    return 1;
  }
  const scenes = wanted.length ? wanted : Object.keys(SCENES);
  await mkdir(SHOTS, { recursive: true });
  const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 0, strictPort: false } });
  let browser;
  let failed = false;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const base = `http://localhost:${port}`;
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,800'],
      defaultViewport: { width: 1280, height: 800 },
    });
    for (const name of scenes) {
      const scene = SCENES[name];
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.evaluateOnNewDocument((s) => localStorage.setItem('mainframe.settings', s), scene.settings ? JSON.stringify({ ...JSON.parse(SETTINGS), ...scene.settings }) : SETTINGS);
      try {
        await page.goto(`${base}${scene.path}`);
        await scene.ready(page);
        const path = `${SHOTS}shot-${name}.png`;
        await page.screenshot({ path });
        if (errors.length) throw new Error(`page errors:\n  ${errors.join('\n  ')}`);
        console.log(`ok   ${name}: ${path}`);
      } catch (e) {
        failed = true;
        console.log(`FAIL ${name}: ${e.message ?? e}`);
      }
      await page.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code), (e) => {
  console.error(e);
  process.exit(1);
});
