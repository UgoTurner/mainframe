import { isVisible, type Sight } from '../client/visibility';
import { BALANCE } from '../sim/balance';
import { css, HUMAN_COLOR, NEUTRAL_COLOR, PLAYER_COLORS } from '../client/palette';
import type { EntityView } from '../net/protocol';
import { HUMANS, NEUTRAL } from '../sim/types';
import type { GameMap, Kind, PlayerState } from '../sim/types';

// ship: the Mothership, drawn as a ringed diamond over everything else.
export interface Dot { x: number; y: number; color: string; size: number; ship?: boolean }

const MINIMAP_PX = 160;
const RUIN_COLOR = '#3a3228';
export const DEPOSIT_COLOR = '#ff8a3c';
const GROUND_COLOR = '#14100a';
const FRAME_PX = 8;
const UNITS: readonly Kind[] = ['worker', 'soldier', 'saboteur', 'heavy', 'pipewelder', 'pillard', 'tireur', 'buggy', 'belier', 'pipeline'];
const SIZES: Partial<Record<Kind, number>> = { mainframe: 3, mothership: 7 };
export const MOTHERSHIP_COLOR = '#ffd98a';

function dotColor(owner: number, kind: Kind, players: PlayerState[]): string {
  if (kind === 'deposit') return DEPOSIT_COLOR;
  if (kind === 'mothership') return MOTHERSHIP_COLOR;
  if (owner === HUMANS) return css(HUMAN_COLOR);
  if (owner === NEUTRAL) return css(NEUTRAL_COLOR);
  const p = players.find((q) => q.id === owner);
  return p?.alive ? css(PLAYER_COLORS[p.color]!) : css(NEUTRAL_COLOR);
}

export function minimapDots(sight: Sight, players: PlayerState[], entities: Pick<EntityView, 'owner' | 'kind' | 'x' | 'y'>[]): Dot[] {
  const dots: Dot[] = [];
  for (const e of entities) {
    if (!isVisible(sight, e)) continue;
    const size = SIZES[e.kind] ?? (UNITS.includes(e.kind) ? 1 : 2);
    const half = e.kind === 'mothership' ? BALANCE.kinds.mothership.footprint / 2 : 0;
    dots.push({ x: e.x + half, y: e.y + half, color: dotColor(e.owner, e.kind, players), size, ...(e.kind === 'mothership' ? { ship: true } : {}) });
  }
  return dots;
}

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ruins: HTMLCanvasElement;
  private readonly scale: number;

  constructor(root: HTMLElement, private readonly map: GameMap, onJump: (x: number, y: number) => void) {
    this.scale = MINIMAP_PX / map.size;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hud-minimap';
    this.canvas.width = this.canvas.height = MINIMAP_PX;
    root.append(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.ruins = this.renderRuins();

    const jump = (e: PointerEvent): void => {
      const r = this.canvas.getBoundingClientRect();
      onJump(((e.clientX - r.left) / r.width) * map.size, ((e.clientY - r.top) / r.height) * map.size);
    };
    this.canvas.addEventListener('pointerdown', (e) => { this.canvas.setPointerCapture(e.pointerId); jump(e); });
    this.canvas.addEventListener('pointermove', (e) => { if (this.canvas.hasPointerCapture(e.pointerId)) jump(e); });
  }

  update(dots: Dot[], camera: { x: number; y: number }): void {
    const { ctx, scale } = this;
    ctx.clearRect(0, 0, MINIMAP_PX, MINIMAP_PX);
    ctx.save();
    ctx.beginPath();
    ctx.arc(MINIMAP_PX / 2, MINIMAP_PX / 2, this.map.radius * scale, 0, 2 * Math.PI);
    ctx.clip();
    ctx.drawImage(this.ruins, 0, 0);
    for (const d of dots) {
      if (d.ship) continue;
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x * scale - d.size / 2, d.y * scale - d.size / 2, d.size, d.size);
    }
    for (const d of dots) {
      if (!d.ship) continue;
      const x = d.x * scale, y = d.y * scale, r = d.size;
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.7, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.7, y);
      ctx.closePath();
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.strokeStyle = '#14100a';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, 2 * Math.PI);
      ctx.strokeStyle = d.color;
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(camera.x * scale - FRAME_PX / 2, camera.y * scale - FRAME_PX / 2, FRAME_PX, FRAME_PX);
  }

  private renderRuins(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = MINIMAP_PX;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = GROUND_COLOR;
    ctx.fillRect(0, 0, MINIMAP_PX, MINIMAP_PX);
    ctx.fillStyle = RUIN_COLOR;
    const { size, blocked } = this.map;
    const cell = Math.max(1, Math.ceil(this.scale));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (blocked[y * size + x]) ctx.fillRect(Math.floor(x * this.scale), Math.floor(y * this.scale), cell, cell);
    }
    ctx.fillStyle = MOTHERSHIP_COLOR;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (this.map.arms[y * size + x]) ctx.fillRect(Math.floor(x * this.scale), Math.floor(y * this.scale), cell, cell);
    }
    return c;
  }
}
