1. **第 1 条：仍部分解决｜阻发。** `Upgrades.ts/settleHand` 能通过 `split` 用例，但 C 拆槽后仍贪心抽高稀有卡：若候选有高稀有奖励和联动武器，而该武器与 A 唯一可补的新武器同族，C 抽中武器就会漏保底，尽管“C 奖励、A 新武器”有解。最小修法是暂定 C 候选，另一槽兑现失败就回试；补一例固定先抽冲突候选的最终手牌断言。
2. **第 4 条：已解决。** `LevelUpScreen.ts/benefitLayout、drawCard` 在目标四选一布局保留了受益对象和条件，`check-card.ts` 直接断言条件卡的实际绘制文本。
3. **N1：已解决。** `Upgrades.ts/settleHand` 收集和回写使用同一 `movableAt` 判定，契约、固定卡及已兑现的保底不动，其余卡继承目标槽标。
4. **N2：已解决。** `CardBenefit.ts/cardBenefit` 明示“道具护甲”等来源，不再把道具增量写得像角色总值。
5. **第 6 条：已解决。** `Upgrades.ts/settleHand.fill` 将未拥有被动纳入 C 首选，并与 `rollUpgrades` 共用联动判定，首选为空才跨桶。

**回退检查（静态）：** 交换只回写当前索引，不改变后续索引的可移动性，故取出数与回写数一致；未见交换导致非法换位、减卡或死循环。另有一处条件性崩溃风险：`Upgrades.ts/rollUpgrades` 若 `result.indexOf(c[0])` 为 `-1`，`boostLocks.add(result[high.index]!.key)` 会读空；diff 未证明该路径可达，建议仅在索引非负时构造 `high`。

修完下列项后可发布（第 1 条）