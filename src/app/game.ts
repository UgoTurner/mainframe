import * as THREE from 'three';
import type { Client, RenderEntity } from '../client/client';
import { guarded } from './guard';
import { PLAYER_COLORS } from '../client/palette';
import { isVisible, pointVisible, sightOf, type Sight } from '../client/visibility';
import type { EntityView } from '../net/protocol';
import { RtsCamera } from '../render/camera';
import { centre, EMBER, EntityLayer } from '../render/entities';
import { loadOverrides } from '../render/models/gltf';
import { FxLayer } from '../render/fx';
import { FogLayer } from '../render/fog';
import { accentGain, AUTO_START_LEVEL, QUALITY, QualityGovernor, type QualityLevel } from '../render/quality';
import { OverlayLayer, type OverlayFlags } from '../render/overlays';
import { UnitPreview } from '../render/preview';
import { createScene } from '../render/scene';
import { RimLayer, StormLayer } from '../render/storm';
import { ExhaustTrail } from '../render/exhaust';
import { GONE_S } from '../render/models/race';
import { ShipPointer } from '../ui/shipPointer';
import { isBuilding } from '../sim/state';
import { HUMANS, type EntityId, type Kind, type PlayerId, type SimEvent } from '../sim/types';
import { mountDebugPanel } from '../ui/debugPanel';
import { DENIED_TEXT, endTitle, Hud, mainframeInDanger, raceStandings, relayInfo } from '../ui/hud';
import { InputController } from '../ui/input';
import { Minimap, minimapDots } from '../ui/minimap';
import { colonyPower, previewTarget } from '../ui/unitCopy';
import { createWebAudioOut, SoundBoard } from '../audio/sound';
import { buildCues, cuesFor, spawnCues, type Cue, type CueContext } from './cues';
import { homeLink, replayLink, safeStore } from './profile';
import type { Session } from './session';
import { loadSettings, saveSettings, type Settings } from './settings';

declare global {
  interface Window { __mainframe?: { client: Client; camera: RtsCamera; frames: number } }
}

const BACKGROUND_MS = 2000;
const PIPE_CUT_MS = 3000;
const ELIMINATED_BASE_TEXT = 'Mainframe hors ligne — caméra libre';
// Fractions of a model's height.
const BARREL_HEIGHT = 0.75;
const MID_HEIGHT = 0.5;
const DEATH_HEIGHT = 0.3;
const GROUND_FX_HEIGHT = 0.5;
const ORDER_FX_HEIGHT = 0.2;
// The lift-off shot: far enough to frame the whole ship, aimed a few metres north of its pad so its top stays on screen,
// held until it has flown out of the picture and a moment more.
const LIFTOFF = { distance: 64, north: 5, holdMs: (GONE_S + 1.5) * 1000 };

export function startGame(session: Session, dom: { canvas: HTMLCanvasElement; overlay: HTMLElement }): void {
  const { client } = session;
  const { canvas, overlay } = dom;
  const map = client.map, seat = client.playerId;
  if (!map || seat === null) throw new Error('startGame needs a welcomed client');
  // Read at each use: a debug client can possess another player mid-game.
  const localPlayer = (): PlayerId => client.playerId ?? seat;
  let controlled = localPlayer();

  const selected = new Set<EntityId>();
  let lastEntities = new Map<EntityId, RenderEntity>();
  const view = createScene(canvas, map, client.seed);
  const camera = new RtsCamera(map);
  const layer = new EntityLayer(view.scene);
  layer.setMap(map);
  void loadOverrides(import.meta.env.BASE_URL).then((models) => {
    for (const [kind, model] of Object.entries(models)) layer.setModel(kind as Kind, model);
  });
  const store = safeStore(() => localStorage);
  const settings = loadSettings(store);
  const board = new SoundBoard(createWebAudioOut());
  board.volume = settings.volume;
  let alarming = false;
  let outcomeSounded = false;
  let liftoffEndsAt: number | null = null;
  const exhaust = new ExhaustTrail();
  let quality = settings.quality;
  let level: QualityLevel = quality === 'auto' ? AUTO_START_LEVEL : quality;
  const fx = new FxLayer(view.scene, QUALITY[level].particles);
  let governor = quality === 'auto' ? new QualityGovernor(level) : null;
  const applyQuality = (next: QualityLevel): void => {
    level = next;
    view.setQuality(level);
    layer.setAccentGain(accentGain(level));
    fx.setCapacity(QUALITY[level].particles);
    fx.setBloom(QUALITY[level].bloom);
  };
  applyQuality(level);
  const storm = new StormLayer(view.scene, map.size, fx);
  const rim = new RimLayer(view.scene, map.size, map.radius);
  const shipAt = { x: map.size / 2, y: map.size / 2 };
  let seeThrough = false;
  const overlays = new OverlayLayer(view.scene);
  let overlayFlags: OverlayFlags = { ranges: false, zones: false, targets: false, field: false };
  const fog = new FogLayer(view.scene, map.size);
  let sight: Sight = sightOf(false, null, [], false);
  const visible = (e: EntityView): boolean => isVisible(sight, e);
  const eliminatedText = session.kind === 'host' ? `${ELIMINATED_BASE_TEXT} · Vous êtes l’hôte : gardez cet onglet ouvert` : ELIMINATED_BASE_TEXT;
  const focusBase = (): void => {
    const base = map.bases[localPlayer()]!;
    camera.focus(base.x + 0.5, base.y + 0.5);
  };
  focusBase();
  window.addEventListener('resize', view.resize);

  let entities: RenderEntity[] = [];
  const input = new InputController({
    canvas, overlay, camera, layer, client, map, localPlayer, selected,
    entities: () => entities,
    actions: () => hud.actions,
    visible,
    onGroundOrder: (x, y) => fx.burst('order', x, y, ORDER_FX_HEIGHT),
    onTargetOrder: (target) => layer.flashTarget(target.id),
  });
  let fps = 0;
  if (client.debug) {
    mountDebugPanel({
      client, session, players: () => client.latest?.players ?? [], setSeeThrough: (on) => { seeThrough = on; }, setOverlays: (flags) => { overlayFlags = flags; },
      getSelection: () => input.getSelection(), getCursor: () => input.getCursor(),
      onArmSpawn: (kind, owner) => input.armSpawn(kind, owner),
      framesPerSecond: () => fps,
      renderStats: () => ({ ...view.stats(), quality: level }),
    });
  }
  const hud = new Hud(overlay, {
    onAction: (action) => { board.cue('click', null, performance.now()); input.perform(action); },
    onAlert: () => {
      const mainframeId = client.latest?.players[localPlayer()]?.mainframeId;
      const mainframe = entities.find((e) => e.id === mainframeId);
      if (mainframe) camera.focus(centre(mainframe).x, centre(mainframe).y);
    },
    onReplay: () => location.assign(replayLink(location.href, Math.floor(Math.random() * 0x100000000) >>> 0)),
    onHome: () => location.assign(homeLink(location.href)),
    onReconnect: () => location.reload(),
    onSettings: (next: Settings) => {
      saveSettings(store, next);
      board.volume = next.volume;
      if (next.quality === quality) return;
      quality = next.quality;
      governor = quality === 'auto' ? new QualityGovernor(AUTO_START_LEVEL) : null;
      applyQuality(quality === 'auto' ? AUTO_START_LEVEL : quality);
      hud.setQualityLevel(level);
    },
  }, session.kind, settings);
  hud.setQualityLevel(level);

  const minimap = new Minimap(overlay, map, (x, y) => camera.focus(x, y));

  const cueContext: CueContext = {
    entity: (id) => {
      const e = lastEntities.get(id);
      return e && { kind: e.kind, owner: e.owner, ...centre(e) };
    },
    visible: (x, y) => pointVisible(sight, x, y),
    get localPlayer() { return localPlayer(); },
    base: (playerId) => {
      const mainframe = lastEntities.get(client.latest?.players[playerId]?.mainframeId ?? 0);
      return mainframe && centre(mainframe);
    },
  };
  const preview = new UnitPreview(hud.previewCanvas);
  const previewColour = new THREE.Color(), previewPaint = new THREE.Color();
  const colourOf = (owner: PlayerId | undefined): number =>
    owner === HUMANS || owner === undefined ? EMBER : PLAYER_COLORS[client.latest?.players[owner]?.color ?? -1] ?? EMBER;
  const heightOf = (id: EntityId, ratio: number): number => {
    const e = lastEntities.get(id);
    return e ? layer.heightOf(e.kind) * ratio : GROUND_FX_HEIGHT;
  };
  const play = (cue: Cue, height: number, toHeight = height): void => {
    if (cue.sound) board.cue(cue.sound, cue.at, performance.now());
    if (!cue.fx || !cue.at) return;
    fx.burst(cue.fx, cue.at.x, cue.at.y, height);
    if (cue.to) fx.tracer({ ...cue.at, height }, { ...cue.to, height: toHeight }, colourOf(cue.owner));
  };
  const playEvent = (e: SimEvent): void => {
    for (const cue of cuesFor(e, cueContext)) {
      if (e.type === 'shot') {
        const barrel = heightOf(e.fromId, BARREL_HEIGHT), mid = heightOf(e.toId, MID_HEIGHT);
        play(cue, cue.fx === 'muzzle' ? barrel : mid, mid);
      } else {
        play(cue, e.type === 'death' ? layer.heightOf(e.kind) * DEATH_HEIGHT : GROUND_FX_HEIGHT);
      }
    }
  };
  let unfinished = new Map<EntityId, number>();
  let ownRobots: Set<EntityId> | null = null;

  type ClientEvent = Parameters<Parameters<Client['onEvent']>[0]>[0];
  let incoming: ClientEvent | null = null;
  const handleEvent = guarded('event', () => {
    const e = incoming!;
    const now = performance.now();
    playEvent(e);
    if (e.type === 'shot') {
      const from = lastEntities.get(e.fromId), to = lastEntities.get(e.toId);
      if (from && to && visible(from)) layer.shot(from.id, centre(to));
    } else if (e.type === 'denied' && e.playerId === localPlayer()) {
      hud.flash(DENIED_TEXT[e.reason], now);
    } else if (e.type === 'stormWarning') {
      hud.flash('Le Smog se dissipe…', now);
    } else if (e.type === 'stormLifted') {
      hud.flash('Le Smog s’est levé : lancez l’upload du mainframe vers le Mothership', now);
    } else if (e.type === 'pipelineCut' && e.playerId === localPlayer()) {
      hud.flash('⚠ Pipeline coupée !', now, PIPE_CUT_MS);
    } else if (e.type === 'finalStart') {
      hud.flash('Dernier assaut !', now);
    } else if (e.type === 'overrun') {
      hud.flash('Défenses submergées : l’ennemi déferle !', now);
    } else if (e.type === 'eliminated' && e.playerId !== localPlayer()) {
      hud.flash(`${client.latest?.players[e.playerId]?.name ?? ''} : mainframe hors ligne`, now);
    }
  });
  client.onEvent((e) => { incoming = e; handleEvent(); });
  const shipPointer = new ShipPointer(overlay, shipAt, () => camera.focus(shipAt.x, shipAt.y));
  client.onChange(guarded('change', () => {
    if (client.stage === 'hostLost' && !client.latest?.outcome) hud.showHostLost(client.hostError);
    else if (client.stage === 'playing') hud.clearHostLost();
    if (localPlayer() !== controlled) {
      controlled = localPlayer();
      selected.clear();
      input.cancel();
      focusBase();
    }
  }));
  if (session.kind === 'host') {
    let hiddenAt: number | null = null;
    document.addEventListener('visibilitychange', () => {
      const now = performance.now();
      if (document.hidden) { hiddenAt = now; return; }
      if (hiddenAt !== null && now - hiddenAt >= BACKGROUND_MS && !client.latest?.outcome) hud.flash('Onglet en arrière-plan : la simulation a pu ralentir', now);
      hiddenAt = null;
    });
  }

  const debugHandle = client.debug ? { client, camera, frames: 0 } : null;
  if (debugHandle) window.__mainframe = debugHandle;

  view.onContextLost(() => hud.flash('Signal vidéo perdu — rechargez la page si l’image ne revient pas', performance.now()));
  let lastFrame = performance.now();
  const frame = (): void => {
    requestAnimationFrame(frame);
    runFrame();
  };
  const runFrame = guarded('frame', () => {
    const now = performance.now();
    const dtMs = now - lastFrame;
    entities = client.entitiesAt(now);
    lastEntities = new Map(entities.map((e) => [e.id, e]));
    for (const id of selected) if (!lastEntities.has(id)) selected.delete(id);
    input.update(dtMs);
    if (dtMs > 0) fps = fps === 0 ? 1000 / dtMs : fps * 0.95 + (1000 / dtMs) * 0.05;
    const lowered = governor?.frame(dtMs);
    if (lowered) {
      applyQuality(lowered);
      hud.setQualityLevel(lowered);
    }
    lastFrame = now;
    const snap = client.latest;
    const me = snap?.players[localPlayer()];
    const eliminated = me?.alive === false;
    if (eliminated) selected.clear();
    board.setListener(camera.target.x, camera.target.y);
    const endangered = !!snap && !!me && mainframeInDanger(snap, me);
    if (endangered && !alarming) board.cue('alarm', null, now);
    alarming = endangered;
    if (snap?.outcome && !outcomeSounded) {
      outcomeSounded = true;
      board.cue(snap.outcome.winner === localPlayer() ? 'victory' : 'defeat', null, now);
      // Everyone watches the winner's ship lift off before the end screen.
      if (snap.outcome.uploaded) {
        const ship = entities.find((e) => e.kind === 'mothership');
        const at = ship ? centre(ship) : shipAt;
        camera.frame(at.x, at.y - LIFTOFF.north, LIFTOFF.distance);
        liftoffEndsAt = now + LIFTOFF.holdMs;
        hud.holdEnd(true);
        hud.flash(endTitle(snap.outcome, localPlayer(), snap.players), now, LIFTOFF.holdMs);
      }
    }
    if (liftoffEndsAt !== null && now >= liftoffEndsAt) {
      liftoffEndsAt = null;
      camera.release();
      hud.holdEnd(false);
    }
    sight = sightOf(snap?.stormActive ?? false, me ?? null, entities, seeThrough);
    fog.update(sight, now);
    const zone = snap?.stormActive && me?.alive ? me : null;
    camera.setBounds(zone);
    storm.update(zone, now);
    rim.update();
    // No waves in the race: the arrows stay off.
    layer.setWaveArrows(null, []);
    const shown = entities.filter(visible);
    layer.setUploader(snap?.outcome?.uploaded ? snap.outcome.winner : null);
    layer.sync(shown, dtMs, selected, localPlayer(), snap?.players ?? []);
    overlays.update(overlayFlags, entities, snap?.players ?? [], client.debugView, camera.target);
    for (const cue of buildCues(unfinished, entities, localPlayer())) play(cue, GROUND_FX_HEIGHT);
    for (const cue of spawnCues(ownRobots, entities, localPlayer())) play(cue, GROUND_FX_HEIGHT);
    if (snap) ownRobots = new Set(entities.filter((e) => e.owner === localPlayer() && !isBuilding(e.kind)).map((e) => e.id));
    unfinished = new Map(entities.filter((e) => e.owner === localPlayer() && isBuilding(e.kind) && e.buildProgress < 1).map((e) => [e.id, e.buildProgress]));
    const unplugging = (snap?.unplugging ?? []).flatMap((p) => {
      const socket = lastEntities.get(snap?.players[p]?.socketId ?? 0);
      return socket && visible(socket) ? [centre(socket)] : [];
    });
    fx.ambient(shown, unplugging, dtMs);
    exhaust.update(fx, layer.shipFlight(), dtMs);
    fx.update(now);
    hud.setBanner(eliminated && !snap?.outcome ? eliminatedText : null);
    if (snap && me) hud.update(snap, me, entities.filter((e) => selected.has(e.id)), now);
    hud.setRace(snap && !snap.stormActive ? raceStandings(snap, map) : null);
    // Only what is on screen: a selected unit that died or slipped into the fog closes the frame.
    const target = previewTarget(shown.filter((e) => selected.has(e.id)));
    const relayOwner = target?.kind === 'socket' ? snap?.players[target.owner] : undefined;
    hud.setPreview(
      target, target?.kind === 'deposit' ? layer.depositStart(target.id) : 0, target?.kind === 'mainframe' ? colonyPower(entities, target.owner) : '',
      relayOwner ? relayInfo(relayOwner, snap?.stormActive ?? false) : [],
    );
    if (target?.kind === 'mainframe') {
      preview.showAvatar(previewColour.set(colourOf(target.owner)));
      preview.render(layer.animOf(target.id), dtMs);
    } else if (target) {
      preview.show(layer.modelFor(target), previewColour.set(colourOf(target.owner)), layer.paintOf(target.owner, previewPaint));
      preview.render(layer.animOf(target.id), dtMs);
    } else {
      preview.hide();
    }
    minimap.update(minimapDots(sight, snap?.players ?? [], entities), camera.target);
    shipPointer.update(camera.camera, overlay.clientWidth, overlay.clientHeight);
    view.render(camera.camera, camera.target);
    if (debugHandle) debugHandle.frames++;
  });
  requestAnimationFrame(frame);
}
