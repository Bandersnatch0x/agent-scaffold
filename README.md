# agent-scaffold

个人 agent 资产脚手架:承载权威 dev-workflow 模板与流水线各阶段的执行技能,提供 /setup 装配工具,把 agent 资产初始化进目标项目。

## 快速开始

按你要做的事挑一条,三条互不依赖。

- **把资产装进某个项目** — 在该项目的代理会话里跑 `/setup agents`。它写根指令、工作流、票据约定,并按需装原版执行包。详见「范围」与「目标项目自动装配」。
- **在本机挂上流水线技能** — 跑「阶段技能挂载」里的那段 PowerShell,七份技能随 `git pull` 更新,新会话即可见。
- **改本仓** — 开工前跑 `node scripts/validate.mjs`,提交前再跑一次;它全绿才算交付。想知道它守哪些,加 `--list`。

## 范围

- `/setup agents` — AGENTS.md 正文 + CLAUDE.md 薄引用 + dev-workflow(带仓库槽位)+ issue-tracker 约定 + 领域文档与任务操作配方 + 七份阶段技能(复制进 `.agents/skills/`)+ 默认安装原版执行包
- `/setup runtime` — 运行辅助资产族:准入评估与平台观察器默认装,条件合并执行器须单独明确开启
- `/setup skill <name>` — skill 骨架
- `/setup plugin <name>` — plugin 骨架

只管 agent 资产;代码级项目模板出界。成品 skill 托管与多 CLI 安装归 agent-skills 仓,本仓管「装配」。

## 仓库导览

| 落点 | 装什么 |
| --- | --- |
| `templates/` | 装配母版:根指令、工作流、票据约定、阶段技能、技能与插件骨架、校验器与运行辅助资产模板 |
| `docs/agents/` | 本仓自身的规则正文:工作流、票据、领域文档、执行配方 |
| `scripts/` | 机械门禁与运行辅助实现:调度壳、判定件、观察器、条件执行器、装配链验收和回检入口 |
| `incubator/` | 孵化区残留:只剩 `workflow-view/` 的冻结普查快照;阶段技能已迁出 |
| `.agents/` | 本地面,永不提交:研究、工作票据、错题本、验收记录与过程记录 |

`templates/` 是母版,`docs/agents/` 是本仓自己的实例,两者由门禁的防漂移判定对齐。改母版必须连登记表一起改。

`.agents/lessons.md` 是错题本:同一条教训要在 3 个不同日子的复盘里出现,才从台账升进规则正文。同一日重复多次只记一次。台账是本地面产物,不随仓分发。

## 安装(/setup 技能挂载)

技能与模板同住本仓,junction 挂进双 CLI 技能目录,`git pull` 即完成全量更新。PowerShell 单行(无需管理员;类 Unix 终端的 `ln -s` 在本机退化成复制,勿用):

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\setup" -Target "D:\code_space\agent-scaffold\skills\setup"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

- 第三 CLI 目录不默认挂载,需要时补一条:`New-Item -ItemType Junction -Path "$env:USERPROFILE\.codex\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"`
- 证据门(#7 裁决):若某宿主新会话不识别 junction 目录下的技能,降级为实体副本——删 junction 后 `cp -r` 同源目录,更新用同一组命令重拷。
- 卸载:`(Get-Item "$env:USERPROFILE\.agents\skills\setup").Delete()`(junction 删除不动目标)。

## 阶段技能挂载

流水线的阶段技能住 `templates/stage-skills/`,要在新会话里可用,同样用 junction 挂进宿主技能目录:

```powershell
foreach ($n in 'chart','drill','charter','slice','build','gate','ship') {
  $t = "D:\code_space\agent-scaffold\templates\stage-skills\$n"
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\$n" -Target $t
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\$n" -Target "$env:USERPROFILE\.agents\skills\$n"
}
```

这是本机全局挂载:挂上后所有项目的新会话都能看到,技能正文随 `git pull` 更新。同一台机器上换仓只改上面这一行的目标路径。

旧挂载若仍指 `incubator\<名>`,先按下面的卸载命令删掉再跑这段循环,不要直接重跑——路径已迁,旧 junction 会指向空目录。

按项目分发给别人不必手工挂载:`/setup agents` 会把七份阶段技能整目录复制进该项目的 `.agents/skills/`。

这七份在门禁里有一条形态判定:`name` 须为小写 kebab 且与目录名一致,`description` 须为英文且不超过 1024,正文须含「何时使用 / 怎么用 / 边界」三段,不许残留槽位与装配指引。写歪的技能会在交付前被拦下。

还有一条清单一致性判定:上面这条 `foreach` 里的名字必须与 `templates/stage-skills/` 下实际含 `SKILL.md` 的目录逐一对上,双向报出缺列与多列。增删技能时只改正文里的数目、不改清单,会被拦下。

卸载:`Remove-Item "$env:USERPROFILE\.agents\skills\<名>" -Force`,删 junction 不动目标;另一侧同法。

## 状态

v1 已按 #13 验收收口。自主工作流扩展范围见 #33;当前规则与操作配方覆盖默认自主授权及全部任务分支,运行器、连接器、常驻启用和真实自动合并仍须分别实现与验收,不能从文档存在推断可用。

流水线七段里,探路、拷问、成谱、成票、落码、验收六段已有执行载体;另有一份交付沉淀,不占流水线位置,作为验收之后的收尾环节。七份已从孵化区迁入 `templates/stage-skills/`:母版一份,本机挂载与 `/setup agents` 两个消费者,`/setup` 会把它们整目录复制进目标项目的 `.agents/skills/`,目标项目不再需要手工挂载。只剩路由一段为空,它是一张判断表,继续留在 `docs/agents/dev-workflow.md` 的进入规则里,不做成技能。改技能只改母版一处,不再保留第二份正文。
运行辅助资产已定稿为 `templates/runtime/` 族,但仍需由实现票接入 `/setup runtime` 与目标仓真实验收;本仓现有运行层代码不能从其存在推断为已装配。

门禁 `node scripts/validate.mjs`;装配链另跑 `node scripts/dogfood.mjs <模板短SHA>`;已装配项目的回检用 `node scripts/check-assembly.mjs <项目路径>`,默认比章节,加 `--content` 逐行比内容。回检只读:不改目标项目,不自动升级。

门禁守什么不必翻源码:`node scripts/validate.mjs --list` 输出每一条判定的类目、语料下限与所在文件。这份清单由判定件自身导出,加一条判定就多一行,不会与实现走散。`--quick` 是同一个门禁的浅模式,只跑判定不跑判定件自测,给钩子这类秒级场景用。

错题本到期提示 `node scripts/lessons-status.mjs`,只读台账、恒退 0。它列出已达 3 日门槛却还没升级的条目;升级本身仍由人写进规则正文。做成会挂的检查反而会让人习惯性忽略它。

## 思路参考

任务配方、真实验收和自主运行契约参考 pstack（定点提交 `9f451cf875ad1239912762f67741e8e5ba6ac0f1`）,以本仓术语独立编写;本批未复制其代码或技能正文。后续若复用实质代码或文本,须另保留原版权与许可。该定点是编写规则时的参考快照,与下文「原版执行包来源」的安装定点各自独立:前者只影响本仓措辞,后者才是装配到目标项目的基准,升级安装定点不要求回改本段。

## 目标项目自动装配

在目标项目的代理会话中调用 `/setup agents`，默认先准备原版执行包与项目入口，再写规则文档。不需要用户逐个安装技能。调用词可明确“只装规则，不安装执行包”；此时生成带手工回退的规则，不宣称原版已可用。

默认本地面为 `.agents/`：原版包在 `.agents/<package>/`，技能发现使用 `.agents/skills/<package>/` 目录链接，项目入口在 `.agents/skills/<entryName>/`。只补这些受管路径的忽略规则，不覆盖目标项目已有 `.agents/` 内容。装配前列出既有文件差异，未批准不修改。

同版本且原版、入口和发现方式均完整时不重复写入；已装配规则文档也不能绕过执行包检查。原版有改动、版本不同或入口归属不明时保留现状并报告差异，不静默升级。没有网络且没有可验证来源缓存时停止执行包装配；不把部分安装称为成功。

安装不启动常驻任务、自动分诊或合并。依赖、宿主发现和实际运行分别报告;原版自带自测或外部工具可以有失败项,按回执如实分层记录,不等于安装失败,也不能据此宣称全部能力就绪。具体操作由装配技能的执行包装配说明负责；包内许可证保留，不复制原版步骤到产品正文。

### 原版执行包来源

本节是署名来源与机器读取元数据,不属于可替换为同义词的产品措辞。

[workflow-source]: https://github.com/cursor/plugins

<!-- workflow-package -->
```json
{
  "package": "pstack",
  "ref": "d0ef80d86795816da932a153458c5dbe192d294e",
  "subdir": "pstack",
  "entryName": "pstack-workflow",
  "router": "skills/poteto-mode/SKILL.md"
}
```

源地址由 `[workflow-source]` 定义。引用固定提交，不跟随安装期间变化的分支；更新版本需单独核验并提交来源元数据变更。
