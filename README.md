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
| 悬殊跨度校准 | `npm run demo -- extreme` | 极端跨度合法加载，可分辨内点往返与对数雅可比相消；分辨率不足的核对被点名 |
| 单层对照追踪 | `npm run demo -- trace-audit` | 逐层坐标/增量与单层执行一致，并按执行方向定位首个偏差层 |

部署形态为进程内库。项目规格见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。合成演示覆盖公开接口和代表性边界，独立测试套件见 `tests/`（`npm test`）。

## 极端跨度与核对分辨率

- `compileSpline` 对相邻节点跨度悬殊（如两侧宽度相差 1e12 以上）仍可编译：弦割与归一化斜率比同时以对数形式保存，普通尺度走原算术快路径，溢出/下溢尺度走带缩放的对数求和路径；闭形式反解失败时退回同一稳定求值器上的二分。
- 两侧坐标都可分辨时，正逆往返还原同一内点，正向与逆向对数雅可比相消；节点映到对应值，值域外侧线性尾的定义（含端点导数与尾斜率一致）不变。
- 逆查询在端点 knot 的机器 epsilon 邻域内对上下游舍入残差做端点对账，避免耦合平移抵消的残差被送入悬殊段的敏感弯钩而产生假的雅可比残差。
- `compareJacobian` 报告 `resolution`（`sufficient` / `insufficientCoordinates` / 每坐标 `status`、输出 ulp 信号、浮点邻点探针）。可用浮点邻点无法提供可靠局部对照时，报告明确指出缺乏分辨率的坐标核对；此时 `roundTrip` 仍返回独立可读的坐标与行列式残差。
- `compareTrace(flow, input, references, { direction })` 与 `auditTraceReport({ input, report, references, direction })` 用单层编译变换（或单层 `createFlow`）按执行顺序复核追踪报告，返回 `firstDeviation { position, index, field, ... }`；`flow.layers` 暴露按配置顺序编译的单层变换。
