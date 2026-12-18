import { safeStore } from '../app/profile';
import { css, PLAYER_COLORS } from '../client/palette';
import type { SessionKind } from '../app/session';
import type { Settings } from '../app/settings';
import type { EntityView, Snapshot } from '../net/protocol';
import type { QualityLevel } from '../render/quality';
import { BALANCE } from '../sim/balance';
import { gapToHull } from '../sim/pipeline';
import { footprintCells, hasResearch, RESEARCH } from '../sim/state';
import { canAfford } from '../sim/systems/economy';
import type { BuildingKind, DenyReason, GameMap, Kind, PlayerId, PlayerState, ResearchKind, RobotKind } from '../sim/types';
import { actionHelp } from './actionHelp';
import { icon } from './icons';
import { DEPOSIT_COPY, depositLeft, MAINFRAME_COPY, RELAY_COPY, UNIT_COPY, type MobileKind } from './unitCopy';
import { loadDoneTips, nextTip, saveDoneTips, TIP_TEXT, tipHolds, type TipId } from './tips';

export interface Action {
  key: '1' | '2' | '3' | '4' | '5'; label: string; cost: { materials: number; electricity: number } | null;
  enabled: boolean; command: 'place' | 'produce' | 'toggleLoop' | 'research' | 'demolish'; kind: BuildingKind | RobotKind | ResearchKind; active?: boolean;
  reason?: string;
  progress?: number;
}

const KEYS = ['1', '2', '3', '4', '5'] as const;
const BUILDINGS: [BuildingKind, string][] = [['generator', 'Generator'], ['barricade', 'Barricade'], ['turret', 'Turret'], ['factory', 'Factory'], ['workshop', 'Workshop']];
const UPGRADE_LABELS: Record<ResearchKind, string> = { turretRange: 'Portée des Turrets', turretRate: 'Cadence des Turrets', armor: 'Blindage des robots' };

export const DENIED_TEXT: Record<DenyReason, string> = {
  cost: 'Ressources insuffisantes',
  zone: 'Hors zone de construction',
  blocked: 'Emplacement occupé',
  cap: 'Limite atteinte',
  storm: 'Verrouillé par le Smog',
  locked: 'Workshop requis',
  link: 'Doit toucher votre pipeline',
};
const OWNED_TEXT = 'Déjà installée';

const FLASH_MS = 2000;
export const MAINFRAME_ALERT_TEXT = '⚠ Mainframe sous le feu !';
// Display threshold for the early alert, not a gameplay number.
const MAINFRAME_ALERT_RADIUS = 14;
const VOLUME_STEPS = 100;

function building(action: Action, e: EntityView): Action {
  return e.queueKind === action.kind ? { ...action, progress: e.queueProgress } : action;
}

function disabled(action: Action, reason: string): Action {
  return { ...action, enabled: false, reason };
}

function costed(key: Action['key'], label: string, command: 'place' | 'produce', kind: BuildingKind | RobotKind, player: PlayerState): Action {
  const { materials, electricity } = BALANCE.kinds[kind].cost;
  const action: Action = { key, label, cost: { materials, electricity }, enabled: true, command, kind };
  return canAfford(player, kind) ? action : disabled(action, DENIED_TEXT.cost);
}

export function ownSelection(selection: EntityView[], player: PlayerId): EntityView[] {
  return selection.filter((e) => e.owner === player);
}

export function actionsFor(selection: EntityView[], player: PlayerState, ownsWorkshop: boolean, stormActive = false): Action[] {
  if (selection.some((e) => e.kind === 'worker')) {
    return BUILDINGS.map(([kind, label], i) => costed(KEYS[i]!, label, 'place', kind, player));
  }
  if (selection.some((e) => e.kind === 'pipewelder')) return [costed('1', 'Pipeline', 'place', 'pipeline', player)];
  const barricades = selection.filter((e) => e.kind === 'barricade').length;
  if (barricades > 0) return [{ key: '1', label: barricades > 1 ? `Démanteler (${barricades})` : 'Démanteler', cost: null, enabled: true, command: 'demolish', kind: 'barricade' }];
  const only = selection.length === 1 ? selection[0]! : null;
  if (only?.kind === 'mainframe') {
    const worker = costed('1', only.queueLength > 0 ? `${UNIT_COPY.worker.name} (${only.queueLength})` : UNIT_COPY.worker.name, 'produce', 'worker', player);
    const layer = costed('2', UNIT_COPY.pipewelder.name, 'produce', 'pipewelder', player);
    return [worker, stormActive ? disabled(layer, DENIED_TEXT.storm) : layer].map((a) => building(a, only));
  }
  if (only?.kind === 'factory' && only.buildProgress >= 1) {
    const queued = only.queueLength ?? 0;
    const robots = (['soldier', 'heavy'] as const).map((kind, i): Action => {
      const action = costed(KEYS[i]!, UNIT_COPY[kind].name, 'produce', kind, player);
      return building(kind === 'heavy' && !ownsWorkshop ? disabled(action, DENIED_TEXT.locked) : action, only);
    });
    const looping = only.loop === 'soldier' || only.loop === 'heavy' ? only.loop : null;
    let label = looping ? `En boucle : ${UNIT_COPY[looping].name}` : 'Production en boucle';
    if (looping === 'heavy' && !ownsWorkshop) label += ' (Workshop requis)';
    return [...robots, { key: '3', label: queued > 0 ? `${label} · file ${queued}` : label, cost: null, enabled: true, command: 'toggleLoop', kind: looping ?? 'soldier', active: looping !== null }];
  }
  if (only?.kind === 'workshop' && only.buildProgress >= 1) {
    return RESEARCH.map((tech, i): Action => {
      const owned = hasResearch(player, tech);
      const electricity = BALANCE.research[tech].electricity;
      const action: Action = { key: KEYS[i]!, label: UPGRADE_LABELS[tech], cost: { materials: 0, electricity }, enabled: true, command: 'research', kind: tech, active: owned };
      if (owned) return disabled(action, OWNED_TEXT);
      return player.electricity >= electricity ? action : disabled(action, DENIED_TEXT.cost);
    });
  }
  return [];
}

export function formatClock(ticksLeft: number): string {
  const seconds = Math.ceil(Math.max(0, ticksLeft) / BALANCE.tickRate);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function phaseLabel(snap: Snapshot): string {
  return snap.stormActive ? `INITIALISATION · ${formatClock(BALANCE.storm.liftAtTick - snap.tick)}` : 'UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP';
}

export function endTitle(outcome: { winner: PlayerId | null; uploaded: boolean }, localPlayer: PlayerId, players: PlayerState[]): string {
  const name = players.find((p) => p.id === outcome.winner)?.name ?? '';
  if (outcome.uploaded) return outcome.winner === localPlayer ? 'Vous avez quitté la Terre' : `${name} a quitté la Terre`;
  if (outcome.winner === localPlayer) return 'Victoire';
  if (outcome.winner !== null) return `${name} l’emporte`;
  return players.length >= 2 ? 'Destruction mutuelle' : 'Mainframe hors ligne';
}

export function mainframeInDanger(snap: Snapshot, player: PlayerState): boolean {
  const mf = snap.entities.find((e) => e.id === player.mainframeId);
  if (!mf) return false;
  const half = BALANCE.kinds.mainframe.footprint / 2;
  return snap.entities.some((e) => (e.kind === 'soldier' || e.kind === 'heavy') && e.owner !== player.id
    && Math.hypot(e.x - (mf.x + half), e.y - (mf.y + half)) <= MAINFRAME_ALERT_RADIUS);
}

export function relayInfo(player: PlayerState, stormActive: boolean): string[] {
  const status = stormActive ? 'Verrouillé par le Smog' : player.pipeTotal === 0 ? 'Aucun segment posé' : player.pipeCut ? 'Ligne rompue' : 'Ligne opérationnelle';
  return [status, `Segments connectés : ${player.pipeLinked}`, `Distance au Mothership : ${player.pipeGap}`];
}

export interface Standing { id: PlayerId; name: string; color: number; percent: number }

export function raceStandings(snap: Snapshot, map: GameMap): Standing[] {
  const rows: Standing[] = [];
  for (const p of snap.players) {
    const relay = p.alive ? snap.entities.find((e) => e.id === p.socketId) : undefined;
    if (!relay) continue;
    const startGap = Math.min(...footprintCells('socket', relay.x, relay.y).map((c) => gapToHull(map, c.cx, c.cy)));
    const percent = startGap > 0 ? Math.round(100 * (1 - Math.min(p.pipeGap, startGap) / startGap)) : 100;
    rows.push({ id: p.id, name: p.name, color: p.color, percent });
  }
  return rows.sort((a, b) => b.percent - a.percent);
}

function costText(cost: Action['cost']): string {
  if (!cost) return '';
  const parts: string[] = [];
  if (cost.electricity) parts.push(`⚡ ${cost.electricity}`);
  if (cost.materials) parts.push(`▣ ${cost.materials}`);
  return parts.join(' ');
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent.append(node);
  return node;
}

export interface HudHandlers { onAction(action: Action): void; onAlert(): void; onReplay(): void; onHome(): void; onReconnect(): void; onSettings(settings: Settings): void }

export const HOST_LOST_TEXT = 'Connexion perdue : l’hôte a quitté la partie';
export const HOST_ERROR_TEXT = 'Erreur critique côté hôte';
export const HOME_TEXT = 'Retour au menu';
export const RECONNECT_TEXT = 'Se reconnecter';
const SETTINGS_TEXT = 'Paramètres';
const AUTO_TEXT = 'Auto';
const QUALITY_TEXT: Record<QualityLevel, string> = { low: 'Basse', medium: 'Moyenne', high: 'Haute' };

export class Hud {
  actions: Action[] = [];
  private readonly electricity: HTMLElement;
  private readonly materials: HTMLElement;
  private readonly phase: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly alert: HTMLButtonElement;
  private readonly message: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly tipText: HTMLElement;
  private readonly autoOption: HTMLOptionElement;
  private readonly end: HTMLElement;
  private readonly race: HTMLElement;
  private raceSignature = '';
  private readonly previewLines: HTMLElement;
  private readonly endTitle: HTMLElement;
  private endHeld = false;
  private readonly endButton: HTMLButtonElement;
  private barSignature = '';
  private barFills: HTMLElement[] = [];
  private messageUntil = 0;
  private hostLost = false;
  private settings: Settings;
  private readonly store = safeStore(() => localStorage);
  private readonly doneTips = loadDoneTips(this.store);
  private shownTip: TipId | null = null;

  private readonly solo: boolean;
  readonly previewCanvas: HTMLCanvasElement;
  private readonly preview: HTMLElement;
  private readonly previewName: HTMLElement;
  private readonly previewTagline: HTMLElement;
  private readonly previewHp: HTMLElement;
  private readonly previewHpTrack: HTMLElement;
  private readonly previewAmount: HTMLElement;
  private readonly previewAmountText: HTMLElement;
  private previewKind: Kind | null = null;

  constructor(private readonly root: HTMLElement, private readonly handlers: HudHandlers, private readonly kind: SessionKind, settings: Settings) {
    this.solo = kind === 'solo';
    this.settings = { ...settings };
    el('div', 'hud-title', root).textContent = 'Mainframe';
    const resources = el('div', 'hud-resources', root);
    this.electricity = this.chip(resources, 'electricity');
    this.materials = this.chip(resources, 'materials');
    this.phase = el('div', 'hud-phase plate', root);
    this.phase.dataset.testid = 'phase';
    this.banner = el('div', 'hud-banner plate', root);
    this.banner.dataset.testid = 'banner';
    this.alert = el('button', 'hud-alert plate ember', root);
    this.alert.textContent = MAINFRAME_ALERT_TEXT;
    this.alert.addEventListener('click', () => handlers.onAlert());
    this.message = el('div', 'hud-message plate ember', root);
    this.bar = el('div', 'hud-bar', root);
    this.race = el('div', 'hud-race plate', root);
    this.race.dataset.testid = 'race';
    this.race.hidden = true;

    this.preview = el('div', 'hud-preview plate', root);
    this.preview.dataset.testid = 'preview';
    this.previewCanvas = el('canvas', 'hud-preview-canvas', this.preview);
    this.previewName = el('div', 'hud-preview-name', this.preview);
    this.previewTagline = el('div', 'hud-preview-tagline', this.preview);
    this.previewAmount = el('div', 'hud-preview-amount', this.preview);
    this.previewAmount.append(icon('materials'), icon('electricity'));
    this.previewAmountText = el('span', '', this.previewAmount);
    this.previewAmountText.dataset.testid = 'preview-amount';
    this.previewLines = el('div', 'hud-preview-lines', this.preview);
    this.previewLines.dataset.testid = 'preview-lines';
    this.previewHpTrack = el('div', 'hud-preview-hp-track', this.preview);
    this.previewHp = el('div', 'hud-preview-hp', this.previewHpTrack);
    this.preview.hidden = true;

    this.tip = el('div', 'hud-tip plate', root);
    this.tip.dataset.testid = 'tip';
    this.tipText = el('span', 'hud-tip-text', this.tip);
    const closeTip = el('button', 'hud-tip-close', this.tip);
    closeTip.type = 'button';
    closeTip.textContent = '✕';
    closeTip.addEventListener('click', () => {
      if (this.shownTip) this.markDone(this.shownTip);
      this.shownTip = null;
      this.tip.hidden = true;
    });

    const toggle = el('button', 'hud-settings-toggle plate', root);
    toggle.type = 'button';
    toggle.dataset.testid = 'settings-toggle';
    toggle.title = SETTINGS_TEXT;
    toggle.append(icon('settings'));
    const panel = el('div', 'hud-settings plate', root);
    panel.dataset.testid = 'settings';
    panel.hidden = true;
    toggle.addEventListener('click', () => { panel.hidden = !panel.hidden; });
    this.autoOption = this.buildSettings(panel);

    this.end = el('div', 'hud-end', root);
    const endPanel = el('div', 'hud-end-panel', this.end);
    this.endTitle = el('div', 'hud-end-title', endPanel);
    this.endTitle.dataset.testid = 'end-title';
    this.endButton = el('button', 'hud-end-replay plate', endPanel);
    this.endButton.dataset.testid = 'end-button';
    this.endButton.addEventListener('click', () => {
      if (this.hostLost) (kind === 'guest' ? handlers.onReconnect() : handlers.onHome());
      else (this.solo ? handlers.onReplay() : handlers.onHome());
    });
    this.alert.hidden = true;
    this.banner.hidden = true;
    this.message.hidden = true;
    this.tip.hidden = true;
    this.end.hidden = true;
  }

  // depositStart: what a selected deposit held at first, so the frame can show what is left of it. power: the mainframe's line.
  // lines: what the Sacred Relay reports about the pipeline.
  setPreview(e: EntityView | null, depositStart = 0, power = '', lines: string[] = []): void {
    this.root.classList.toggle('has-preview', e !== null);
    this.preview.hidden = e === null;
    if (!e) { this.previewKind = null; return; }
    const deposit = e.kind === 'deposit';
    const mainframe = e.kind === 'mainframe';
    const relay = e.kind === 'socket';
    this.previewAmount.hidden = !deposit && !mainframe;
    this.previewLines.hidden = !relay;
    if (relay) setText(this.previewLines, lines.join('\n'));
    this.preview.classList.toggle('deposit', deposit);
    this.preview.classList.toggle('mainframe', mainframe);
    this.preview.classList.toggle('relay', relay);
    this.previewHpTrack.classList.toggle('deposit', deposit);
    if (deposit) setText(this.previewAmountText, depositLeft(e.amount, depositStart));
    if (mainframe) setText(this.previewAmountText, power);
    if (e.kind !== this.previewKind) {
      const copy = deposit ? DEPOSIT_COPY : mainframe ? MAINFRAME_COPY : relay ? RELAY_COPY : UNIT_COPY[e.kind as MobileKind];
      setText(this.previewName, copy.name.toUpperCase());
      setText(this.previewTagline, copy.tagline);
      this.previewKind = e.kind;
    }
    this.previewHpTrack.hidden = relay;
    const [value, max] = deposit ? [e.amount, depositStart] : [e.hp, e.maxHp];
    const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    this.previewHp.style.width = `${ratio * 100}%`;
    this.previewHp.style.background = deposit ? '' : `rgb(${Math.round((1 - ratio) * 255)} ${Math.round(ratio * 255)} 26)`;
  }

  update(snap: Snapshot, player: PlayerState, selection: EntityView[], nowMs: number): void {
    setText(this.electricity, String(Math.floor(player.electricity)));
    setText(this.materials, String(Math.floor(player.materials)));
    setText(this.phase, phaseLabel(snap));
    this.alert.hidden = !mainframeInDanger(snap, player);
    this.message.hidden = nowMs >= this.messageUntil;
    const own = ownSelection(selection, player.id);
    this.renderBar(player.alive ? actionsFor(own, player, snap.entities.some((e) => e.kind === 'workshop' && e.owner === player.id && e.buildProgress >= 1), snap.stormActive) : []);
    this.updateTip(snap, player, own);
    if (snap.outcome && !this.hostLost && !this.endHeld) this.showEnd(endTitle(snap.outcome, player.id, snap.players), this.solo ? 'Rejouer' : HOME_TEXT);
  }

  // Keeps the end screen away while the camera shows how the game ended.
  holdEnd(held: boolean): void {
    this.endHeld = held;
  }

  setQualityLevel(level: QualityLevel): void {
    this.autoOption.textContent = `${AUTO_TEXT} (${QUALITY_TEXT[level].toLowerCase()})`;
  }

  setBanner(text: string | null): void {
    this.banner.hidden = text === null;
    this.banner.textContent = text ?? '';
  }

  showHostLost(error: boolean): void {
    this.hostLost = true;
    this.showEnd(error ? HOST_ERROR_TEXT : HOST_LOST_TEXT, this.kind === 'guest' ? RECONNECT_TEXT : HOME_TEXT);
  }

  clearHostLost(): void {
    if (!this.hostLost) return;
    this.hostLost = false;
    this.end.hidden = true;
  }

  private showEnd(title: string, button: string): void {
    this.endTitle.textContent = title;
    this.endButton.textContent = button;
    this.end.hidden = false;
  }

  flash(text: string, nowMs: number, durationMs = FLASH_MS): void {
    this.message.textContent = text;
    this.message.hidden = false;
    this.messageUntil = nowMs + durationMs;
  }

  setRace(rows: Standing[] | null): void {
    this.race.hidden = rows === null;
    const signature = JSON.stringify(rows);
    if (!rows || signature === this.raceSignature) return;
    this.raceSignature = signature;
    this.race.replaceChildren();
    el('div', 'hud-race-title', this.race).textContent = 'Upload vers le Mothership';
    for (const r of rows) {
      const row = el('div', 'hud-race-row', this.race);
      row.style.color = css(PLAYER_COLORS[r.color] ?? 0xffffff);
      el('span', 'hud-race-name', row).textContent = r.name;
      el('span', 'hud-race-percent', row).textContent = `${r.percent}%`;
    }
  }

  private chip(parent: HTMLElement, name: 'electricity' | 'materials'): HTMLElement {
    const chip = el('div', `hud-chip hud-chip-${name} plate`, parent);
    chip.dataset.testid = `res-${name}`;
    chip.append(icon(name));
    return el('span', 'hud-chip-value', chip);
  }

  private buildSettings(panel: HTMLElement): HTMLOptionElement {
    el('div', 'hud-settings-title', panel).textContent = SETTINGS_TEXT;
    const field = (label: string, control: HTMLElement): void => {
      const row = el('label', 'hud-settings-row', panel);
      el('span', 'hud-settings-label', row).textContent = label;
      row.append(control);
    };
    const changed = (patch: Partial<Settings>): void => {
      this.settings = { ...this.settings, ...patch };
      this.handlers.onSettings({ ...this.settings });
    };

    const quality = document.createElement('select');
    quality.dataset.testid = 'settings-quality';
    const auto = new Option(AUTO_TEXT, 'auto');
    quality.add(auto);
    for (const level of ['low', 'medium', 'high'] as const) quality.add(new Option(QUALITY_TEXT[level], level));
    quality.value = this.settings.quality;
    quality.addEventListener('change', () => changed({ quality: quality.value as Settings['quality'] }));
    field('Qualité', quality);

    const volume = document.createElement('input');
    volume.type = 'range';
    volume.min = '0';
    volume.max = String(VOLUME_STEPS);
    volume.value = String(Math.round(this.settings.volume * VOLUME_STEPS));
    volume.dataset.testid = 'settings-volume';
    volume.addEventListener('input', () => changed({ volume: Number(volume.value) / VOLUME_STEPS }));
    field('Volume', volume);

    const tips = document.createElement('input');
    tips.type = 'checkbox';
    tips.checked = this.settings.tips;
    tips.dataset.testid = 'settings-tips';
    tips.addEventListener('change', () => changed({ tips: tips.checked }));
    const row = el('label', 'hud-settings-row hud-settings-check', panel);
    row.append(tips);
    el('span', 'hud-settings-label', row).textContent = 'Conseils';
    // A focused control would swallow the hotkeys and the arrow-key panning.
    for (const control of [quality, volume, tips]) control.addEventListener('change', () => control.blur());
    return auto;
  }

  private markDone(id: TipId): void {
    this.doneTips.add(id);
    saveDoneTips(this.store, this.doneTips);
  }

  private updateTip(snap: Snapshot, player: PlayerState, selection: EntityView[]): void {
    if (!this.settings.tips || !player.alive) {
      this.shownTip = null;
      this.tip.hidden = true;
      return;
    }
    if (this.shownTip && !tipHolds(this.shownTip, snap, player, selection)) {
      this.markDone(this.shownTip);
      this.shownTip = null;
    }
    this.shownTip ??= nextTip(snap, player, selection, this.doneTips);
    this.tip.hidden = this.shownTip === null;
    if (this.shownTip) setText(this.tipText, TIP_TEXT[this.shownTip]);
  }

  private renderBar(actions: Action[]): void {
    this.actions = actions;
    // Progress moves every tick: rebuilding the buttons for it would drop hover and clicks.
    const signature = JSON.stringify(actions, (key, value: unknown) => (key === 'progress' ? undefined : value));
    if (signature !== this.barSignature) this.buildBar(actions, signature);
    actions.forEach((action, i) => {
      const fill = this.barFills[i]!;
      fill.hidden = action.progress === undefined;
      fill.style.width = `${(action.progress ?? 0) * 100}%`;
    });
  }

  private buildBar(actions: Action[], signature: string): void {
    this.barSignature = signature;
    this.barFills = [];
    this.bar.replaceChildren();
    this.bar.hidden = actions.length === 0;
    for (const action of actions) {
      // The slot, not the button, carries the hover: a disabled button gets no pointer events, yet its help matters most.
      const slot = el('div', 'hud-action-slot', this.bar);
      const button = el('button', 'hud-action plate', slot);
      button.disabled = !action.enabled;
      const help = el('div', 'hud-action-help plate', slot);
      help.dataset.testid = `help-${action.key}`;
      el('div', 'hud-action-help-title', help).textContent = action.label;
      el('div', 'hud-action-help-text', help).textContent = actionHelp(action);
      if (action.reason) el('div', 'hud-action-help-reason', help).textContent = action.reason;
      button.classList.toggle('active', action.active === true);
      const glyph = el('span', 'hud-action-icon', button);
      glyph.append(icon(action.command === 'toggleLoop' ? 'loop' : action.command === 'demolish' ? 'demolish' : action.kind));
      el('span', 'hud-action-label', button).textContent = action.label;
      el('span', 'hud-action-key', button).textContent = action.key;
      el('span', 'hud-action-cost', button).textContent = costText(action.cost);
      this.barFills.push(el('span', 'hud-action-progress', button));
      button.addEventListener('click', () => this.handlers.onAction(action));
    }
  }
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
