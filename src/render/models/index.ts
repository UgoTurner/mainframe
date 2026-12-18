import type { Kind } from '../../sim/types';
import { deposit, mainframe, socket } from './base';
import { barricade, factory, generator, turret, workshop } from './buildings';
import { belier, buggy, pillard, tireur } from './humans';
import type { Model } from './kit';
import { mothership, pipeline } from './race';
import { heavy, pipewelder, saboteur, soldier, worker } from './robots';

const BUILDERS: Record<Kind, () => Model> = {
  mainframe,
  socket,
  deposit,
  generator,
  barricade,
  factory,
  turret,
  workshop,
  worker,
  soldier,
  saboteur,
  heavy,
  buggy,
  belier,
  pillard,
  tireur,
  pipeline,
  pipewelder,
  mothership,
};

export function buildModel(kind: Kind): Model {
  return BUILDERS[kind]();
}
