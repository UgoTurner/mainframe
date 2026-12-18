import type { BuildingKind, ResearchKind, RobotKind } from '../sim/types';

export type IconName = BuildingKind | RobotKind | ResearchKind | 'loop' | 'demolish' | 'electricity' | 'materials' | 'settings';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIZE = 24;
const STROKE = 2;

const BOLT = 'M13 2 5 13.5h6L10 22l9-12h-6.5z';
const TREADS = 'M3 17h18M5 21h14a2 2 0 0 0 0-4H5a2 2 0 0 0 0 4z';

// Paths on a 24×24 grid. A leading '*' fills the shape instead of stroking it.
const PATHS: Record<IconName, string[]> = {
  electricity: [`*${BOLT}`],
  materials: ['M4 8l8-4 8 4-8 4z', 'M4 8v8l8 4 8-4V8', 'M12 12v8'],
  settings: [
    'M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1',
    'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z', 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  ],
  demolish: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 14h10l1-14', 'M10 11v6M14 11v6'],
  loop: ['M20 12a8 8 0 0 1-14 5.3', 'M4 12a8 8 0 0 1 14-5.3', 'M18 2.5v4.2h-4.2', 'M6 21.5v-4.2h4.2'],
  generator: ['M5 4h14v17H5z', 'M8 4V2M16 4V2', '*M13 7l-4.5 6H12l-1 4.5 4.5-6H12z'],
  barricade: ['M2 20h20', 'M4 20 10 6M10 20 4 6M14 20l6-14M20 20 14 6', 'M3 11h18'],
  turret: ['M4 21h16l-2-6H6z', 'M8 15a4 4 0 0 1 8 0', 'M13 11.5 21 6'],
  factory: ['M2 21V11l6 4v-4l6 4V5h4v16z', 'M2 21h20', 'M15 5V2'],
  workshop: ['M14.5 3.5a5 5 0 0 0-5.8 6.6L3 15.8 6.2 19l5.7-5.7a5 5 0 0 0 6.6-5.8l-3 3-2.8-.6-.6-2.8z'],
  worker: [TREADS, 'M7 17v-6h8v6', 'M15 12l4-4 2 2'],
  soldier: [TREADS, 'M6 17v-7h9v7', 'M15 12h7', 'M9 10V7h4'],
  saboteur: ['M9 3v5M15 3v5', 'M6 8h12v4a6 6 0 0 1-12 0z', 'M12 18v4'],
  heavy: [TREADS, 'M4 17v-8h13v8', 'M17 11h5M17 14h5', 'M7 9V6h7v3'],
  pipeline: ['M2 9h20v6H2z', 'M7 9v6M17 9v6'],
  pipewelder: [TREADS, 'M6 17v-6h8v6', 'M14 9h8v4h-8z'],
  turretRange: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', '*M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'],
  turretRate: ['M4 5l7 7-7 7', 'M13 5l7 7-7 7'],
  armor: ['M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z', 'M12 6v12M7.5 10h9'],
};

export function icon(name: IconName): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
  svg.setAttribute('width', String(SIZE));
  svg.setAttribute('height', String(SIZE));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  for (const raw of PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    const filled = raw.startsWith('*');
    path.setAttribute('d', filled ? raw.slice(1) : raw);
    path.setAttribute('fill', filled ? 'currentColor' : 'none');
    path.setAttribute('stroke', filled ? 'none' : 'currentColor');
    path.setAttribute('stroke-width', String(STROKE));
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}
