import type { Client } from '../client/client';
import type { Session } from '../app/session';
import { HUMANS, type DebugAction, type EntityId, type Kind, type PlayerId, type PlayerState } from '../sim/types';
import { BALANCE } from '../sim/balance';
import type { OverlayFlags } from '../render/overlays';
import type { QualityLevel } from '../render/quality';

export interface DebugDeps {
  client: Client;
  session: Session;
  players(): PlayerState[];
  setSeeThrough(on: boolean): void;
  setOverlays(flags: OverlayFlags): void;
  getSelection(): EntityId[];
  getCursor(): { x: number; y: number } | null;
  onArmSpawn(kind: Kind, owner: PlayerId): void;
  framesPerSecond(): number;
  renderStats(): { calls: number; triangles: number; quality: QualityLevel };
}

const SPEEDS = [0.5, 1, 2, 4];
const QUALITY_NAMES: Record<QualityLevel, string> = { low: 'low', medium: 'medium', high: 'high' };

export function mountDebugPanel(deps: DebugDeps): void {
  const { client, session } = deps;
  const hostSide = session.kind !== 'guest';
  const root = document.createElement('div');
  root.className = 'debug-panel';
  document.body.append(root);

  const send = (action: DebugAction): void => client.send({ type: 'debug', action });
  const section = (title: string): HTMLElement => {
    const el = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = title;
    el.append(h);
    root.append(el);
    return el;
  };
  const button = (parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', onClick);
    parent.append(b);
    return b;
  };
  const select = (parent: HTMLElement, options: [string, string][]): HTMLSelectElement => {
    const s = document.createElement('select');
    for (const [value, text] of options) s.add(new Option(text, value));
    parent.append(s);
    return s;
  };

  const time = section('Time');
  time.hidden = !hostSide;
  const speedButtons = SPEEDS.map((v) => button(time, `×${v}`, () => client.control({ speed: v })));
  const pause = button(time, 'Pause', () => client.control({ paused: !(client.stats?.paused ?? false) }));
  button(time, 'Step', () => client.control({ step: true }));

  const labeled = (parent: HTMLElement, label: string, input: HTMLElement): void => {
    const l = document.createElement('label');
    l.append(`${label} `, input);
    parent.append(l);
  };
  const numberInput = (testId: string, max: number, onValue: (v: number) => void): HTMLInputElement => {
    const i = document.createElement('input');
    i.type = 'number';
    i.min = '0';
    i.max = String(max);
    i.value = '0';
    i.dataset.testid = testId;
    i.addEventListener('input', () => onValue(Math.min(max, Math.max(0, Number(i.value) || 0))));
    return i;
  };

  const network = section('Network');
  if (hostSide) {
    labeled(network, 'Delay (ms)', numberInput('debug-lag', 500, (v) => { session.impairment.delayMs = v; }));
    labeled(network, 'Loss (%)', numberInput('debug-loss', 30, (v) => { session.impairment.lossRate = v / 100; }));
  }
  const netText = document.createElement('pre');
  network.append(netText);

  const storm = section('Smog');
  button(storm, 'Lift the Smog', () => send({ type: 'liftStorm' })).dataset.testid = 'debug-lift-storm';
  const seeThrough = document.createElement('input');
  seeThrough.type = 'checkbox';
  seeThrough.addEventListener('change', () => deps.setSeeThrough(seeThrough.checked));
  labeled(storm, 'See all (Smog and fog of war)', seeThrough);

  const playersSection = section('Players');
  const playerSelect = select(playersSection, []);
  playerSelect.dataset.testid = 'debug-player';
  button(playersSection, 'Eliminate this player', () => { if (playerSelect.value !== '') send({ type: 'unplugPlayer', playerId: Number(playerSelect.value) }); }).dataset.testid = 'debug-unplug';
  button(playersSection, 'Take control', () => { if (playerSelect.value !== '') client.possess(Number(playerSelect.value)); }).dataset.testid = 'debug-possess';
  button(playersSection, 'Back to my base', () => client.possess(null)).dataset.testid = 'debug-release';
  const controlled = document.createElement('div');
  controlled.dataset.testid = 'debug-controlled';
  playersSection.append(controlled);
  let playerKey = '';
  const syncPlayers = (): void => {
    const list = deps.players();
    const key = list.map((p) => `${p.id}:${p.name}`).join('|');
    if (key === playerKey) return;
    playerKey = key;
    const chosen = playerSelect.value;
    ownerSelect.length = 1;
    playerSelect.length = 0;
    for (const p of list) {
      playerSelect.add(new Option(p.name, String(p.id)));
      ownerSelect.add(new Option(p.name, String(p.id)), undefined);
    }
    ownerSelect.add(new Option('Humans', 'humans'));
    if (chosen) playerSelect.value = chosen;
  };

  const waves = section('Waves');
  // Humans are switched off in the race; the controls stay for when they come back.
  waves.hidden = true;
  const waveNumber = document.createElement('input');
  waveNumber.type = 'number';
  waveNumber.min = '1';
  waveNumber.value = '1';
  waves.append(waveNumber);
  button(waves, 'Start wave', () => send({ type: 'startWave', n: Math.max(1, Math.floor(Number(waveNumber.value)) || 1) }));
  button(waves, 'Final wave', () => send({ type: 'startFinal' }));

  const resources = section('Resources');
  button(resources, '+500 ⚡ and ▣', () => send({ type: 'give', electricity: 500, materials: 500 }));

  const spawn = section('Spawn');
  const kinds = (Object.keys(BALANCE.kinds) as Kind[]).filter((k) => k !== 'mainframe' && k !== 'socket' && k !== 'mothership').sort((a, b) => Number(a === 'deposit') - Number(b === 'deposit'));
  const kindSelect = select(spawn, kinds.map((k) => [k, k]));
  const ownerSelect = select(spawn, [['me', 'Me']]);
  button(spawn, 'Place', () => deps.onArmSpawn(kindSelect.value as Kind, ownerSelect.value === 'humans' ? HUMANS : ownerSelect.value === 'me' ? client.playerId ?? 0 : Number(ownerSelect.value)));

  const selection = section('Selection');
  button(selection, 'Destroy selection', () => {
    const ids = deps.getSelection();
    if (ids.length) send({ type: 'kill', ids });
  });

  const protection = section('Protection');
  const checkbox = (label: string, make: (on: boolean) => DebugAction): void => {
    const l = document.createElement('label');
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.addEventListener('change', () => send(make(c.checked)));
    l.append(c, ` ${label}`);
    protection.append(l);
  };
  checkbox('Invincible mainframe', (on) => ({ type: 'invincibleSocket', on }));
  checkbox('Invincible units', (on) => ({ type: 'invincibleUnits', on }));

  const layers = section('Layers');
  const flags: OverlayFlags = { ranges: false, zones: false, targets: false, field: false };
  const overlayBox = (label: string, key: keyof OverlayFlags, testId: string): void => {
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.dataset.testid = testId;
    c.addEventListener('change', () => {
      flags[key] = c.checked;
      deps.setOverlays({ ...flags });
      client.watch(flags.targets || flags.field);
    });
    labeled(layers, label, c);
  };
  overlayBox('Turret ranges', 'ranges', 'overlay-ranges');
  overlayBox('Base zones', 'zones', 'overlay-zones');
  overlayBox('Unit targets', 'targets', 'overlay-targets');
  overlayBox('Direction map', 'field', 'overlay-field');

  const infos = section('Info');
  const infoText = document.createElement('pre');
  const callsText = document.createElement('pre');
  callsText.dataset.testid = 'debug-calls';
  const renderText = document.createElement('pre');
  infos.append(infoText, callsText, renderText);

  let lastBytes = client.bytesReceived, lastAt = performance.now(), receivedKbps = 0;
  const refresh = (): void => {
    const stats = client.stats;
    syncPlayers();
    controlled.textContent = `Control: ${deps.players().find((p) => p.id === client.playerId)?.name ?? '-'}`;
    const now = performance.now();
    if (now - lastAt >= 1000) {
      receivedKbps = ((client.bytesReceived - lastBytes) / (now - lastAt)); // bytes/ms = kB/s
      lastBytes = client.bytesReceived;
      lastAt = now;
    }
    netText.textContent = [
      ...(session.kind === 'host' ? [`Host upload: ${((stats?.bytesPerSecond ?? 0) / 1000).toFixed(1)} kB/s`] : []),
      `Received: ${receivedKbps.toFixed(1)} kB/s`,
    ].join('\n');
    speedButtons.forEach((b, i) => b.classList.toggle('active', (stats?.speed ?? 1) === SPEEDS[i]));
    pause.classList.toggle('active', stats?.paused ?? false);
    const c = deps.getCursor();
    infoText.textContent = [
      `Seed: ${client.seed}`,
      `FPS: ${deps.framesPerSecond().toFixed(0)}`,
      `Sim step: ${(stats?.stepMs ?? 0).toFixed(2)} ms`,
      `Entities: ${client.latest?.entities.length ?? 0}`,
      `Tick: ${client.latest?.tick ?? 0}`,
      `Cursor: ${c ? `${c.x.toFixed(1)}, ${c.y.toFixed(1)}` : '-'}`,
    ].join('\n');
    const render = deps.renderStats();
    callsText.textContent = `Draw calls: ${render.calls}`;
    renderText.textContent = [`Triangles: ${render.triangles}`, `Quality: ${QUALITY_NAMES[render.quality]}`].join('\n');
  };
  setInterval(refresh, 200);
  refresh();

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F3') return;
    e.preventDefault();
    root.hidden = !root.hidden;
  });
}
