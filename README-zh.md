# agent-scaffold

[English](README.md) | 中文

`agent-scaffold` 将完整的代理工作环境装配进已有仓库：项目规则、七阶段工作流、阶段技能、自包含的原生工作流包、机械门禁、钩子，以及可选的只读运行辅助资产。

装配默认保守执行：不静默覆盖已有自著文件，运行辅助资产默认只读，装配报告分别说明已装配资产、宿主发现与真实运行证据。本仓负责装配，不提供语言 starter、业务模板或第三方工作流包。

## 目录

- [功能介绍](#功能介绍)
- [流程](#流程)
- [快速开始](#快速开始)
- [仓库结构](#仓库结构)
- [语言和归属](#语言和归属)
- [开发检查](#开发检查)
- [致谢](#致谢)

## 功能介绍

### 项目装配

在目标项目的代理会话中运行 `/setup agents`，会装配以下内容：

- 带项目规则的 `AGENTS.md`。
- 薄引用形式的 `CLAUDE.md`。
- 工作流、本地票据、领域和执行文档。
- 覆盖规划、落码、验收和交付收尾的七份阶段技能。
- 位于 `.agents/skills/agent-workflow/` 的 native workflow pack。
- 用于忽略过程产物和本地面资产的忽略规则。

目标项目需要运行辅助资产时，再单独运行 `/setup runtime`。默认装配只读授权评估和平台观察能力。远端写入执行器需要显式开启，并且必须提供所需凭据。

运行 `/setup skill <name>` 或 `/setup plugin <name>` 可以装配一个 skill 或 plugin 骨架。

运行 `/setup verify` 可以装配浏览器验证技能和 CDP 驱动。它只连接已有浏览器，证据写入 `.scratch/verify/`。

| 命令 | 额外资产与启用边界 |
| --- | --- |
| `/setup validator` | 装配校验器和按目标项目选定的判定件。配置完成前保持关闭，完成后运行门禁与自测。 |
| `/setup hooks` | 装配项目侧和宿主侧钩子。默认关闭，合并已有配置，不自动修改 `core.hooksPath`。 |
| `/setup verify` | 装配浏览器验证技能和 CDP 驱动。证据只写入 `.scratch/verify/`。 |

这些命令在代理会话中调用，不是独立的 shell 可执行程序。七个子命令及写入边界见 [setup 技能](skills/setup/SKILL.md)。

### Native workflow pack

native pack 自包含，不下载或加载外部工作流包。

它包含 29 份英文技能，覆盖以下工作：

- 任务路由，需求澄清交给 `drill` 阶段技能。
- 仓库走读、研究和设计动因调查。
- 架构、候选设计与领域建模。
- 缺陷诊断、测试优先修复、重构和性能量测。
- 代码评审、PR 收口、影响面分析和对抗性评审。
- 原型、复杂任务计划、并行工作和决策记录。
- 上下文恢复、交付回顾、重复错误纠正和验证技能生成与维护。
- 技术解释、技术写作和清晰的工程表达。

[能力矩阵](skills/workflow/CAPABILITIES.json) 记录 29 份 native skill、七份项目阶段技能、四项 `host-dependent` 能力和一项 partial 浏览器验证驱动。每条记录将实现归属与发现、依赖、运行时和证据状态分开。存在资产路径或 `discovery: verified` 不代表面向用户的能力已经工作，只有 `runtime: passed` 才是运行成功声明。

### 机械门禁

本仓只校验自己负责的资产。

- `node scripts/validate.mjs` 运行交付门禁。
- `node scripts/validate.mjs --quick` 运行不含判定件自测的快速门禁。
- `node scripts/validate.mjs --list` 列出每条判定的类目、语料下限和源文件。
- `node scripts/dogfood.mjs $(git rev-parse --short HEAD)` 装配临时目标仓并验证装配链。
- `node scripts/check-assembly.mjs <target-project>` 只读检查已装配项目，不修改目标项目。

装配回检默认比较章节，加 `--content` 进行内容级比较。回检不会自动升级目标项目。

门禁检查模板漂移、文件归属、印章、槽位登记、外部名称、文本形态、skill 形态、native workflow 完整性和校验器自身健康度。

### 设计原则

- 保守装配：先报告源提交与工作区状态，不静默覆盖已有自著文件。
- 过程本地、权威远端：开发票据落 `.agents/`；规格与设计地图留在远端议题。
- 证据优先：`runtime: passed` 是唯一的运行成功声明；门禁与 dogfood 是机械证据，不代替会话验收。
- 只用内建能力：本仓检查只依赖 Node.js 内建模块，不安装依赖。

## 流程

项目工作流有七个阶段。阶段管理不确定性和证据，但不授予合并、部署、删除或发送外部消息的权限。

| 阶段 | 技能 | 作用 | 出口证据 |
| --- | --- | --- | --- |
| 路由 | `agent-workflow` | 选择与任务匹配的最小流程。 | 已说明下一阶段及其输入。 |
| 探路 | `chart` | 将超出单会话体量的工作拆成地图、子票和阻塞边。 | 子票已解决，决策已记录。 |
| 拷问 | `drill` | 核对目标、约束、授权和未决硬门。 | 本项工作没有未决硬门，决策与术语已记录。 |
| 成谱 | `charter` | 将已确定的决策写成权威规格。 | 规格已发布到远端议题。 |
| 成票 | `slice` | 将规格切成可独立验证的垂直切片。 | 任务票包含验收行为和阻塞边。 |
| 落码 | `build` | 通过短反馈回路实现一个已批准切片。 | 约定门禁通过，完整日志可追溯。 |
| 验收 | `gate` | 跑全量套件，分别评审标准符合度和规格符合度，并核查实现。 | 发现全部裁决，无未处理的规格相悖项，结论已登记。 |

验收之后由 `ship` 完成交付收尾，记录发布顺序、回滚、交接和经验回流。它不是第八个工作流阶段。

阶段出口见 [开发工作流](docs/agents/dev-workflow.md)，任务专项步骤和运行契约见 [执行配方](docs/agents/execution.md)。

### 装配流程

```text
模板源
  -> 检查源分支和工作区状态
  -> 扫描目标仓并提出槽位值
  -> 审查碰撞和脏印章
  -> 装配已批准文件
  -> 写入印章、native pack 和阶段技能
  -> 运行目标仓门禁
  -> 输出装配报告和剩余风险
```

装配默认保守执行。

1. 先报告模板源路径、分支、提交和 dirty 状态。
2. 写入前要求目标项目已跟踪文件处于 clean 状态。
3. 不静默覆盖已有自著文件。
4. 文件碰撞必须生成包含吸收项和未吸收项的草案。
5. 带印章的资产保留来源提交。不支持注释的 plugin JSON 清单由同包 skill 承载印章。
6. 写入后运行目标门禁。门禁失败必须按失败报告。

### 任务流程

```text
问题
  -> 路由
  -> 任务过大时探路
  -> 拷问或成谱
  -> 成票
  -> 落码
  -> 验收
  -> ship 收尾
```

流程允许按任务类型进入不同位置。缺陷可以在诊断后进入落码。只读问题可以在研究完成后结束。实现中发现架构不成立时，应回到架构设计，而不是继续叠加补丁。

## 快速开始

### 前置条件

- 仓库检查需要 Git 与 Node.js 24。
- 宿主能从 `~/.agents/skills/` 或 `~/.claude/skills/` 发现技能。
- PowerShell 仅用于 Windows junction 示例；本仓本身不依赖 PowerShell。

### 在 Windows 上挂载 setup skill

将模板源放在稳定路径，并使用干净的 `main` 检出。示例使用 `D:\code_space\agent-scaffold`，请替换为你的检出路径。只有目标路径不存在时，才创建 junction 挂载 setup skill。

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\setup" -Target "D:\code_space\agent-scaffold\skills\setup"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

只有需要第三个宿主时才额外挂载。

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.codex\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

在新会话中检查发现结果。如果宿主不能读取 junction，只移除已确认的链接本身，不删除目标目录，再从同一来源复制实体目录。源更新会直接反映到 junction，实体副本需要显式刷新。两种方式都不会自动升级已经装配进项目的资产。

### 在 Windows 上挂载阶段技能

七份阶段技能位于 `templates/stage-skills/`。本机会话需要全局阶段命令时，可以将它们挂载到宿主技能目录。

```powershell
foreach ($n in 'chart','drill','charter','slice','build','gate','ship') {
  $t = "D:\code_space\agent-scaffold\templates\stage-skills\$n"
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\$n" -Target $t
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\$n" -Target "$env:USERPROFILE\.agents\skills\$n"
}
```

`/setup agents` 会把同样的七份技能复制到目标项目的 `.agents/skills/`，所以目标项目不需要手工做这个全局挂载。

### 装配目标项目

在目标项目中运行 `/setup agents`。该技能会读取目标仓、提出槽位建议、展示碰撞，并且只写入已批准的变更。

然后运行目标项目已确认的门禁命令。装配报告必须分别说明文件是否已装配、宿主是否发现、凭据和网络是否就绪，以及真实运行是否完成。

可阅读[本仓自举装配回检案例](docs/agents/assembly-case.md)，查看一次真实失败、修复过程，以及逐项验收证据和覆盖范围。

### 添加运行辅助资产

基础 agent 资产就绪后再运行 `/setup runtime`。默认安装只读资产。只有在目标项目具备控制面密钥且得到明确授权后，才开启合并执行器。

## 仓库结构

| 路径 | 作用 |
| --- | --- |
| `templates/` | 根规则、阶段技能、校验器、钩子和运行辅助资产的装配模板。 |
| `skills/setup/` | `/setup` 装配技能。 |
| `skills/workflow/` | native workflow router、英文叶技能和能力矩阵。 |
| `templates/stage-skills/` | `/setup agents` 复制的七份阶段技能。 |
| `templates/runtime/` | 运行辅助资产模板及其测试。 |
| `docs/agents/` | 本仓自己的工作流、票据、领域和执行文档，以及使用案例。 |
| `scripts/` | 门禁、判定件、dogfood、装配回检和运行辅助实现。 |
| `.agents/` | 本地过程数据；仅 `skills/` 子树（装配产物）随仓分发，其余被忽略，不是项目权威。 |

`templates/` 是装配源，`docs/agents/` 包含本仓自己的装配文档和解释性案例。门禁检查模板与装配文档的声明关系。

## 语言和归属

Native `SKILL.md` 和 skill 模板使用英文，便于路由和执行。项目治理文档可以使用目标项目选择的语言。机器字段、frontmatter、路径和标识符保持英文。

本仓负责装配行为和第一方工作流资产。成熟 skill 归单独的成品 skill 仓管理。本仓不复制或依赖外部工作流包。

## 开发检查

先跑窄检查，再跑全量门禁和装配链。

```powershell
node scripts/validate.mjs --quick
node --test scripts/checks/*.test.mjs
node --test templates/validator/checks/*.test.mjs
node scripts/validate.mjs
node scripts/dogfood.mjs $(git rev-parse --short HEAD)
git diff --check
```

这些 PowerShell 命令需要 Git 和 Node.js，CI 使用 Node.js 24。本仓检查不需要额外安装依赖。

全量门禁和 dogfood 提供机械交付证据，不代替真实代理会话验收。除非真实运行过目标宿主和用户路径，否则不要把 `host-dependent` 能力报告为已验证。

## 致谢

本仓工作流设计受以下项目启发：

- [mattpocock/skills](https://github.com/mattpocock/skills)（MIT）—— 技能组织与调用机制。
- [pstack](https://github.com/cursor/plugins/tree/main/pstack) —— 工作流路由与审查机制。

本仓实现均按自身规模与措辞独立编写；外部产品名仅出现在本节，符合 `AGENTS.md` 的外部名边界。
