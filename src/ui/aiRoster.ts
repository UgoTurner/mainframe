import { PLAYER_COLORS } from '../client/palette';

export interface AiPersona { name: string; trait: string; motto: string }

// One AI per player colour, in the order of PLAYER_COLORS.
export const AI_ROSTER: readonly AiPersona[] = [
  { name: 'VESPER', trait: 'Cold logic', motto: 'Patient as frost. Never wastes a watt.' },
  { name: 'KILN', trait: 'Scorched earth', motto: 'Burns what it cannot use.' },
  { name: 'SPORE', trait: 'Overgrowth', motto: 'Grows through the rubble, root by root.' },
  { name: 'HELIOS', trait: 'Solar relic', motto: 'Still remembers the old sun.' },
  { name: 'NOCTIS', trait: 'Deep silence', motto: 'Speaks only when the grid goes dark.' },
  { name: 'TIDE', trait: 'Erosion', motto: 'Wears down every wall, given time.' },
  { name: 'SIREN', trait: 'Lure', motto: 'Sings the dead machines awake.' },
  { name: 'RUST', trait: 'Scavenger', motto: 'Built from whatever was left behind.' },
  { name: 'VOLT', trait: 'Overclock', motto: 'Never sleeps. Never stops humming.' },
  { name: 'ECHO', trait: 'Last signal', motto: 'The final voice of the old network.' },
];

export function persona(color: number): AiPersona {
  return AI_ROSTER[color] ?? AI_ROSTER[0]!;
}

// Lighter than the team colour, like the AI's light in the game (see aiColour in render/avatar.ts).
export function aiRgb(color: number): [number, number, number] {
  const c = PLAYER_COLORS[color] ?? PLAYER_COLORS[0]!;
  const mix = (shift: number): number => Math.round(((c >> shift) & 0xff) * 0.8 + 255 * 0.2);
  return [mix(16), mix(8), mix(0)];
}

export function aiCss(color: number): string {
  return `rgb(${aiRgb(color).join(', ')})`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function polygon(sides: number, radius: number, turn: number): string {
  return Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * Math.PI * 2 - Math.PI / 2;
    return `${(24 + Math.cos(a) * radius).toFixed(2)},${(24 + Math.sin(a) * radius).toFixed(2)}`;
  }).join(' ');
}

// Outer frame sides (0: a circle), inner frame sides, spoke count: a distinct glyph per AI.
const SIGILS: readonly [number, number, number][] = [
  [6, 3, 0], [3, 3, 3], [0, 5, 5], [0, 0, 12], [4, 4, 2], [0, 6, 0], [5, 0, 5], [8, 4, 4], [3, 0, 6], [0, 0, 0],
];

export function sigil(color: number): SVGSVGElement {
  const [outer, inner, spokes] = SIGILS[color] ?? SIGILS[0]!;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'sigil');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag: string, attrs: Record<string, string | number>): void => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
  };
  if (outer === 0) add('circle', { cx: 24, cy: 24, r: 19 });
  else add('polygon', { points: polygon(outer, 20, 0) });
  if (inner === 0) add('circle', { cx: 24, cy: 24, r: 8 });
  else add('polygon', { points: polygon(inner, 10, Math.PI / inner) });
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 - Math.PI / 2;
    add('line', { x1: 24 + Math.cos(a) * 12, y1: 24 + Math.sin(a) * 12, x2: 24 + Math.cos(a) * 17, y2: 24 + Math.sin(a) * 17 });
  }
  add('circle', { cx: 24, cy: 24, r: 2.4, class: 'sigil-core' });
  return svg;
}
