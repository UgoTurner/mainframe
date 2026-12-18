// End-to-end check: a host page and a guest page in one headless Chrome, linked through the game's network layer.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = fileURLToPath(new URL('../e2e-shots/', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const STEP_TIMEOUT_MS = 15_000;
const POLL_MS = 200;
// Draw calls stay flat as units are added (+16 for 300 units); the race scene (hull, relays, fog) alone is ~212, so the cap sits above that.
const MAX_CALLS = 260;
const SPAWN_PER_SIDE = 165;
const SPAWNED_MIN = 300;
const RENDER_FRAMES_AFTER = 5;
const PANEL_REFRESH_MS = 400;
const net = process.argv.find((a) => a.startsWith('--net='))?.slice('--net='.length) ?? 'local';

const sel = (id) => `[data-testid="${id}"]`;
// The flash is short and the tab-in-background notice can replace it between two polls, so record every text.
const watchFlashes = (page) => read(page, () => {
  window.__flashes = [];
  new MutationObserver(() => window.__flashes.push(document.querySelector('.hud-message').textContent))
    .observe(document.querySelector('.hud-message'), { childList: true, characterData: true, subtree: true });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class StepError extends Error {}

async function until(what, check) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    last = await check().catch((e) => `error: ${e.message}`);
    if (last === true) return;
    await sleep(POLL_MS);
  }
  throw new StepError(`${what} (last seen: ${JSON.stringify(last)})`);
}

// A background tab stops its animation frames, so its HUD is only fresh once it is in front.
async function read(page, fn, ...args) {
  await page.bringToFront();
  return page.evaluate(fn, ...args);
}

const text = (page, id) => read(page, (s) => document.querySelector(s)?.textContent ?? null, sel(id));
// The page has no favicon, so every load logs one 404 that says nothing about the game.
const isGameError = (m) => m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico');

async function setName(page, name) {
  await page.bringToFront();
  await page.waitForSelector(sel('name'), { timeout: STEP_TIMEOUT_MS });
  await page.$eval(sel('name'), (input) => { input.value = ''; input.focus(); });
  await page.type(sel('name'), name);
  await page.keyboard.press('Tab');
}

async function click(page, id) {
  await page.bringToFront();
  await page.waitForSelector(`${sel(id)}:not([disabled])`, { timeout: STEP_TIMEOUT_MS });
  // A DOM click: a HUD flash can cover the button at the moment of a pointer click.
  await page.$eval(sel(id), (b) => b.click());
}

async function choosePlayer(page, name) {
  await until(`debug-player should offer ${name}`, async () => {
    const names = await read(page, (s) => [...document.querySelector(s)?.options ?? []].map((o) => o.text), sel('debug-player'));
    return names.includes(name) ? true : names;
  });
  const value = await page.$eval(sel('debug-player'), (s, n) => [...s.options].find((o) => o.text === n).value, name);
  await page.select(sel('debug-player'), value);
}

const controlledIs = (page, name) => async () => {
  const value = await text(page, 'debug-controlled');
  return value?.includes(name) ? true : value;
};

const phaseIs = (page, prefix) => async () => {
  const value = await text(page, 'phase');
  return value?.startsWith(prefix) ? true : value;
};

async function shoot(pages, step) {
  for (const [label, page] of Object.entries(pages)) {
    await page.bringToFront();
    await page.screenshot({ path: `${SHOTS}step${step}-${label}.png` });
  }
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 0, strictPort: false } });
  let browser;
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
    const host = await browser.newPage();
    const guest = await browser.newPage();
    const errors = [];
    for (const [label, page] of [['A', host], ['B', guest]]) {
      page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
      page.on('console', (m) => { if (isGameError(m)) errors.push(`${label} console: ${m.text()}`); });
    }

    const steps = [
      ['A creates the game', async () => {
        await host.goto(`${base}/?debug&net=${net}`);
        await setName(host, 'Ugo');
        await click(host, 'create');
        await until('lobby-link should hold the invitation link', async () => {
          const link = await read(host, (s) => document.querySelector(s)?.value ?? '', sel('lobby-link'));
          return link.includes('room=') ? true : link;
        });
      }],
      ['A adds a bot, B joins, three players in the lobby', async () => {
        // The bot controls show before the host's own client is in the lobby, and a click then is dropped.
        await until('A should list itself in lobby-players', async () => {
          const n = await read(host, (s) => document.querySelector(s)?.children.length ?? 0, sel('lobby-players'));
          return n === 1 ? true : n;
        });
        // The lobby is rebuilt on every change, so choose and click inside the page, where nothing can go stale in between.
        await until('A should show the bot controls', async () => read(host, (profile, add) => {
          const select = document.querySelector(profile), button = document.querySelector(add);
          if (!select || !button) return 'no bot controls';
          select.value = 'aggressor';
          select.dispatchEvent(new Event('change'));
          button.click();
          return true;
        }, sel('bot-profile'), sel('add-bot')));
        await until('A lobby-players should list "Bot 1 · agresseur"', async () => {
          const value = await text(host, 'lobby-players');
          return value?.includes('Bot 1 · agresseur') ? true : value;
        });
        const link = await read(host, (s) => document.querySelector(s).value, sel('lobby-link'));
        await guest.goto(link);
        await setName(guest, 'Léa');
        await click(guest, 'join');
        for (const [label, page] of [['A', host], ['B', guest]]) {
          await until(`${label} should list 3 players in lobby-players`, async () => {
            const n = await read(page, (s) => document.querySelector(s)?.children.length ?? 0, sel('lobby-players'));
            return n === 3 ? true : n;
          });
        }
      }],
      ['A starts, INITIALISATION on both sides', async () => {
        await click(host, 'lobby-start');
        await until('A phase should start with INITIALISATION', phaseIs(host, 'INITIALISATION'));
        await until('B phase should start with INITIALISATION', phaseIs(guest, 'INITIALISATION'));
        await watchFlashes(host);
        for (const [label, page] of [['A', host], ['B', guest]]) {
          await until(`${label} res-electricity should show a number`, async () => {
            const value = await text(page, 'res-electricity');
            return /\d/.test(value ?? '') ? true : value;
          });
        }
      }],
      ['B reloads and comes back without a click', async () => {
        await click(guest, 'settings-toggle');
        await guest.waitForSelector(sel('settings-quality'), { visible: true, timeout: STEP_TIMEOUT_MS });
        await guest.select(sel('settings-quality'), 'low');
        await guest.reload();
        // Software rendering is so slow that the 3 minutes of fog may already be over: any phase label proves the rejoin.
        await until('B phase should show a label again after reload', async () => {
          const value = await text(guest, 'phase');
          return /^(INITIALISATION|UPLOAD)/.test(value ?? '') ? true : value;
        });
        await watchFlashes(guest);
        await click(guest, 'settings-toggle');
        await until('B settings-quality should still read low', async () => {
          const value = await read(guest, (s) => document.querySelector(s)?.value ?? null, sel('settings-quality'));
          return value === 'low' ? true : value;
        });
      }],
      ['A lifts the storm, message and race board on both sides', async () => {
        await click(host, 'debug-lift-storm');
        for (const [label, page] of [['A', host], ['B', guest]]) {
          await until(`${label} should flash "The Smog has lifted"`, async () => {
            const seen = await read(page, () => window.__flashes);
            return seen.some((t) => t.includes('Le Smog s’est levé')) ? true : seen;
          });
          await until(`${label} phase should read UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP`, phaseIs(page, 'UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP'));
          await until(`${label} race board should list the three players`, async () => {
            const value = await read(page, (s) => { const r = document.querySelector(s); return r && !r.hidden ? r.textContent : null; }, sel('race'));
            return value && ['Ugo', 'Léa', 'Bot 1'].every((n) => value.includes(n)) ? true : value;
          });
        }
      }],
      [`A spawns 300 units, rendering stays under ${MAX_CALLS} calls`, async () => {
        const panel = async () => ({
          calls: Number((await text(host, 'debug-calls'))?.match(/\d+/)?.[0]),
          entities: await read(host, () => Number([...document.querySelectorAll('.debug-panel pre')].map((p) => p.textContent.match(/Entities: (\d+)/)?.[1]).find(Boolean))),
          frames: await read(host, () => window.__mainframe.frames),
        });
        const before = await panel();
        await read(host, (count, ring) => {
          const { client } = window.__mainframe;
          const me = client.latest.players[client.playerId];
          const spawn = (kind, owner, i, radius) => client.send({
            type: 'debug',
            action: { type: 'spawn', kind, owner, x: me.baseX + Math.cos(i * 2.4) * (radius + i * 0.05), y: me.baseY + Math.sin(i * 2.4) * (radius + i * 0.05) },
          });
          // The two armies fight at once: without this the count never reaches its peak.
          client.send({ type: 'debug', action: { type: 'invincibleUnits', on: true } });
          for (let i = 0; i < count; i++) spawn('soldier', client.playerId, i, ring.soldiers);
          for (let i = 0; i < count; i++) spawn('pillard', 255, i, ring.pillards);
        }, SPAWN_PER_SIDE, { soldiers: 6, pillards: 12 });
        // Calls are only trusted from frames drawn after the entity count was reached, and the panel refreshes every 200 ms.
        let reachedAt = null;
        let measured;
        await until(`debug-calls should be at most ${MAX_CALLS} with ${before.entities} + ${SPAWNED_MIN} entities`, async () => {
          const now = await panel();
          if (![now.calls, now.entities, now.frames].every(Number.isFinite)) return now;
          if (reachedAt === null && now.entities < before.entities + SPAWNED_MIN) return { before, now };
          // Frozen once reached, so that the fight cannot thin the army before the frames are drawn.
          if (reachedAt === null) await read(host, () => window.__mainframe.client.control({ paused: true }));
          reachedAt ??= now.frames;
          if (now.frames < reachedAt + RENDER_FRAMES_AFTER) return { before, now, reachedAt };
          await sleep(PANEL_REFRESH_MS);
          measured = await panel();
          return measured.calls > before.calls && measured.calls <= MAX_CALLS ? true : { before, measured };
        });
        await read(host, () => {
          const { client } = window.__mainframe;
          client.send({ type: 'debug', action: { type: 'invincibleUnits', on: false } });
          // The armies are only for the measure: they must not decide the race.
          const ids = client.latest.entities.filter((e) => e.kind === 'soldier' || e.kind === 'pillard').map((e) => e.id);
          client.send({ type: 'debug', action: { type: 'kill', ids } });
          client.control({ paused: false });
        });
        console.log(`     entities ${before.entities} -> ${measured.entities}, draw calls ${before.calls} -> ${measured.calls}`);
        await shoot({ host }, 6);
      }],
      ['A takes control of the bot, then gets its base back', async () => {
        await choosePlayer(host, 'Bot 1');
        await click(host, 'debug-possess');
        await until('A debug-controlled should name Bot 1', controlledIs(host, 'Bot 1'));
        await click(host, 'debug-release');
        await until('A debug-controlled should name Ugo', controlledIs(host, 'Ugo'));
      }],
      ['A uploads: a finished line to the hull, A escaped Earth', async () => {
        // BFS from the relay over cells no building covers, to the first cell touching the hull; segments spawn finished.
        const placed = await read(host, () => {
          const { client } = window.__mainframe;
          const snap = client.latest;
          const me = snap.players[client.playerId];
          const foot = { mainframe: 3, socket: 2, mothership: 12, pipeline: 1, generator: 2, turret: 2, factory: 3, workshop: 3, barricade: 1, deposit: 1 };
          const hull = snap.entities.find((e) => e.kind === 'mothership');
          const relay = snap.entities.find((e) => e.id === me.socketId);
          const size = 2 * (Math.floor(hull.x) + foot.mothership / 2);
          const key = (x, y) => y * size + x;
          const taken = new Set();
          for (const e of snap.entities) {
            const n = foot[e.kind] ?? 0;
            for (let dx = 0; dx < n; dx++) for (let dy = 0; dy < n; dy++) taken.add(key(Math.floor(e.x) + dx, Math.floor(e.y) + dy));
          }
          const h0 = Math.floor(hull.x), h1 = h0 + foot.mothership - 1;
          const gap = (x, y) => Math.max(0, Math.max(h0 - x, 0, x - h1) + Math.max(h0 - y, 0, y - h1) - 1);
          const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          const rx = Math.floor(relay.x), ry = Math.floor(relay.y);
          const from = new Map(), queue = [];
          for (let dx = 0; dx < foot.socket; dx++) for (let dy = 0; dy < foot.socket; dy++) for (const [sx, sy] of sides) {
            const x = rx + dx + sx, y = ry + dy + sy;
            if (!taken.has(key(x, y)) && !from.has(key(x, y))) { from.set(key(x, y), -1); queue.push([x, y]); }
          }
          let goal = null;
          while (queue.length && !goal) {
            const [x, y] = queue.shift();
            if (gap(x, y) === 0) { goal = [x, y]; break; }
            for (const [sx, sy] of sides) {
              const nx = x + sx, ny = y + sy;
              if (nx < 0 || ny < 0 || nx >= size || ny >= size || taken.has(key(nx, ny)) || from.has(key(nx, ny))) continue;
              from.set(key(nx, ny), key(x, y));
              queue.push([nx, ny]);
            }
          }
          if (!goal) return 0;
          let n = 0;
          for (let k = key(goal[0], goal[1]); k !== -1; k = from.get(k)) {
            client.send({ type: 'debug', action: { type: 'spawn', kind: 'pipeline', owner: client.playerId, x: k % size, y: Math.floor(k / size) } });
            n++;
          }
          return n;
        });
        if (!placed) throw new StepError('no free path from the relay to the hull');
        console.log(`     ${placed} segments spawned`);
        await until('A end-title should be "Vous avez quitté la Terre"', async () => {
          const value = await text(host, 'end-title');
          return value === 'Vous avez quitté la Terre' ? true : value;
        });
        await until('B end-title should be "Ugo a quitté la Terre"', async () => {
          const value = await text(guest, 'end-title');
          return value === 'Ugo a quitté la Terre' ? true : value;
        });
        await shoot({ host, guest }, 7);
      }],
    ];

    // Second match: the host alone with a bot, ended by eliminating the bot.
    steps.push(['Second match: A eliminates Bot 1, A wins', async () => {
      const second = await browser.newPage();
      second.on('pageerror', (e) => errors.push(`C: ${e.message}`));
      second.on('console', (m) => { if (isGameError(m)) errors.push(`C console: ${m.text()}`); });
      await host.close();
      await guest.close();
      await second.goto(`${base}/?debug&net=local`);
      await setName(second, 'Ugo');
      await click(second, 'create');
      await until('C should list itself in lobby-players', async () => {
        const n = await read(second, (s) => document.querySelector(s)?.children.length ?? 0, sel('lobby-players'));
        return n === 1 ? true : n;
      });
      await until('C should show the bot controls', async () => read(second, (add) => {
        const button = document.querySelector(add);
        if (!button) return 'no bot controls';
        button.click();
        return true;
      }, sel('add-bot')));
      await until('C lobby-players should list Bot 1', async () => {
        const value = await text(second, 'lobby-players');
        return value?.includes('Bot 1') ? true : value;
      });
      await click(second, 'lobby-start');
      await until('C phase should start with INITIALISATION', phaseIs(second, 'INITIALISATION'));
      await click(second, 'debug-lift-storm');
      await until('C phase should read UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP', phaseIs(second, 'UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP'));
      await choosePlayer(second, 'Bot 1');
      await click(second, 'debug-unplug');
      await until('C end-title should be "Victoire"', async () => {
        const value = await text(second, 'end-title');
        return value === 'Victoire' ? true : value;
      });
      await shoot({ second }, 8);
    }]);

    const lastStep = net === 'local' ? steps.length : 3;
    for (const [i, [title, run]] of steps.slice(0, lastStep).entries()) {
      const started = Date.now();
      try {
        await run();
      } catch (e) {
        console.log(`FAIL ${i + 1}. ${title}: ${e instanceof StepError ? e.message : e.stack ?? e}`);
        if (errors.length) console.log(`Page errors:\n  ${errors.join('\n  ')}`);
        return 1;
      }
      console.log(`ok   ${i + 1}. ${title} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    }
    if (errors.length) {
      console.log(`FAIL page errors:\n  ${errors.join('\n  ')}`);
      return 1;
    }
    return 0;
  } finally {
    await browser?.close();
    await server.close();
  }
}

main().then((code) => process.exit(code), (e) => {
  console.error(e);
  process.exit(1);
});
