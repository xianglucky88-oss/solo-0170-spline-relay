# Spline Relay

有界有理二次样条密度流。给定单调节点与耦合参数，从基分布取样并算变换后的条件密度；流逆序回收潜变量并抵消 Jacobian。

## 快速运行

在 Node.js 20.20.2 下验证，使用 ESM 和 Node.js 标准库。进入本仓目录即可运行。

```bash
npm run build
npm run demo
```

`npm run demo` 每行输出一条 JSON，包含工作流名和实际结果。合成输入在 `examples/workflows.js`，库入口为 `src/index.js`。

## 输入与运行结果

单调输入和输出节点、正节点导数、条件掩码、仿射参数、基分布、带权观测。

| 工作流 | 单项命令 | 结果 |
| --- | --- | --- |
| 端节点与线性尾 | `npm run demo -- knots` | 节点映到对应值，越界延拓可逆 |
| 多层往返 | `npm run demo -- roundtrip` | 301 个输入误差和行列式残差均小于 1e-8 |
| 数值行列式 | `npm run demo -- jacobian` | 独立差分误差小于 1e-6 |
| 中间层追踪 | `npm run demo -- trace` | 逆序索引准确、行列式抵消 |
| 观测密度 | `npm run demo -- density` | 中心观测的对数密度含正确定标 |
| 确定性抽样与重评分 | `npm run demo -- draws` | 同种子重复且抽样分数与逆评分一致 |
| 混合模型评分 | `npm run demo -- mixture` | 密度和责任度与独立计算一致 |
| 带权似然比较 | `npm run demo -- comparison` | 零权行不计，优势与组件分数对账 |
| 尾部相对分数恢复 | `npm run demo -- tail` | 绝对对数密度溢出为 -Infinity 时仍恢复分量归属与带权优势 |

## 尾部数值范围与相对分数

同一批尾部观测可能让每个库自带流单独报出 `logDensity = -Infinity`（逆变换潜坐标的平方溢出），导致混合的概率域责任度为空、成对比较得到 `NaN` 优势。此时两条聚合入口改为直接使用逆变换坐标与对数雅可比，按

```
log p_A(x) - log p_B(x) = -1/2 · Σ_i (q_Ai² - q_Bi²) + Σ_i log(σ_Bi/σ_Ai) + (logDet_A - logDet_B)
```

的因式分解形式 `-1/2·(q_A-q_B)·(q_A+q_B)` 与指数安全求和计算配对差，再驱动混合 softmax 与带权平均：

- `relativeScore(a, b, observation)` 返回一笔观测上的数值差 `log p_a(x) - log p_b(x)`；`compareObservation(a, b, observation)`（别名 `compareDensityRow` / `compareScores` 等）返回带证据的报告，字段含 `difference`/`delta`/`advantage`、`basis`、`winner`、`status` 与两侧 `latent`/`inverseLogDet`。
- `mixture(components)(observation)` 在原始 LSE 可用时保持原结果；所有分量绝对分数均为 `-Infinity` 时返回 `status: 'recovered'` 与恢复的 `posterior`（以及 `relative` 逐分量对账行）。
- `compareDensity(a, b, samples)` 的 `advantage` 在普通批次上仍等于 `candidate.mean - baseline.mean`；尾部批次改为每行 `relativeScore` 的带权平均，并在 `rows` 中给出每笔观测的差值，便于核对是哪一行影响了结果。零权行沿用跳过规则，全零权与非法权重仍拒绝。
- 相同模型差值严格为 `0`；互换顺序差值严格变号。
- 自定义评分器返回有限 `logDensity` 时仍走原计算路径。若所有可用输入只回传 `-Infinity`/非有限值且没有可恢复的逆坐标证据，入口返回 `status: 'undetermined'`、`ok: false`、`posterior: null`（混合）或 `advantage: NaN`（比较），并在 `undetermined` 中点名无法判定的结论与相关行/分量，不会把信息缺失当作并列或零后验。

`npm test` 运行 `tests/*.test.js` 回归套件。

部署形态为进程内库。项目规格见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。合成演示覆盖公开接口和代表性边界，独立测试套件见 `tests/`。
