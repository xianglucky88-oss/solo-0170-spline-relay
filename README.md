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

部署形态为进程内库。项目规格见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。合成演示覆盖公开接口和代表性边界，独立测试套件后续建设。
