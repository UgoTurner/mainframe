import { startGame } from './app/game';
import { startGallery } from './app/gallery';
import { loadProfile, makeRoomCode, roomLink, safeStore, saveProfile } from './app/profile';
import { guarded } from './app/guard';
import { openSession, type Session, type SessionKind } from './app/session';
import { loadSettings } from './app/settings';
import { playIntro } from './intro/intro';
import { Home } from './ui/home';
import './ui/hud.css';
import './ui/home.css';

const JOINED_KEY = 'mainframe.joined';
// The first frames compile the shaders and still stall: the loading screen stays over them.
const LOADED_FRAMES = 3;

function afterFrames(n: number, then: () => void): void {
  requestAnimationFrame(() => (n <= 1 ? then() : afterFrames(n - 1, then)));
}

const params = new URLSearchParams(location.search);
const localStore = safeStore(() => localStorage);
const tabStore = safeStore(() => sessionStorage);

if (params.has('gallery')) startGallery(document.querySelector<HTMLCanvasElement>('#game')!);
else startApp();

function startApp(): void {
  const debug = params.has('debug');
  const net = params.get('net') === 'local' ? 'local' : 'trystero';
  const roomCode = params.get('room')?.trim().toUpperCase() || null;
  const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
  const seed = debug && Number.isFinite(seedParam) ? seedParam >>> 0 : Math.floor(Math.random() * 0x100000000) >>> 0;
  let profile = loadProfile(localStore, Math.random, tabStore);

  const dom = {
    canvas: document.querySelector<HTMLCanvasElement>('#game')!,
    overlay: document.querySelector<HTMLElement>('#hud')!,
  };
  let session: Session | null = null;
  let home: Home | null = null;

  function open(kind: SessionKind, code: string | null): Session {
    const s = openSession({ kind, code, profile, debug, seed, net });
    let built = false, drawn = false;
    const drawnNow = (): void => {
      drawn = true;
      s.client.ready();
      // The host stops waiting after a while: a slow build can end after its go, which no later change would follow.
      if (s.client.started) home?.hide();
      else home?.showWaiting();
    };
    s.client.onChange(guarded('change', () => {
      const stage = s.client.stage;
      if (kind === 'guest' && code !== null && (stage === 'lobby' || stage === 'playing')) tabStore.setItem(JOINED_KEY, code);
      if (stage === 'playing' && !built) {
        built = true;
        // A guest may still be watching the film when the host starts: the build would stall it.
        film?.cut.abort();
        if (!home) {
          startGame(s, dom);
          afterFrames(LOADED_FRAMES, drawnNow);
          return;
        }
        home.showLoading();
        // Let the loading screen paint before the build blocks the page.
        requestAnimationFrame(() => setTimeout(() => {
          startGame(s, dom);
          afterFrames(LOADED_FRAMES, drawnNow);
        }));
      }
      // The loading screen drops once the game has drawn here and the host has started it for everyone.
      if (drawn && s.client.started) home?.hide();
    }));
    s.client.onIntro(guarded('intro', () => {
      if (debug || s.client.stage !== 'lobby') return;
      home?.setPaused(true);
      void intro().then(() => home?.setPaused(false));
    }));
    session = s;
    return s;
  }

  function join(): void {
    if (session || roomCode === null) return;
    home?.showLobby(open('guest', roomCode), null);
  }

  let film: { cut: AbortController; done: Promise<void> } | null = null;
  const intro = (startAt = 0): Promise<void> => {
    if (film) return film.done;
    const { quality, volume } = loadSettings(localStore);
    const cut = new AbortController();
    const done = playIntro(document.body, { color: profile.color, quality, volume, startAt, signal: cut.signal }).then(() => { film = null; });
    film = { cut, done };
    return done;
  };
  // The click that starts a game plays the film first, then hands over to the loading screen.
  let launching = false;
  const launch = (start: () => void): void => {
    if (launching) return;
    launching = true;
    const go = (): void => {
      launching = false;
      home?.showLoading();
      start();
    };
    // Debug runs go straight to their test.
    if (debug) { go(); return; }
    home?.setPaused(true);
    session?.client.requestIntro();
    void intro().then(() => {
      home?.setPaused(false);
      go();
    });
  };
  const showHome = (): void => {
    home = new Home(document.querySelector<HTMLElement>('#home')!, { profile, roomCode, debug }, {
      onCreate: () => {
        if (session) return;
        const code = makeRoomCode(Math.random);
        home?.showLobby(open('host', code), roomLink(location.href, code));
      },
      onJoin: join,
      onSolo: () => { if (!session) launch(() => open('solo', null)); },
      onStart: () => launch(() => session?.client.requestStart()),
      onProfile: (name, color) => {
        profile = { ...profile, name, color };
        saveProfile(localStore, profile, tabStore);
        session?.client.setProfile(name, color);
      },
      onIntro: () => {
        home?.setPaused(true);
        void intro().then(() => home?.setPaused(false));
      },
    });
    if (roomCode !== null && tabStore.getItem(JOINED_KEY) === roomCode) join();
  };

  if (params.has('solo')) {
    open('solo', null);
  } else if (params.has('intro')) {
    // ?intro (or ?intro=<seconds to jump to>) previews the film, then shows the menu.
    void intro(Number.parseFloat(params.get('intro') ?? '') || 0).then(showHome);
  } else {
    showHome();
  }
}
