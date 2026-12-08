<p align="right"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<h1 align="center">
  <img src="docs/agents/readme-banner.svg" alt="agent-scaffold" width="100%">
</h1>

<p align="center">
  <strong>为已有仓库装配一套共同的代理工作方式。</strong><br>
  从带版本的模板出发，装配项目规则、工作流技能和检查工具。
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#按需选择资产">资产指南</a> ·
  <a href="#证据与边界">证据与边界</a> ·
  <a href="#工作流程">工作流程</a> ·
  <a href="README.md">English</a>
</p>

---

`agent-scaffold` 为你已有的仓库添加代理资产，提供模板以及供兼容宿主执行的装配指令。应用代码和语言栈由目标项目决定。

| 项目上下文 | 任务工作流 | 验证工具 |
| --- | --- | --- |
| 项目规则、领域术语与票据惯例。 | 29 份原生技能与阶段技能。 | 机械门禁、装配回检与可选的浏览器验证。 |
| [代理模板](templates/agents/SLOTS.md) | [能力矩阵](skills/workflow/CAPABILITIES.json) | [真实装配案例](docs/agents/assembly-case.md) |

已有自著文件不会被静默覆盖。可选钩子和校验器默认关闭。运行辅助资产默认只读；合并执行器需要单独开启，并提供控制面凭据。

## 快速开始

### 1. 让宿主发现 setup 技能

需要 Git、Node.js 24，以及能发现本地技能的代理宿主。安装器与仓库检查使用内建模块，无需安装第三方依赖。

从本仓库根目录运行：

```sh
node scripts/install-skills.mjs
```

[安装器](scripts/install-skills.mjs) 将 `setup` 复制到用户级 `.agents/skills/` 目录，从脚本自身位置识别模板仓，并把实际来源写入安装副本。无需手工改路径或创建 junction。若宿主只从其他目录发现技能，见下方 `--target` 说明。

在**新会话**中检查技能是否被发现。安装输出会列出真实源目录与目标目录；文件安装成功不等于宿主已经发现。

### 2. 在目标仓库发起装配

打开目标项目中的代理会话，调用：

```text
/setup agents
```

这是**代理会话命令**，不是 shell 可执行程序。技能会扫描目标仓、提出项目取值、展示文件碰撞，再写入已批准的变更。

装配内容包括根规则、薄引用 `CLAUDE.md`、工作流与领域文档、原生工作流包和阶段技能。装配后的 `.agents/skills/` 随目标仓库分发，其余本地过程数据保持忽略。

### 3. 核对装配结果

运行目标项目已确认的门禁，再检查宿主能否发现资产。装配报告分别记录文件写入、宿主发现、依赖就绪与真实运行结果。

> 文件已落盘，不代表宿主已经可用；机械门禁通过，也不代替真实代理会话验收。

**状态对照**

| 状态 | 由什么证明 | 不能证明什么 |
| --- | --- | --- |
| 文件写入 | 装配报告的文件清单与哈希 | 宿主能发现技能 |
| 宿主发现 | 新会话能加载入口技能 | 技能行为正确 |
| 依赖就绪 | 目标门禁退出 0 | 真实代理工作可用 |
| 真实运行 | 一次真实任务的可观察结果 | 任何未运行路径 |

**失败出口**

- 安装器冲突（内容不同、多出文件或已有链接）：报告冲突并停止，没有强制覆盖。
- 源分支不是 `main`，或源含未提交改动：装配停止等待确认，印章记为实际提交并带 `+dirty`。
- 门禁失败：按 dirty inventory、槽位取值缺失或配置缺失分类报告，不把失败重标为通过。

<details>
<summary><strong>预览、其他技能目录与可选阶段技能</strong></summary>

先预览计划，不创建文件：

```sh
node scripts/install-skills.mjs --dry-run
```

宿主若只从其他目录发现技能，把该目录作为绝对路径传入；`~` 会展开，占位符不会：

```sh
node scripts/install-skills.mjs --target "$HOME/.claude/skills"
```

`.agents/skills/` 是本脚手架的规范个人根目录。只扫描 `~/.claude/skills/` 的宿主必须用 `--target` 装到那里（或保留链接），否则技能不会被发现。

`/setup agents` 已经把阶段技能复制到目标项目。若还需要全局阶段命令：

```sh
node scripts/install-skills.mjs --stages
```

安装器先检查整批目标再写入。内容相同则跳过；文件不同、多出文件或已有技能链接时，报告冲突并停止，没有强制覆盖选项。

安装的是副本，不是实时链接。请保留模板源目录；源更新后重新预览并处理差异。安装器不会升级已装配进项目的资产，也不替代需要项目判断的装配过程。

若你用过旧的 junction 安装方式，重装前只移除已确认的 junction 本身。不要移除它指向的目标，那可能是模板源或原技能目录。Windows 上对链接用不带 `-Recurse` 的 `Remove-Item <junction>`。如果旧的 `.claude/skills/` junction 指向 `.agents/skills/<name>/`，在该处重装真实副本后链接路径仍可用。

</details>

## 按需选择资产

从 `/setup agents` 开始，其他资产按目标项目需要添加。各阶段命令的完整约定见 [setup 技能](skills/setup/SKILL.md)。

| 命令 | 装配内容 | 启用边界 |
| --- | --- | --- |
| `/setup agents` | 项目规则、文档、原生工作流包和阶段技能。 | 写入前提出取值并审查碰撞。 |
| `/setup validator` | 机械校验器与选定的判定件。 | 默认关闭；配置后运行门禁和自测。 |
| `/setup hooks` | 项目侧与宿主侧钩子。 | 默认关闭；合并配置，不自动设置 `core.hooksPath`。 |
| `/setup verify` | 浏览器验证技能、用例与 CDP 驱动。 | 连接已有浏览器；证据写入 `.scratch/verify/`。 |
| `/setup runtime` | 授权评估器与平台观察器。 | 默认只读；合并执行器需要显式开启、密钥和授权重验证。 |
| `/setup skill <name>` | 一份技能骨架。 | 创建选定的技能资产。 |
| `/setup plugin <name>` | 插件清单与技能目录。 | 创建选定的插件骨架。 |

原生工作流包覆盖路由、研究、架构、诊断、实现辅助、评审、写作与上下文恢复，自包含且不下载外部工作流包。原生技能使用英文；目标项目的治理文档可以采用项目选定的语言。

### 装配进已有项目

当目标仓已有 `AGENTS.md`、`CLAUDE.md` 或更早的装配产物时，`/setup agents` 按五种状态处理每个文件：new、current、stale（旧来源印章报差异并停止）、dirty（`+dirty` 印章需要新的已批准差异）、collision（自著或未跟踪文件生成吸收/未吸收草案，逐文件批准前不写入）。已跟踪文件为 dirty，或目标路径上是未跟踪文件时，tracked-clean 门会在任何写入前停止。

`node scripts/check-assembly.mjs <目标项目>` 只读比较带印章的章节：退出码 `1` 表示漂移，`2` 表示印章来源不可读；它不修改目标项目。

四类停止已在一次性副本上实测通过且零装配写入；向已有自著文件的项目做真实装配未运行。

### runtime 资产

`/setup runtime` 默认只装只读的授权评估器与平台观察器。受信控制面、合并执行器与任务记录器各自单独开启；执行器还需自己的开启、仓外密钥与重验证。选择一个不会连带另一个，安装本身不启用任何一项。

项目门禁里只跑离线 runtime 测试，不要在门禁中运行观察器、控制面、执行器或任务记录的 manifest 命令。事件接入见 [task-events](docs/agents/task-events.md)。

一次性副本上的实测装入了只读资产、离线测试通过、`gh run list` 只读检查可用；执行器与合并路径未运行。

## 证据与边界

[能力矩阵](skills/workflow/CAPABILITIES.json) 分别记录**实现归属、发现、依赖、运行时和证据**。数量表示资产或能力记录，不表示成功部署次数。

| 仓库已有内容 | 运行时边界 |
| --- | --- |
| 29 份原生工作流技能 | 已记录资产发现结果；运行时为 `not-run`。 |
| 阶段技能 | 已有装配源；矩阵中的发现与运行时均为 `not-run`。 |
| 一项 partial 浏览器验证驱动 | 提供 CDP 连接与用例运行器；运行时为 `not-run`。 |
| 四项依赖宿主的能力 | 远端事件接入、后台唤醒、远端合并与持续编排需要宿主支持；运行时为 `not-run`。 |

**矩阵当前没有任何一项声明 `runtime: passed`。** 资产路径存在、已发现或门禁通过，都不能替代这项运行成功声明。

### 一次可以追溯的真实失败

[本仓自举装配案例](docs/agents/assembly-case.md) 通过历史提交与可复跑检查，记录了一次来源印章问题：

```text
旧版解析器          修复解析器          修正来源印章
报出 4 件漂移   →  剩余 1 件来源故障 → 5 件章节检查通过
```

同一历史快照的内容检查仍有三件差异。案例保留了这个结果，并将新会话行为明确标为未验证。

## 工作流程

装配先检查源版本、扫描目标仓、提出取值并审查碰撞，再写入带来源印章的已批准资产，最后运行目标门禁。发生碰撞时生成吸收项与未吸收项草案；门禁失败如实报告。

```text
模板源 → 目标仓盘点 → 已批准资产装配 → 目标门禁 → 证据报告
```

任务工作流有七个阶段，验收后由 `ship` 完成交付收尾：

```text
路由 → 按需探路 → 拷问 → 成谱 → 成票 → 落码 → 验收
                                              ↓
                                          ship 收尾
```

入口随任务调整。只读问题可以在研究后结束，已诊断的缺陷可以进入落码。工作流阶段本身不授予合并、部署、删除或发送外部消息的权限。

<details>
<summary><strong>七个阶段及其出口证据</strong></summary>

| 阶段 | 技能 | 出口证据 |
| --- | --- | --- |
| 路由 | `agent-workflow` | 已说明下一阶段及其输入。 |
| 探路 | [chart](templates/stage-skills/chart/SKILL.md) | 子票已解决，决策已记录。 |
| 拷问 | [drill](templates/stage-skills/drill/SKILL.md) | 本项工作没有未决硬门，决策与术语已记录。 |
| 成谱 | [charter](templates/stage-skills/charter/SKILL.md) | 权威规格已发布到远端议题。 |
| 成票 | [slice](templates/stage-skills/slice/SKILL.md) | 可独立验证的任务票包含验收行为与阻塞边。 |
| 落码 | [build](templates/stage-skills/build/SKILL.md) | 约定门禁通过，完整日志可追溯。 |
| 验收 | [gate](templates/stage-skills/gate/SKILL.md) | 发现已裁决，规格冲突已处理，结论已登记。 |

[ship](templates/stage-skills/ship/SKILL.md) 记录发布顺序、回滚、交接与经验回流，不是第八个阶段。

阶段出口见 [开发工作流](docs/agents/dev-workflow.md)，运行契约见 [执行配方](docs/agents/execution.md)。在本仓中，开发票据落 `.agents/`，规格与设计地图保留在远端议题。

</details>

## 开发检查

仓库检查使用内建模块，CI 选用 Node.js 24。先跑窄检查，再跑全量门禁和装配链：

```powershell
node scripts/validate.mjs --quick
node --test scripts/checks/*.test.mjs
node --test templates/validator/checks/*.test.mjs
node scripts/validate.mjs
node scripts/dogfood.mjs $(git rev-parse --short HEAD)
git diff --check
```

| 工具 | 结果能够证明什么 |
| --- | --- |
| `validate.mjs` | 模板一致性、归属、印章、槽位、文本与技能形态、判定件健康度。默认包含判定件自测。 |
| `validate.mjs --list` | 实际判定清单、类目、语料下限与源文件。 |
| `dogfood.mjs` | 临时目标仓中的机械装配行为。 |
| `check-assembly.mjs <target-project>` | 只读比较带印章资产的章节；`--content` 增加内容比较，不升级目标项目。 |

这些工具不证明真实宿主发现、外部认证或端到端代理行为已经可用。

## 仓库导航

| 路径 | 职责 |
| --- | --- |
| [templates/](templates/) | 规则、技能、校验器、钩子和运行辅助资产的装配源。 |
| [skills/setup/](skills/setup/) | 装配入口。 |
| [scripts/install-skills.mjs](scripts/install-skills.mjs) | 安装本地 setup 与可选全局阶段技能。 |
| [skills/workflow/](skills/workflow/) | 原生工作流路由、叶技能与能力矩阵。 |
| [templates/stage-skills/](templates/stage-skills/) | 项目阶段技能。 |
| [docs/agents/](docs/agents/) | 本仓装配文档、使用案例与 README 插图。 |
| [scripts/](scripts/) | 门禁、装配回检和运行辅助实现。 |
| `.agents/` | 完全属于本地面，本仓整体忽略；被装配的目标仓中，`.agents/skills/` 子树是装配产物并随目标仓分发。 |

模板是装配源；本仓装配实例按声明的来源关系接受检查。应用 starter 与语言专属项目模板不在本仓范围内。

## 致谢

工作流思路参考了 [mattpocock/skills](https://github.com/mattpocock/skills) 与 [pstack](https://github.com/cursor/plugins/tree/main/pstack)。README 的导航和信息层次参考了 [Best-README-Template](https://github.com/othneildrew/Best-README-Template) 与 [awesome-readme](https://github.com/matiassingers/awesome-readme)。

实现、文案与横幅均为本仓编写。引用用于说明思路来源，不表示安装依赖。
