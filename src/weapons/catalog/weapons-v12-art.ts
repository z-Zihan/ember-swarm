/**
 * v1.3.x 出图的 weapons-v12 武器（120 / 400）：public/weapons/<id>.webp，与 v0.9 的 156 把同一规格
 * （128×128 透明底 WebP，卡片 / HUD 用；局内浮游炮仍用 wmodels 母模）。
 * 挑选顺序：出处幕升序（第 0 幕先遇到）→ 稀有度升序 → id；其余 280 把仍走母模组合图标
 * （见 weaponSprites.drawComposedWeapon），补图时把 id 加进这张表即可。
 */
export const V12_SPRITE_IDS: readonly string[] = [
  'g_aura_13', 'g_aura_17', 'g_aura_18', 'g_aura_28',
  'g_aura_32', 'g_aura_35', 'g_beam_14', 'g_beam_16',
  'g_beam_18', 'g_beam_20', 'g_beam_22', 'g_beam_26',
  'g_beam_29', 'g_beam_30', 'g_beam_33', 'g_beam_40',
  'g_bolt_15', 'g_bolt_19', 'g_bolt_20', 'g_bolt_23',
  'g_bolt_24', 'g_bolt_26', 'g_bolt_27', 'g_bolt_30',
  'g_bolt_36', 'g_bolt_38', 'g_bolt_40', 'g_bolt_42',
  'g_bolt_43', 'g_bolt_50', 'g_boomerang_14', 'g_boomerang_18',
  'g_boomerang_19', 'g_boomerang_21', 'g_boomerang_26', 'g_boomerang_28',
  'g_boomerang_29', 'g_boomerang_32', 'g_boomerang_34', 'g_boomerang_35',
  'g_boomerang_36', 'g_burst_15', 'g_burst_19', 'g_burst_20',
  'g_burst_22', 'g_burst_28', 'g_burst_31', 'g_chain_13',
  'g_chain_15', 'g_chain_17', 'g_chain_29', 'g_chain_30',
  'g_chain_35', 'g_chain_36', 'g_chain_39', 'g_lob_21',
  'g_lob_27', 'g_lob_32', 'g_lob_34', 'g_lob_35',
  'g_lob_39', 'g_missile_14', 'g_missile_16', 'g_missile_17',
  'g_missile_21', 'g_missile_26', 'g_missile_27', 'g_missile_30',
  'g_missile_35', 'g_missile_37', 'g_missile_39', 'g_missile_41',
  'g_nova_14', 'g_nova_20', 'g_nova_23', 'g_nova_25',
  'g_nova_29', 'g_nova_34', 'g_nova_35', 'g_nova_39',
  'g_nova_40', 'g_nova_43', 'g_orbit_15', 'g_orbit_16',
  'g_orbit_22', 'g_orbit_25', 'g_orbit_27', 'g_orbit_30',
  'g_orbit_33', 'g_orbit_36', 'g_orbit_41', 'g_summon_13',
  'g_summon_16', 'g_summon_27', 'g_summon_30', 'g_summon_36',
  'g_summon_37', 'g_summon_38', 'g_summon_42', 'g_summon_43',
  'g_summon_45', 'g_summon_47', 'g_summon_51', 'g_turret_09',
  'g_turret_11', 'g_turret_18', 'g_turret_22', 'g_turret_24',
  'g_turret_26', 'g_turret_27', 'g_turret_31', 'g_turret_34',
  'g_zone_15', 'g_zone_16', 'g_zone_18', 'g_zone_24',
  'g_zone_31', 'g_zone_33', 'g_zone_36', 'g_zone_40',
];
