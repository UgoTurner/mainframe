export function parseOverride(root: object, assignment: string): { apply(): void; restore(): void } {
  const eq = assignment.indexOf('=');
  if (eq <= 0) throw new Error(`bad --set "${assignment}": expected path=value`);
  const path = assignment.slice(0, eq).split('.');
  const raw = assignment.slice(eq + 1).trim();
  const value = raw === '' ? NaN : Number(raw);
  if (!Number.isFinite(value)) throw new Error(`bad --set "${assignment}": "${raw}" is not a number`);
  let parent = root as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    const next = Object.hasOwn(parent, key) ? parent[key] : undefined;
    if (typeof next !== 'object' || next === null) throw new Error(`bad --set "${assignment}": no object at "${key}"`);
    parent = next as Record<string, unknown>;
  }
  const last = path[path.length - 1]!;
  if (!Object.hasOwn(parent, last) || typeof parent[last] !== 'number') throw new Error(`bad --set "${assignment}": "${path.join('.')}" is not a number in BALANCE`);
  const old = parent[last];
  return { apply: () => { parent[last] = value; }, restore: () => { parent[last] = old; } };
}
