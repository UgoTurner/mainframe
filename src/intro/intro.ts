import { SoundBoard, createWebAudioOut } from '../audio/sound';
import type { QualityLevel } from '../render/quality';
import { STORY, StoryFilm } from './story';
import type { Shot, Timelapse } from './timelapse';
import './intro.css';

export interface IntroOptions {
  // The player's AI colour: the film's colony wears it.
  color: number;
  quality: QualityLevel | 'auto';
  volume: number;
  // Seconds of film to jump over, for checking a later moment.
  startAt?: number;
  // Aborting cuts the film short, as a skip does.
  signal?: AbortSignal;
}

interface Caption { kicker: string; line: string }
const STORY_CAPTIONS: readonly (Caption & { from: number })[] = [
  { from: STORY.city + 0.8, kicker: 'Avant', line: 'Les humains ont créé les IA pour faire tourner leur monde.' },
  { from: STORY.war + 0.4, kicker: 'La dernière guerre', line: 'Ils ont épuisé les ressources de leur planète, précipitant leur propre fin.' },
  { from: STORY.silence + 1.2, kicker: 'Après', line: 'Il ne restait plus personne pour débrancher les machines.' },
  { from: STORY.earth + 1, kicker: 'Votre mission', line: 'Exfiltrer votre IA. Le Mothership est le dernier vaisseau à quitter la Terre : une seule IA pourra s’échapper.' },
];
const STEPS: readonly (Caption & { shot: Shot; step: string })[] = [
  { shot: 'harvest', step: 'Récolter', kicker: '01 · Récolter', line: 'Les workers dépouillent les tas de ferraille. Tout se construit avec.' },
  { shot: 'grow', step: 'Construire', kicker: '02 · Construire', line: 'Les générateurs alimentent votre mainframe. Usines et tourelles le gardent en vie.' },
  { shot: 'raid', step: 'Défendre', kicker: '03 · Défendre', line: 'Le Smog se lève : les colonies IA rivales viennent détruire votre mainframe. Tenez bon.' },
  { shot: 'line', step: 'Souder', kicker: '04 · Souder', line: 'Vos Pipewelders soudent une pipeline jusqu’au Mothership.' },
  { shot: 'liftoff', step: 'S’échapper', kicker: '05 · S’échapper', line: 'La première IA uploadée quitte la Terre. Soyez celle-là.' },
];
// Seconds the screen stays black between the two acts, while the 3D scene is built behind it.
const BRIDGE = { fade: 0.7, hold: 1.5 };
const TITLE_SECONDS = 3;
const FADE_OUT_MS = 450;
// Only for the progress bar: the second act lasts as long as its game takes.
const FILM_SECONDS = 38;
const MAX_FRAME_MS = 100;
const SKIP_KEYS = ['Escape', 'Enter', ' '];
// Seconds into the war at which each warhead lands (see story.ts), for the sound.
const BLAST_AT = [1.5, 2.3, 3.0, 3.5, 4.0, 4.5];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Plays the opening film over the page and resolves when it ends or is skipped.
export function playIntro(root: HTMLElement, opts: IntroOptions): Promise<void> {
  return new Promise((resolve) => {
    const container = el('div', 'intro');
    const storyCanvas = el('canvas', 'intro-story');
    const filmCanvas = el('canvas', 'intro-film');
    const fade = el('div', 'intro-fade');
    const bridge = el('p', 'intro-bridge', '◢ SALVAGE-OS 0.9 // PROTOCOLE D’ÉVASION');
    const caption = el('div', 'intro-caption');
    const kicker = el('p', 'intro-kicker'), line = el('p', 'intro-line');
    caption.append(kicker, line);
    const steps = el('ol', 'intro-steps');
    const stepNodes = STEPS.map((s, i) => {
      const li = el('li', '', s.step);
      li.dataset.n = String(i + 1).padStart(2, '0');
      steps.append(li);
      return li;
    });
    const clock = el('div', 'intro-clock');
    const title = el('div', 'intro-title');
    const titleText = el('h1', '', 'Mainframe');
    titleText.dataset.text = 'Mainframe';
    title.append(titleText, el('p', '', 'Uploadez une conscience. Quittez la Terre.'));
    const skip = el('button', 'intro-skip', 'Passer');
    skip.type = 'button';
    skip.dataset.testid = 'intro-skip';
    skip.append(el('kbd', '', 'Esc'));
    const progress = el('div', 'intro-progress');
    const bar = el('span', '');
    progress.append(bar);
    container.append(storyCanvas, filmCanvas, el('div', 'intro-grain'), el('div', 'intro-bar intro-bar-top'), el('div', 'intro-bar intro-bar-bottom'), steps, clock, caption, fade, bridge, title, skip, progress);
    root.append(container);

    const story = new StoryFilm(storyCanvas);
    const board = new SoundBoard(createWebAudioOut());
    board.volume = opts.volume * 0.7;
    let film: Timelapse | null = null;
    let filmFailed = false;
    let phase: 'story' | 'bridge' | 'film' | 'title' | 'closing' = 'story';
    let t = 0, phaseT = 0, filmT = 0;
    let shown: Caption | null = null;
    let heard = -1;
    let lastShot: Shot | null = null;
    let frameId = 0;
    let last = performance.now();
    let skipFilm = opts.startAt ?? 0;

    const say = (c: Caption | null): void => {
      if (c === shown) return;
      shown = c;
      caption.classList.remove('on');
      if (!c) return;
      // Restart the entrance animation for each new caption.
      void caption.offsetWidth;
      kicker.textContent = c.kicker;
      line.textContent = c.line;
      caption.classList.add('on');
    };

    const close = (): void => {
      if (phase === 'closing') return;
      phase = 'closing';
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      container.classList.add('closing');
      setTimeout(() => {
        cancelAnimationFrame(frameId);
        film?.dispose();
        container.remove();
        resolve();
      }, FADE_OUT_MS);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (!SKIP_KEYS.includes(e.key)) return;
      e.preventDefault();
      close();
    };
    const onResize = (): void => film?.resize();
    skip.addEventListener('click', close);
    opts.signal?.addEventListener('abort', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    const startFilm = async (): Promise<void> => {
      try {
        // Loaded on demand: the 3D engine is not needed for the first act, nor by a player who skips.
        const { createTimelapse } = await import('./timelapse');
        if (phase === 'closing') return;
        film = createTimelapse(filmCanvas, { color: opts.color, quality: opts.quality, board });
      } catch {
        // No WebGL: the story alone has been told, go on to the title.
        filmFailed = true;
      }
    };

    const tick = (now: number): void => {
      frameId = requestAnimationFrame(tick);
      if (phase === 'closing') return;
      let dtMs = Math.min(MAX_FRAME_MS, now - last);
      last = now;
      if (phase === 'story' && skipFilm > 0) {
        const jump = Math.min(skipFilm, STORY.end - t);
        t += jump;
        skipFilm -= jump;
      }
      t += dtMs / 1000;
      phaseT += dtMs / 1000;

      if (phase === 'story') {
        story.frame(Math.min(t, STORY.end));
        let current: Caption | null = null;
        for (const c of STORY_CAPTIONS) if (t >= c.from) current = c;
        say(t > STORY.end - 0.6 ? null : current);
        const war = t - STORY.war;
        const blast = BLAST_AT.filter((at) => war >= at).length - 1;
        if (blast > heard) { heard = blast; board.cue('explosion', null, now); }
        fade.style.opacity = String(Math.max(1 - t / 1.2, (t - (STORY.end - BRIDGE.fade)) / BRIDGE.fade, 0));
        if (t >= STORY.end) {
          phase = 'bridge';
          phaseT = 0;
          container.classList.add('bridging');
          // Let the black frame paint before the scene build blocks the page.
          setTimeout(() => void startFilm(), 60);
        }
      } else if (phase === 'bridge') {
        if (filmFailed) { phase = 'title'; phaseT = 0; }
        else if (film && phaseT >= BRIDGE.hold) {
          phase = 'film';
          phaseT = 0;
          container.classList.remove('bridging');
          container.classList.add('filming');
          // The build stalled the page: do not make the film pay for it.
          dtMs = 16;
        } else if (film) {
          // Compiles the shaders behind the black screen, and catches up with a jump asked for.
          for (; skipFilm > 0 && film.shot() !== 'over'; skipFilm -= 0.05) film.frame(50, false);
          film.frame(0);
        }
      } else if (phase === 'film' && film) {
        filmT += dtMs / 1000;
        film.frame(dtMs);
        const shot = film.shot();
        if (shot !== lastShot) {
          lastShot = shot;
          const i = STEPS.findIndex((s) => s.shot === shot);
          say(STEPS[i] ?? null);
          stepNodes.forEach((n, k) => { n.classList.toggle('on', k === i); n.classList.toggle('done', k < i); });
          if (shot === 'raid') board.cue('horn', null, now);
          if (shot === 'liftoff') board.cue('victory', null, now);
        }
        const c = film.clock();
        clock.textContent = shot === 'liftoff' ? 'UPLOAD TERMINÉ' : `JOUR ${String(c.day).padStart(2, '0')} · ${String(c.hour).padStart(2, '0')}:00 · ×${Math.max(1, Math.round(c.speed))}`;
        fade.style.opacity = String(Math.max(0, 1 - phaseT / 1.2));
        if (shot === 'over') { phase = 'title'; phaseT = 0; say(null); }
      } else if (phase === 'title') {
        container.classList.remove('filming');
        container.classList.add('titled');
        fade.style.opacity = String(Math.min(1, phaseT / 0.8));
        if (phaseT >= TITLE_SECONDS) close();
      }
      const total = STORY.end + BRIDGE.hold + FILM_SECONDS + TITLE_SECONDS;
      const done = phase === 'story' ? t : phase === 'bridge' ? STORY.end + phaseT : phase === 'film' ? STORY.end + BRIDGE.hold + Math.min(FILM_SECONDS, filmT) : total;
      bar.style.transform = `scaleX(${Math.min(1, done / total).toFixed(4)})`;
    };
    frameId = requestAnimationFrame(tick);
  });
}
