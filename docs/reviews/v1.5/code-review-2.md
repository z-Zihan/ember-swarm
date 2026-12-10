## 逐项判定

原文实际列出 **4 条必须修复、6 条建议修复**，共 10 条；没有第 11 条可评。

1. **部分解决｜阻发。** `Upgrades.ts/rollUpgrades`、`settleHand` 能处理单一保底撞族，但 `protect` 会把同槽约束合成 `prior(x) && rule(x)`。若 C 是唯一已抽中的高稀有新武器、与 B 的点名卡撞族，池中另有低稀有新武器和高稀有奖励，本可分占 A/C，却可能因 C 找不到同时满足两项的卡而退回无约束补位。应允许拆槽重配，并断言最终手牌。
2. **已解决。** `Upgrades.ts/settleHand` 对可移动卡稳定后置缺装卡；`check-card.ts` 顶层用例直接断言 `[a.key,d.key]`，不再只验长度。槽标回退另见 N1。
3. **已解决。** `CardBenefit.ts/cardBenefit` 汇总有效对象后才选一项数值；`check-card.ts` 成对断言有炮塔时显示炮塔、幸存者及射击间隔，无炮塔时显示幸存者及护甲。
4. **部分解决｜阻发。** `LevelUpScreen.ts/benefitLayout`、`drawCard` 设置 10.5 下限并取消横压，四选一也有绘制断言；但超宽时 `split('；')[0]` 直接舍弃条件，测试甚至断言其消失。应将“部分需要”换行或确保说明区实际绘出，并验收该卡而非只验最长数值行。
5. **已解决。** `Upgrades.ts/itemCardKey` 用排序后的全部效果键分族，不再漏副效果；`check-card.ts` 同时验证复合卡异族、纯倍率变体同族。
6. **部分解决｜非阻发。** `Upgrades.ts/settleHand.fill` 已有桶内优先，但 C 用“不以 `passive:` 开头”作首选，与 `rollUpgrades` 的 C 桶包含未见被动不一致，普通武器反而优先。应复用原桶候选，再显式降级。
7. **部分解决｜非阻发。** `check-card.ts` 经 `gun.update`、`SkillSystem.update` 验证了几种真实攻击，但只验弹体数量不等于验属性消费，P16/P17 仍手调 `onVolley`。未见 `ItemBenefit.ts/emitsProjectile` 拆分资格；应在实际齐射入口断言奖励生效，另测技能弹体尺寸。
8. **已解决。** `Projectile.ts/constructor` 保存发射时标记，`World.ts/updateProjectiles` 只在实际转向且有标记时通知；`check-card.ts` 覆盖先发射后拿卡和自带转向的反例。
9. **已解决。** `HUD.ts/noticeBlocked` 仅检查菜单、广播、烬环预警，不再因 Boss 在场或临近而整段暂停。
10. **已解决。** `check-card.ts` 的 `restrict` 小池用例覆盖票根＋书签、撞族、强化＋进化、四选一，并断言槽、计数和消耗；还实际 `apply` 后再抽，不只依赖生产族键自证。以上为静态评审，未运行脚本。

## 新问题

- **N1｜槽标与展示位脱节，阻发。** `Upgrades.ts/settleHand` 排序后整对象回写，缺装 A 与有效 B 换位后会展示为 B、A；若移动契约，还可能把它展示在非 C 位。应保留目标位置的槽标，受硬槽限制的卡不参与非法交换；加带真实槽标的顺序断言。
- **N2｜数值口径变含糊。** `CardBenefit.ts/cardBenefit` 读取的仍是 `itemBonuses`，却把“道具加成”删成“护甲 +0 → +0.03”，易误读为角色总护甲。最小修法是写成“道具护甲”或“道具射击间隔倍率”，不改计算。

修完下列项后可发布（1、4、N1）