// v1.8.0：界面共用同一套叫法。沿用规则表的数字和内部标识，避免在几页上分别抄门槛。
import { CONFIG } from '../game/config';
import type { ContractDef } from '../systems/Contracts';

export function contractGoal(def: ContractDef): string {
  if (def.id === 'scavenger') return `本局击杀 ${CONFIG.contract.totalKills} 只`;
  if (def.id === 'eliteHunter') return `本局打倒 ${CONFIG.contract.eliteKills} 只精英，带特殊能力的也算`;
  // 满编门槛在合约模块内，替换旧说明时只搬原数字；遇到新说明原样显示。
  if (def.id === 'fullKit') return def.description.replace(/^持有 ≥(\d+) 件道具，或被动总等级 ≥(\d+)$/, '道具 $1 件，或升级被动合计 $2 级');
  return def.description;
}

export function fieldText(text: string): string {
  // v1.8.0：广播与升级卡里的关主战不保留英文两侧的空格。
  return text.replaceAll(' Boss 战', '关主战').replaceAll('炮塔', '炮台').replaceAll('宠物', '随从').replaceAll('尸群', '虫群')
    .replaceAll('尸潮', '虫潮').replaceAll('Boss', '关主').replaceAll('本班', '本局');
}
