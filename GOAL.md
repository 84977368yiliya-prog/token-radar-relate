# Goal: Neo4j Relate 黑客松 — token-radar-relate

## 比赛
- 比赛：Relate by Neo4j 黑客松（https://relate.devpost.com）
- 截止：2026-12-11 18:00 PST = **2026-12-12 10:00 AWST**
- 奖品（硬件，无现金）：第 1 名 Mac Studio M5 Max 64GB/1TB（约 $3,799）；第 2 名 Mac mini M6；第 3 名 Mac mini M6
- 参赛资格（已核查 2026-11-30）：中国大陆居民可以参赛；奖品可寄大陆，运费 Neo4j 出，进口税自付（约 $500–900，Yang 已确认可垫付）
- 规则要点：只接受 2026-11-11 之后开始的新项目；可复用自己的旧代码（提交时必须披露）；必须有意义地使用 Relate 嵌入式图数据库，留一个评委可检查的持久化 Relate 数据；提交需 Devpost 注册、公开 GitHub 仓库（topic `relate`）、README 安装说明、1–2 分钟演示视频
- 评分（100 分）：Relate 图关系用法 30、功能完整 25、实用 20、文档 15、创意 10

## 项目
- 仓库：`token-radar-relate`（GitHub 84977368yiliya-prog，公开）
- 创意：把 token-radar 的实时排名放进图里——协议是节点，链/类别/关联协议是边，用图查询回答“哪个没发币的协议最可能发币”，并给出图路径解释（不是黑盒分数）
- 复用（已披露）：token-radar-01 的 radar-2 排名逻辑 + 实时 DefiLlama 拉取脚本（自己写的代码，见 README 的 Reused code 一节）。图层、仓库、演示视频全部是比赛期间新做的
- 技术：Node.js 零依赖拉取 + 排名；Relate CLI（v1.4.0）建图查图；持久化 store 在 `data/relate-store`

## 进度
- [x] Day 1（11-30）：Relate CLI v1.4.0 安装并跑通 quickstart（持久化 store 写读验证通过）；实时拉取移植成功（9,135 个协议 → 262 行，前五 Veda/Sentora/Steakhouse/USDD/Gauntlet）；图构建脚本完成，持久化 store 生成并可查（423 节点、1,331 关系、66 条 RELATED_TO，3 个招牌查询只读验证通过）；本地 git 已提交 c7c6bc1
- [x] Day 2（11-30 当天做完）：Yang 建了公开空库；Muse 通过 GitHub App 的 push-files 把 15 个文本文件推上去了（commit b9a8f3b3，已核对远程 README 一致）。**未推的 2 个二进制数据文件**：data/relate-store/nodes/*.parquet 和 relationships/*.parquet（push-files 只收 UTF-8 文本，传不了二进制）——README 已改实话：store 由两条重建命令生成，评委照着跑就能看到完整图。topic `relate` 已加（2026-11-30 13:59 核实：按 topic:relate 搜得到本仓库）。
- [x] Day 3–4（11-30 当天做完）：3 条招牌查询打磨并只读重验通过，结果与 Day 1 一致（前五 Veda/Sentora/Steakhouse/USDD/Gauntlet 不变；Veda 邻居 Upshift、Mellow Core、Lagoon、IPOR Fusion、Solv Strategies 不变；Veda 13 条链、+1.9% 7 日涨幅）。打磨点：金额统一换算成百万美元（保留 1 位小数）、查询 2 加了 shared_chains（共同链数）、查询 3 加了 TVL 和 7 日涨幅、每条查询加了中文注释（回答什么问题）。截图 3 张在 screenshots/（query-1-top10.png、query-2-neighbours.png、query-3-why-veda.png，1240px 宽，PIL 渲染，已目视检查字清楚、无截断）；截图 PNG 是二进制文件，push-files 传不上去，只留在本地，Devpost 提交时由 Yang 直接上传图片。改动已同步到远程。
- [x] Day 5–6（11-30 当天做完）：查询 CLI `scripts/query.mjs`（零依赖；`top10` / `neighbours [名字]` / `why [名字]`，默认 #1 协议，名字不区分大小写，`--json` 输出原始 JSON；三个命令都跑通、结果与 queries.cypher 一致；边界情况已测：默认参数、未知协议报错退出 1、`--help`、top-50 外/无同类邻居时给说明不打空表）+ 演示前端 `index.html`（静态页，直接双击打开，无后端；由 `scripts/build-demo.mjs` 从 out/board.json 生成，数字全来自榜单；含 Top 10 表、三个查询卡片、截图引用；HTML 结构校验通过，Top 10 名字齐全）。改动已同步到远程，commit 2e75a794（19 个文本文件；.parquet 和 .png 二进制文件按惯例不推）。
- [x] Day 7（11-30 当天做完）：README 终稿重写——先决条件（Node 18+、Relate CLI 安装）放到最前，单一标准 Quickstart（装 CLI → 拉数据 → 建图 → 查图/CLI → 生成演示页），删掉原来两处重复的 fetch/build 命令；store 与截图如实改成“生成、不随仓库发”（二进制数据文件和 PNG 都不进仓库）；截止时间补了 AWST（2026-12-12 10:00）；复用披露核对无误。
- [x] Day 8（11-30 当天做完）：全新 clone 端到端演练（/tmp/relate-rehearsal，演练后已删），**全程跑通**：① git clone（head d020dac5）✓；② 全新 HOME 下跑官方安装脚本装 Relate CLI v1.4.0，校验 OK，`RETURN 1 + 2` 得 3 ✓；③ `fetch-rank.mjs` 实时拉取 262 行，前五 Veda $550.7M / Sentora $374.8M / Steakhouse $355.0M / USDD $335.6M / Gauntlet $242.8M（与 Day 1 一致，Gauntlet 小幅波动属实时数据正常变化）✓；④ `build-graph.mjs` 建图：262 协议、127 链、1,331 关系、66 条 RELATED_TO，与 Day 1 完全一致 ✓；⑤ 三个 CLI 查询全通（top10 / neighbours Veda / why Veda），邻居 5 个不变，Solv Strategies 排名由 #40 微变为 #41（实时数据）✓；⑥ `build-demo.mjs` 生成 index.html，数字与新榜单一致（日期取自 board.json，不是写死的）✓；⑦ 截图渲染：`--markdown` 三条原始 Cypher 也跑通，render.py 出图 1240px。**演练中发现并修了一个 bug**：`screenshots/render.py` 把 PNG 存到调用者的当前目录，而不是 screenshots/（全新 clone 下 `python3 screenshots/render.py` 会把图写到仓库根目录，index.html 找不到）——已修：输出路径固定到脚本所在目录；页脚日期/行数改从 out/board.json 取（原来写死 2026-11-30 / 262 行）；“Chains (13)”改按实际条数算；7 日涨幅负值不再印成 “+-7.1%”。修复后重测：三张图正确落到 screenshots/，目视检查 query-3 图干净无截断。改动已同步到远程。
- [ ] Day 9：Yang 录演示视频
- [ ] Day 10–12：Devpost 提交草稿 → 正式提交

## Yang 本人要做的事
- 在 GitHub 上手动创建空仓库 `token-radar-relate`（公开），然后按报告里的命令推上去
- 注册 Devpost 账号并提交
- 录 1–2 分钟演示视频
- 获奖后填收件地址和税务文件
