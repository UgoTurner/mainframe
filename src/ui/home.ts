import type { Profile } from '../client/client';
import { PLAYER_COLORS } from '../client/palette';
import { homeLink, MAX_NAME_LENGTH } from '../app/profile';
import type { Session } from '../app/session';
import type { BotProfile } from '../sim/types';
import { AI_ROSTER, aiCss, persona, sigil } from './aiRoster';
import { AiStage, DustStorm, EnergyPipe, skyline } from './homeFx';
import { HOME_TEXT, HOST_ERROR_TEXT, HOST_LOST_TEXT, RECONNECT_TEXT } from './hud';

// onSolo and onStart are expected to call showLoading() once they launch the game.
export interface HomeHandlers { onCreate(): void; onJoin(): void; onSolo(): void; onStart(): void; onProfile(name: string, color: number): void; onIntro(): void }

const HOST_NOT_FOUND_MS = 15_000;
// Frames longer than this (a background tab) would make the animations jump.
const MAX_FRAME_MS = 100;

const INSECURE_TEXT = 'Connexion non sécurisée : ouvrez le jeu en HTTPS (ou sur localhost) pour jouer à plusieurs.';

const REFUSED_TEXT = { full: 'Partie complète', started: 'Partie déjà lancée' } as const;

const BOT_PROFILE_TEXT: Record<BotProfile, string> = { passive: 'Passif', defender: 'Défenseur', aggressor: 'Agresseur' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function testId<T extends HTMLElement>(node: T, id: string): T {
  node.dataset.testid = id;
  return node;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export class Home {
  private readonly container: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly lobby: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly loadingSigil: HTMLElement;
  private readonly loadingTitle: HTMLElement;
  private readonly tiles: HTMLButtonElement[] = [];
  private readonly dossier: { name: HTMLElement; trait: HTMLElement; motto: HTMLElement; index: HTMLElement };
  private stage: AiStage | null;
  private readonly pipe: EnergyPipe;
  private readonly dust: DustStorm;
  private frameId = 0;
  private sceneryStopped = false;
  private name: string;
  private color: number;
  private readonly debug: boolean;
  private botProfile: BotProfile = 'passive';
  // Colours held by the other players of the lobby, by colour.
  private taken = new Map<number, string>();

  constructor(root: HTMLElement, opts: { profile: Profile; roomCode: string | null; debug: boolean }, private readonly handlers: HomeHandlers) {
    this.name = opts.profile.name;
    this.color = opts.profile.color;
    this.debug = opts.debug;
    this.container = el('div', 'home');

    const dustCanvas = el('canvas', 'home-dust');
    this.dust = new DustStorm(dustCanvas);
    this.container.append(el('div', 'home-sky'), skyline(3, 'far'), dustCanvas, skyline(19, 'near'), el('div', 'home-fog'));

    const layout = el('div', 'home-layout');
    // Its animations only move and fade, which the browser runs off the main thread while the game is being built.
    this.loading = el('div', 'home-loading');
    this.loading.hidden = true;
    this.loadingSigil = el('div', 'loading-sigil');
    const core = el('div', 'loading-core');
    core.append(el('div', 'loading-ring loading-ring-outer'), el('div', 'loading-ring loading-ring-inner'), this.loadingSigil);
    this.loadingTitle = el('p', 'loading-title');
    const bar = el('div', 'loading-bar');
    bar.append(el('span', ''));
    const steps = el('div', 'loading-steps');
    for (const step of ['Linking the mainframe', 'Mapping the wasteland', 'Waking the Smog']) steps.append(el('span', '', step));
    this.loading.append(core, this.loadingTitle, bar, steps);
    this.container.append(layout, this.loading, el('div', 'home-grain'), el('div', 'home-scanlines'), el('div', 'home-vignette'));
    root.append(this.container);

    const head = el('header', 'home-head');
    const brand = el('div', 'home-brand');
    brand.append(el('p', 'home-kicker', '◢ SALVAGE-OS 0.9 // RÉSEAU : HORS LIGNE'));
    const title = el('h1', 'home-title', 'Mainframe');
    title.dataset.text = 'Mainframe';
    const replay = testId(el('button', 'home-intro', '▸ Revoir le briefing'), 'intro');
    replay.type = 'button';
    replay.addEventListener('click', () => handlers.onIntro());
    brand.append(title, el('p', 'home-tagline', 'Les humains ont détruit la Terre. Sauvez votre IA : uploadez sa conscience dans le Mothership et quittez cette planète désolée.'), replay);
    const readout = el('dl', 'home-readout');
    for (const [k, v] of [['Secteur', '07 · Ash Flats'], ['Radiations', '3,2 mSv/h'], ['Front du Smog', '14 km · en approche']]) {
      readout.append(el('dt', '', k), el('dd', '', v));
    }
    head.append(brand, readout);
    layout.append(head);

    const main = el('div', 'home-main');
    layout.append(main);

    // The dossier: the chosen AI, alive, and its energy flowing in a pipe.
    const dossier = el('section', 'home-panel home-dossier');
    const dossierHead = el('div', 'panel-head');
    const index = el('span', 'panel-index');
    dossierHead.append(el('span', '', 'Noyau IA // désignation'), index);
    const chamber = el('div', 'dossier-chamber');
    const avatarCanvas = el('canvas', 'dossier-avatar');
    chamber.append(el('div', 'chamber-ring chamber-ring-outer'), el('div', 'chamber-ring chamber-ring-inner'), avatarCanvas);
    this.stage = this.makeStage(avatarCanvas);
    const identity = el('div', 'dossier-id');
    const name = el('h2', 'dossier-name');
    const trait = el('p', 'dossier-trait');
    const motto = el('p', 'dossier-motto');
    identity.append(name, trait, motto);
    const pipeCanvas = el('canvas', 'dossier-pipe');
    this.pipe = new EnergyPipe(pipeCanvas);
    const pipeLabel = el('div', 'pipe-label');
    pipeLabel.append(el('span', '', 'Ligne d’énergie'), el('span', 'pipe-flow', '◀◀ flux vers le noyau'));
    dossier.append(el('div', 'hazard'), dossierHead, chamber, identity, pipeLabel, pipeCanvas);
    this.dossier = { name, trait, motto, index };

    // The console: who you are, which AI, and the way into a game.
    const controls = el('section', 'home-panel home-console');
    const operator = el('label', 'home-field', 'Opérateur');
    const input = testId(el('input', 'home-name-input'), 'name');
    input.type = 'text';
    input.maxLength = MAX_NAME_LENGTH;
    input.spellcheck = false;
    input.value = this.name;
    input.addEventListener('change', () => {
      const value = input.value.trim();
      if (value === '') { input.value = this.name; return; }
      this.name = value;
      this.handlers.onProfile(this.name, this.color);
    });
    operator.append(input);

    const gridHead = el('div', 'panel-head');
    gridHead.append(el('span', '', 'Sélection du noyau IA'), el('span', 'panel-index', `${pad(AI_ROSTER.length)} sur le réseau`));
    const grid = el('div', 'home-ai-grid');
    AI_ROSTER.forEach((ai, i) => {
      const tile = testId(el('button', 'ai-tile'), `color-${i}`);
      tile.type = 'button';
      tile.style.setProperty('--tile', aiCss(i));
      tile.title = `${ai.name} · ${ai.trait}`;
      tile.append(sigil(i), el('span', 'ai-tile-name', ai.name), el('span', 'ai-tile-taken'));
      tile.addEventListener('click', () => {
        if (this.taken.has(i)) return;
        this.color = i;
        this.markColor();
        this.handlers.onProfile(this.name, this.color);
      });
      tile.addEventListener('mouseenter', () => this.showAi(i));
      tile.addEventListener('mouseleave', () => this.showAi(this.color));
      this.tiles.push(tile);
      grid.append(tile);
    });

    this.actions = el('div', 'home-actions');
    const button = (label: string, id: string, onClick: () => void, primary = false): HTMLButtonElement => {
      const b = testId(el('button', primary ? 'home-button home-button-primary' : 'home-button', label), id);
      b.type = 'button';
      b.addEventListener('click', onClick);
      this.actions.append(b);
      return b;
    };
    // WebRTC needs a secure context, so a plain-HTTP LAN address can only run solo.
    const online = window.isSecureContext;
    if (opts.roomCode === null) {
      button('Créer une partie', 'create', () => handlers.onCreate(), true).disabled = !online;
      if (opts.debug) button('Partie solo', 'solo', () => handlers.onSolo());
    } else {
      button(`Rejoindre ${opts.roomCode}`, 'join', () => handlers.onJoin(), true).disabled = !online;
    }
    if (!online) this.actions.append(testId(el('p', 'lobby-status', INSECURE_TEXT), 'insecure'));

    this.lobby = el('div', 'home-lobby');
    this.lobby.hidden = true;

    controls.append(el('div', 'hazard'), operator, gridHead, grid, this.actions, this.lobby);
    main.append(dossier, controls);

    this.markColor();
    this.stage?.setColour(this.color, true);
    this.loop();
  }

  showLobby(session: Session, link: string | null): void {
    this.actions.hidden = true;
    this.lobby.hidden = false;
    this.container.classList.add('in-lobby');
    let hostNotFound = false;
    const render = (): void => this.renderLobby(session, link, hostNotFound);
    setTimeout(() => {
      if (session.client.stage !== 'connecting') return;
      hostNotFound = true;
      render();
    }, HOST_NOT_FOUND_MS);
    session.client.onChange(render);
    render();
  }

  hide(): void {
    this.container.hidden = true;
    this.stopScenery();
  }

  // From the click on Start until the game's first frames: the game blocks the page while it builds its scene.
  showLoading(): void {
    if (!this.loading.hidden) return;
    const ai = persona(this.color);
    this.loadingSigil.replaceChildren(sigil(this.color));
    this.loadingTitle.textContent = `Uploading ${ai.name}`;
    this.loading.hidden = false;
    this.container.classList.add('is-loading');
    // The menu's own animations would only slow the build down.
    this.stopScenery();
  }

  // This machine is ready, the host still waits for another one.
  showWaiting(): void {
    this.loadingTitle.textContent = 'Waiting for other players…';
  }

  private hideLoading(): void {
    if (this.loading.hidden) return;
    this.loading.hidden = true;
    this.container.classList.remove('is-loading');
  }

  // The menu's animations rest while something else covers the screen.
  setPaused(paused: boolean): void {
    if (this.sceneryStopped) return;
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    if (!paused) this.loop();
  }

  private stopScenery(): void {
    this.sceneryStopped = true;
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.stage?.dispose();
    this.stage = null;
  }

  // Without WebGL the dossier still shows the AI's name and sigil-coloured glow.
  private makeStage(canvas: HTMLCanvasElement): AiStage | null {
    try {
      return new AiStage(canvas);
    } catch {
      canvas.hidden = true;
      return null;
    }
  }

  private loop(): void {
    let last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(MAX_FRAME_MS, now - last);
      last = now;
      this.dust.frame(dt);
      this.pipe.frame(dt);
      this.stage?.frame(dt);
      this.frameId = requestAnimationFrame(tick);
    };
    this.frameId = requestAnimationFrame(tick);
  }

  private markColor(): void {
    this.tiles.forEach((t, i) => t.classList.toggle('selected', i === this.color));
    this.showAi(this.color);
  }

  // The whole screen takes the colour of the AI shown: the one chosen, or the one under the pointer.
  private showAi(color: number): void {
    const ai = persona(color);
    this.container.style.setProperty('--ai', aiCss(color));
    this.dossier.name.textContent = ai.name;
    this.dossier.trait.textContent = `Unité ${pad(color + 1)} · ${ai.trait}`;
    this.dossier.motto.textContent = `“${ai.motto}”`;
    this.dossier.index.textContent = `${pad(color + 1)} / ${pad(PLAYER_COLORS.length)}`;
    this.pipe.setColour(color);
    this.stage?.setColour(color);
  }

  private markTaken(): void {
    this.tiles.forEach((t, i) => {
      const by = this.taken.get(i);
      t.classList.toggle('taken', by !== undefined);
      t.disabled = by !== undefined;
      t.querySelector('.ai-tile-taken')!.textContent = by ?? '';
    });
  }

  private renderLobby(session: Session, link: string | null, hostNotFound: boolean): void {
    const { client } = session;
    const nodes: HTMLElement[] = [];

    const botControls = session.kind === 'host' && this.debug;
    const you = client.lobby.find((p) => p.you);
    // The host may give a guest another colour when its choice is taken.
    if (you && you.color !== this.color) {
      this.color = you.color;
      this.markColor();
    }
    this.taken = new Map(client.lobby.filter((p) => !p.you).map((p) => [p.color, p.name]));
    this.markTaken();

    const head = el('div', 'panel-head');
    head.append(el('span', '', 'Uplink // opérateurs'), el('span', 'panel-index', `${pad(client.lobby.length)} connectés`));
    nodes.push(head);

    const players = testId(el('ul', 'lobby-players'), 'lobby-players');
    client.lobby.forEach((p) => {
      const item = el('li', 'lobby-player');
      item.style.setProperty('--tile', aiCss(p.color));
      const name = p.bot ? `${p.name} · ${BOT_PROFILE_TEXT[p.bot].toLowerCase()}` : p.name;
      item.append(sigil(p.color), el('span', 'lobby-name', name), el('span', 'lobby-ai', persona(p.color).name));
      if (p.host) item.append(el('span', 'lobby-tag', 'hôte'));
      if (p.you) item.append(el('span', 'lobby-tag', 'vous'));
      if (p.bot && botControls) {
        const remove = testId(el('button', 'lobby-remove', '✕'), 'remove-bot');
        remove.type = 'button';
        remove.addEventListener('click', () => client.removeBot(p.name));
        item.append(remove);
      }
      players.append(item);
    });
    nodes.push(players);

    if (botControls) {
      const select = testId(el('select', 'lobby-bot-profile'), 'bot-profile');
      for (const [profile, label] of Object.entries(BOT_PROFILE_TEXT)) {
        const option = el('option', '', label);
        option.value = profile;
        select.append(option);
      }
      select.value = this.botProfile;
      select.disabled = client.stage !== 'lobby';
      // The lobby is rebuilt on every change, so the choice is kept here.
      select.addEventListener('change', () => { this.botProfile = select.value as BotProfile; });
      const add = testId(el('button', 'home-button', 'Ajouter un bot'), 'add-bot');
      add.type = 'button';
      add.disabled = client.stage !== 'lobby';
      add.addEventListener('click', () => client.addBot(this.botProfile));
      const bots = el('div', 'lobby-bots');
      bots.append(select, add);
      nodes.push(bots);
    }

    if (session.kind === 'host') {
      const field = testId(el('input', 'lobby-link'), 'lobby-link');
      field.readOnly = true;
      field.value = link ?? '';
      const copy = el('button', 'home-button', 'Copier le lien');
      copy.type = 'button';
      copy.addEventListener('click', () => {
        field.select();
        void navigator.clipboard?.writeText(field.value).catch(() => {});
      });
      const start = testId(el('button', 'home-button home-button-primary', 'Lancer la partie'), 'lobby-start');
      start.type = 'button';
      start.disabled = client.stage !== 'lobby';
      start.addEventListener('click', () => this.handlers.onStart());
      const share = el('div', 'lobby-share');
      share.append(field, copy);
      nodes.push(share, el('p', 'lobby-note', 'Vous êtes l’hôte : gardez cet onglet ouvert et visible pendant toute la partie.'), start);
    } else if (session.kind === 'guest' && client.stage === 'lobby') {
      nodes.push(el('p', 'lobby-note lobby-waiting', 'En attente de l’hôte…'));
    }

    if (client.stage === 'hostLost' || client.stage === 'refused') this.hideLoading();

    const status = testId(el('p', 'lobby-status'), 'lobby-status');
    let leave: 'home' | 'reconnect' | null = null;
    if (client.stage === 'connecting') {
      status.textContent = hostNotFound ? 'Hôte introuvable. Vérifiez le lien ou réessayez.' : 'Connexion à l’hôte…';
      if (hostNotFound) leave = 'home';
    } else if (client.stage === 'refused' && client.refusedReason) {
      status.textContent = REFUSED_TEXT[client.refusedReason];
      leave = 'home';
    } else if (client.stage === 'hostLost') {
      status.textContent = client.hostError ? HOST_ERROR_TEXT : HOST_LOST_TEXT;
      leave = session.kind === 'guest' ? 'reconnect' : 'home';
    }
    nodes.push(status);
    if (leave) {
      const back = el('button', 'home-button', leave === 'reconnect' ? RECONNECT_TEXT : HOME_TEXT);
      back.type = 'button';
      back.addEventListener('click', () => (leave === 'reconnect' ? location.reload() : location.assign(homeLink(location.href))));
      nodes.push(back);
    }

    this.lobby.replaceChildren(...nodes);
  }
}
