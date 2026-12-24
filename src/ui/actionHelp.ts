import { BALANCE } from '../sim/balance';
import type { Action } from './hud';

const K = BALANCE.kinds;
const R = BALANCE.research;
const percent = (factor: number): number => Math.round(Math.abs(1 - factor) * 100);

// What each button does, for a player who has never built one. Numbers come from the balance so they never drift.
const HELP: Record<Action['kind'] | 'loop' | 'demolish', string> = {
  generator: `Convertit la ferraille en courant : +${BALANCE.generatorIncome} d’électricité par seconde pour la colonie. ${BALANCE.generatorCap} au maximum.`,
  barricade: `Rempart de ferraille à bas coût (${K.barricade.hp} PV). Il coupe la route à l’ennemi et le fixe sous votre feu. Interdit au contact d’une pipeline.`,
  turret: `Défense autonome : engage tout robot ennemi à moins de ${K.turret.range} m. Ceinturez votre mainframe : s’il tombe, vous êtes déconnecté.`,
  factory: 'Assemble vos robots de combat : les Warbots, puis les Warbot Lords dès qu’un Workshop est en service.',
  workshop: 'Développe des mises à jour pour vos Turrets et vos robots. Débloque le Warbot Lord à la Factory.',
  worker: 'Récolte la ferraille, construit et répare tout, mainframe compris. Clic droit sur un tas pour l’envoyer récolter.',
  soldier: `Deux miniguns, ${K.soldier.range} m de portée. L’ossature de votre ligne de défense.`,
  saboteur: 'Retiré du service.',
  heavy: `Une fournaise sur chenilles : ${K.heavy.hp} PV, ${K.heavy.damage} dégâts par tir. Exige un Workshop.`,
  pipeline: `Un tuyau de conduite (${K.pipeline.cost.materials} de ferraille), soudé par les Pipewelders ; plus les colonies sont nombreuses, plus chaque tuyau est long. Il doit toucher votre Sacred Relay ou votre ligne ; faites glisser pour en tracer une rangée. Atteignez le Mothership pour uploader le mainframe et quitter la Terre.`,
  pipewelder: 'Le seul robot capable de souder et de réparer la pipeline. Disponible dès que le Smog se lève. Cliquez sur votre Sacred Relay, la dalle lumineuse près du mainframe, pour suivre l’avancée de la ligne.',
  turretRange: `Vos Turrets frappent ${percent(R.turretRange.factor)} % plus loin.`,
  turretRate: `Vos Turrets tirent ${Math.round(1 / R.turretRate.factor)} fois plus vite.`,
  armor: `Vos robots encaissent ${percent(R.armor.factor)} % de dégâts en moins.`,
  demolish: `Démantèle d’un coup les Barricades sélectionnées et récupère ${Math.floor(K.barricade.cost.materials * BALANCE.demolishRefund)} de ferraille par unité. La touche Suppr fait de même.`,
  loop: 'La Factory relance ce robot en boucle tant que vos ressources suivent. Clic droit au sol pour fixer le point de ralliement.',
};

export function actionHelp(action: Pick<Action, 'command' | 'kind'>): string {
  return HELP[action.command === 'toggleLoop' ? 'loop' : action.command === 'demolish' ? 'demolish' : action.kind];
}
