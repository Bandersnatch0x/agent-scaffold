# 普通任务记录

`scripts/task-record.mjs` 把任务清单、每次尝试、文件摘要和执行证据保存在仓库内的忽略目录。它不派发代理、不认证宿主、不增加合并或部署权限。文件变更检查发生在执行之后，不是执行沙箱。

## 建立任务

准备清单 JSON，例如 `.scratch/task-input.json`。仓库须已初始化，并在忽略规则中包含 `.scratch/`。输入、输出和写集均使用相对仓库根目录的正斜杠路径；不支持 glob、绝对路径、`..`、符号链接文件或符号链接祖先。`--from` 可以引用仓外的 JSON 文件。

```json
{
  "version": 1,
  "id": "check-result",
  "goal": "核实当前结果并保存证据",
  "sourceRef": "local:ticket-42",
  "mode": "explore",
  "steps": [{
    "id": "inspect",
    "role": "worker",
    "kind": "investigate",
    "dependsOn": [],
    "inputs": ["README.md"],
    "outputs": [],
    "writePaths": [],
    "requirements": [{ "id": "readable", "description": "说明文件存在且可读取" }],
    "command": {
      "argv": ["node", "-e", "require('node:fs').readFileSync('README.md'); console.log('readable')"],
      "timeoutMs": 60000,
      "env": {}
    }
  }]
}
```

```powershell
node scripts/task-record.mjs init --root . --task .scratch/tasks/check-result --from .scratch/task-input.json
node scripts/task-record.mjs run --root . --task .scratch/tasks/check-result --step inspect
node scripts/task-record.mjs status --root . --task .scratch/tasks/check-result
```

`init` 拒绝已有任务目录。清单初始化后应保持不变，改变步骤定义时创建新任务。`mode` 可为 `explore` 或 `workflow`，均允许只有一步。步骤按声明顺序执行，全部前序必须有效；`dependsOn` 只能引用更早步骤，表示输入包需要引用的直接依赖输出。

可选的 `relatedRefs` 是不透明、非空且唯一的字符串数组，例如本地任务或设计引用；CLI 不解析、不读取这些引用来源。旧版清单省略该字段仍兼容，输入包中以空数组表示。非法值在 `init` 时拒绝。

忽略规则必须覆盖整个任务目录，不能只忽略 `*.json`。CLI 同时检查目录、日志及原始回执路径，并拒绝目录内已有跟踪文件，避免普通暂存操作把执行日志带进提交。取消忽略目录的反向规则同样会阻止后续操作。

每一步必须声明非空且 ID 唯一的 `requirements`。普通无能力绑定的 `run` 把声明命令作为这些要求的共同检查器。能力绑定步骤另须提供本次逐项观测。CLI 不判断命令是否真的覆盖了自然语言要求，调用者应选择能检查这些要求的命令。

## 命令与返回值

所有命令返回 JSON。退出码 `0` 表示操作或查询成功；`1` 表示运行或完成失败、超时未知；`2` 表示参数、记录或执行前置条件错误。`status`、`list`、`inspect` 退出码为 `0` 不表示任务完成，须读取单项 `done`。

| 命令 | 附加参数 | 行为 |
| --- | --- | --- |
| `init` | `--from <json>` | 创建清单 |
| `run` | `--step <id>` | 执行清单中的命令并记录结果 |
| `start` | `--step <id>` | 为无 `command` 步骤创建输入包 |
| `receipt` | `--attempt <id> --from <json>` | 绑定宿主回执副本 |
| `finish` | `--attempt <id> --from <json>` | 导入外部完成报告 |
| `abandon` | `--attempt <id> --reason <text>` | 确认旧执行已停止后记录放弃 |
| `status` | 无 | 只读检查有效性和下一动作 |
| `list` | `--tasks <相对父目录>` | 只读汇总直接子任务的状态和下一动作 |
| `inspect` | `--tasks <相对父目录>` | 只读筛出异常任务并汇总已有证据和失败历史 |
| `capability` | `--step <id> --from <expected-json>` | 只读查询独立请求作用域内的能力五态 |

这些命令都需要 `--root <git-root>`；单任务命令使用 `--task <root-relative-directory>`，`list`、`inspect` 使用 `--tasks`。`start` 返回 `attemptId`、`packetDigest` 和 `packet`；`run`、`finish`、`abandon` 返回 `attemptId` 和 `outcome`。`finish` 与 `abandon` 的标准输出恰好包含这两个字段，完整记录保存在 `attempts/<attemptId>/finished.json`。`status` 返回 `done`、`reconcile`、`steps` 及 `next`。每个步骤列出 `id`、`status`，已有尝试还包含 `attemptId` 与来源 `command` 或 `imported`。

```powershell
node scripts/task-record.mjs list --root . --tasks .scratch/tasks
```

`list` 返回 `{"tasks":[{"task":".scratch/tasks/check-result","done":false,"reconcile":false,"steps":[{"id":"inspect","status":"pending"}],"next":{"action":"run","stepId":"inspect"}}]}`。每项共用 `status` 的判定，按相对路径字符串稳定排序。只枚举直接子目录及符号链接，忽略普通文件，不递归；空目录返回 `{"tasks":[]}`。

父目录必须存在、是仓内合法路径、无符号链接祖先、被整体忽略且不含已跟踪文件；父目录错误退出 `2`。子任务缺少清单、记录损坏或为符号链接时，该项返回 `done:false`、`reconcile:true` 和带原因的 `next.action:"reconcile"`，继续检查其他子任务。子链接不会读取目标。单任务 `status` 的非法路径或链接路径仍退出 `2`。

```powershell
node scripts/task-record.mjs inspect --root . --tasks .scratch/tasks
```

`inspect` 保留 `list` 的原状态字段，并额外返回 `diagnostics`。只保留 `reconcile:true`，或任一步骤状态为 `stale`、`failed`、`unfinished` 的任务；`pending`、`passed`、`done`、`abandoned` 本身不触发收录。排序、父目录校验和逐项损坏隔离与 `list` 一致。查询成功退出 `0`，包括查到异常；空目录或无异常返回 `{"tasks":[]}`；父目录或参数错误退出 `2`。

`diagnostics.lastValidEvidence` 取最近一次已闭合通过的 attempt，包含 `stepId`、`attemptId`、`outputs`、`evidence`、`finishedAt` 和 `validNow`。`validNow` 表示该 attempt 在当前派生状态中仍为 passed；历史通过但现已 stale 时仍保留证据并给 `false`。没有通过 attempt 时为 `null`。

`diagnostics.failures` 包含已闭合 failed attempt 数 `count`、最近失败 `latest`，以及同一原因在按 attempt 去重后出现至少两次的 `repeatedReasons`；每项给出原因、次数和关联步骤/attempt。它只复用记录中的 `reasons`，不推断产品根因。`diagnostics.unfinishedAttempts` 列出未闭合 attempt 的步骤、attempt、来源与 `createdAt`，只说明记录未闭合，不证明进程仍存活。建议动作仍使用原 `next`。

记录损坏到无法安全读取 attempt 历史时，`diagnostics` 为 `null`，原 `reconcile` 原因仍保留，其他任务继续返回。

`status`、`list`、`inspect` 只读取记录和仓库状态，允许只读仓库查询，不执行清单命令，不写记录、不清锁、不自动恢复，也不检测进程是否仍在运行。`inspect` 的诊断来自已有 attempt 记录，不推断失败根因。`next` 仅为建议动作。汇总是逐项观察，期间发生的写入可能使某项需要对账，不能视为整个目录的原子快照。

`run` 使用参数数组、`shell:false`、仓库根目录工作目录和有限超时。需要管道或重定向时写成明确的脚本并直接调用解释器。某些平台的批处理入口无法直接启动，会记录启动失败。标准输出和错误输出直接写入尝试目录的 `stdout.log`、`stderr.log`；`execution.json` 保存原始退出码、信号、错误、超时标志、耗时及日志摘要。

只有正常退出码零、日志存在、输出齐全且文件边界检查通过，命令尝试才会通过。命令参数和显式 `env` 会持久化，继承环境仅保存摘要。不要在参数或显式 `env` 中放秘密；通过已有环境或秘密机制传入。命令日志可能含秘密，调用者需选择命令和证据保存位置。

## 外部执行与回执

没有 `command` 的步骤使用 `start`。宿主自行派发实际工作，CLI 不调用宿主。输入包只含目标、来源、关联引用、当前步骤、输入摘要、直接依赖及其 outputs/evidence 引用、最近闭合失败摘要（没有则为 `null`）、写集、输出及要求，不复制完整清单或聊天历史。依赖只包含通过的 attempt；失败上下文选择同一步最近闭合的 `failed`，不回退到更早成功结果。CLI 不跨目录跟随或验证引用来源。`packetDigest` 是排除该字段后按键排序的 JSON 摘要，新字段同样受摘要保护。

有权派发者应将仓库、base/head、必要工作字节清单、准许读写和动作、完成及停止条件、数值预算固定在一个明确的合同文件中，将其声明为 `inputs` 并实际随派发交付。`sourceRef` 和 `relatedRefs` 只是引用，不自动读取来源。外部预算由宿主和协调者负责，CLI 不强制执行；宿主强制限时能力未经证实时记为 `unknown`，不得标为已通过，也不得将命令的 `command.timeoutMs` 当作外部宿主控制。

需要留下宿主引用时，准备回执 JSON：

```json
{
  "host": "current-host",
  "instanceId": "instance-123",
  "attemptId": "从 start 返回值复制",
  "packetDigest": "从 start 返回值复制",
  "receiptPath": ".scratch/host-receipt.json"
}
```

`receiptPath` 相对 `--root`。CLI 复制原始文件并保存摘要，固定标记 `trust: "local-reference"`；它只证明本地引用与输入包绑定，不证明宿主身份、真实派发或独立审查。额外的 `observed`、`authenticated`、`trust` 等自报字段会被拒绝。

工作完成后，保存报告 JSON 并调用 `finish`：

```json
{
  "outcome": "passed",
  "checks": [{
    "id": "readable",
    "status": "passed",
    "evidence": [".scratch/read-report.txt"]
  }]
}
```

`checks` 必须恰好覆盖清单要求，不能缺项、重复或加入未知项。状态可为 `passed`、`failed`、`unknown`、`not-run`；通过项至少绑定一份存在且可读的证据，路径相对 `--root`。只有所有项通过才允许整体通过。导入报告只绑定本地内容，不声称由 CLI 可信执行。命令尝试不能使用 `finish` 替代命令结果。

证据和回执建议保存在 `.scratch/` 等忽略目录；步骤生成的报告须声明为 `outputs`。在非忽略目录增加报告也会改变仓库快照，需要进入写集。任务记录目录及其子路径不能作为清单输入、输出、写集或导入证据。

## 内容有效性

快照纳入已跟踪文件、未忽略的未跟踪文件，以及全清单明确列出的 `inputs`、`outputs`。内容按路径排序并计算摘要，缺失文件单独表示；不依靠提交号或修改时间。忽略目录中的其他依赖必须显式列入 `inputs`。任意未声明且忽略的文件都不在保护范围。

`inputs` 始终只读。`implement` 只能修改 `writePaths` 指定的文件或目录前缀；其输出也应位于写集内。`verify` 与 `investigate` 只能写入明确的输出文件，不能修改被检查的代码。多个任务之间没有共享写集锁，调用者须避免同时写相同文件。

每一步固定执行前像和后像。下一步前像必须等于上一步后像；状态检查整条连续链，只把最新后像与当前仓库比较，因此多个实现步骤可以先后修改未声明为前序输入或输出的工作文件。前序的显式输入、已发布输出及证据仍逐项检查；后续步骤不能覆盖它们。需要分阶段工件时使用不同文件名，或把覆盖过程合并为一步。

未声明依赖的仓库内容变更会保守地使已完成链失效，需要从首步重做。环境摘要、运行平台、运行时版本、清单内容变化也会使旧结果失效。重试上游后，下游必须绑定新的尝试，不能复用旧结果。最新失败或未知不会回退到历史成功。日志、执行记录、回执副本和报告证据缺失或改变后，旧通过结果不再有效。

失败或放弃的步骤也可能已改动仓库。当前内容须仍匹配最近通过步骤的后像，否则前序变为过期，从首步重做；失败后像不能充当新的有效起点。启动及完成时都检查前像与前序有效后像连续。

继承环境摘要仅排除已确认会随宿主每次工具调用变化的 `CODEX_TOOL_CALL_ID`，尝试和执行记录通过 `environmentExcludedKeys` 明示该项。其余环境变量继续参与摘要；显式 `command.env` 仍完整参与清单摘要。不要把业务依赖放在这个宿主调用标识中。

## 中断恢复

每次尝试写入 `attempts/<序号>-<随机标识>/`，保存 `started.json`、`packet.json`、可选回执、执行日志及 `finished.json`。文件写一次，不覆盖已完成结果；迟到的 `finish` 不能改写已放弃或已完成的尝试。

`started.json` 存在而 `finished.json` 不存在时，任务未闭合，禁止新 `start` 或 `run`。先用 `status` 查看 `next.action: "reconcile"`，再核对原宿主或进程。无命令步骤可在确认结果后 `finish`；确认旧执行已停止且不再接收结果时使用 `abandon`。`abandon` 不杀进程，也不自动重放命令。

超时只尝试停止直接子进程，不保证任意后代退出。CLI 保存 `outcome: "unknown"` 的响应及执行记录，保留未闭合状态，须核对执行实例后放弃；不能把未知结果补报为通过。

短事务锁 `lock` 不覆盖长命令执行。若进程在写入时中断，锁或不完整文件会要求对账，CLI 不按年龄清锁。先确认旧写入者和执行都已停止，保留原目录与日志；仅遗留完整锁时可以人工移除该锁，再查询状态。不完整、损坏的尝试不要删掉后复用同一任务，保留证据并用新任务目录重新建立清单。

## 本地验证

```powershell
node --test scripts/checks/task-record.test.mjs
```

测试通过真实 CLI 在小型临时仓库运行，覆盖连续步骤、内容失效、执行异常、回执与证据绑定以及恢复边界。仓库交付仍须另跑 `node scripts/validate.mjs`。

## 按请求范围查询能力证据

静态 `CAPABILITIES.json` 只声明资产、发现与依赖。其 `runtime` 必须是 `not-run`，`evidence` 必须为空。它不能保存环境运行结果，填入不存在的证据路径也不能成为通过依据。能力运行结果仍由本记录器独占，不回写名册。

`verify` 或 `investigate` 步骤可选以下严格绑定。不接受额外字段，`host`、`target` 都须为完整非空结构。

```json
{
  "capability": {
    "id": "content-check",
    "host": { "id": "node", "version": "v24.19.0" },
    "target": { "id": "source.txt", "revision": "sha256:目标内容的64位小写摘要" },
    "recipe": ".scratch/recipe.cjs",
    "observation": ".scratch/observation.json"
  }
}
```

`recipe` 必须是明确列入 `inputs` 的只读文件。`observation` 必须列入 `outputs`。有 `command` 时，其 `argv` 必须包含 `recipe` 路径。配方须实际读取宿主及版本、目标标识及修订，并逐项检查要求。CLI 不判断配方是否诚实，参数中提到配方也不证明实际执行了它。

命令能力尝试通过子进程环境 `TASK_RECORD_ATTEMPT_ID` 得到本次标识。CLI 覆盖该子进程变量，不改父进程环境，也不从父进程 `environmentDigest` 排除新的业务变量。标识只防误用旧观测，不是认证凭据。

每次 `run` 开始前，`observation` 必须不存在。残留观测会在创建新 attempt 前拒绝执行。确认旧运行及其后代已停止后，由调用者保留旧证据并清理输出，或使用新任务和新路径。CLI 不自动删除观测。

观测 JSON 必须为 `{version:1, attemptId, capabilityId, host, target, checks}`，不接受额外字段。`host` 与 `target` 必须匹配清单绑定，`attemptId` 必须为本次标识。每项 check 为 `{id, status, evidence}`，必须恰好覆盖全部 `requirements` 一次。状态保留 `passed`、`failed`、`blocked`、`unknown`、`not-run`。通过项至少有一份存在且可读的文件证据。观测、逐项证据、stdout、stderr 和 execution 都进入原有 `finished.evidence` 摘要保护。

退出零但缺失、损坏、过期或缺项的观测不能通过。正常命令且观测有效时，任何非通过项都会使任务运行记录为 `failed`；能力查询仍按逐项观测保留五态，不将 `blocked`、`unknown`、`not-run` 抹成 `failed`。普通无能力绑定的命令仍沿用原行为。

### 只读命令与结果

```powershell
node scripts/task-record.mjs capability --root <git-root> --task .scratch/task --step inspect --from <expected-json>
```

`expected` 是独立的本次请求，不能从查询结果补齐。字段必须恰好为以下集合。

```json
{
  "version": 1,
  "capabilityId": "content-check",
  "sourceRef": "local:ticket",
  "sourceDigest": "最近完成attempt的after.digest，64位小写SHA-256",
  "host": { "id": "node", "version": "独立请求的实际版本" },
  "target": { "id": "source.txt", "revision": "独立请求的目标修订" },
  "recipeDigest": "执行时recipe输入文件字节的64位小写SHA-256"
}
```

`sourceDigest` 是按路径排序的文件状态数组经键排序后序列化的 SHA-256，须匹配该次 `after.digest`。按实际清单与仓库文件字节独立计算，或核对实际 run 的后像后使用其摘要。不得用 HEAD 或 mtime 替代。`recipeDigest` 是配方原始字节摘要，不是整个清单摘要。请求的来源引用、宿主、版本、目标与修订须在执行前确定，不能读回观测作为断言预期。

结果包含 `runtime`、`reasons`、`task`、`stepId`、`capabilityId`、`attemptId`、`source`、`binding`、`createdAt`、`finishedAt`、`sourceRef`、`sourceDigest`、`recipeDigest`、受摘要保护的 `evidence` 索引与逐项 `checks`。不存在的 attempt、来源、绑定或时间返回 `null`，不伪造运行。退出 `0` 只表示读取完成。参数或 expected 结构错误退出 `2`。

| runtime | 含义 |
| --- | --- |
| `not-run` | 无 attempt，或正常命令有效观测的检查尚未执行 |
| `unknown` | 损坏、未闭合、锁、stale、证据无法确认或查询期间变化 |
| `blocked` | 请求绑定不匹配、无能力绑定、imported、local-reference 或放弃，或有效检查受阻 |
| `failed` | 正常命令非零退出，或明确检查失败 |
| `passed` | 当前步骤有效通过且无对账，命令与观测绑定完整，逐项全部通过且证据可读 |

混合检查按 `failed`、`unknown`、`blocked`、`not-run` 的顺序保守汇总。查询只选择指定步骤的最新 attempt，最新失败、未知或未闭合不会回退旧成功。`imported` 即使原任务 `done:true`，也不成为能力通过；`local-reference` 不升级可信度。

查询复用现有状态派生，重新计算当前文件与环境摘要，并比较读取前后的锁、attempt 集合、关键记录和派生视图。查询不执行清单命令、不写记录、不清锁、不自动恢复、不访问网络。稳定性检查只发现可观察变化，不保证恶意同账户并发下的原子快照，也不提供授权外部写入的 token。通过只覆盖 expected 指定的来源、宿主、版本、目标、修订和配方，不是全局认证。

### 完整受控示例

在新的空白临时 git 仓运行，勿在业务仓覆盖同名文件。将下面脚本保存为该仓的 `.scratch/demo.cjs`，先确保 `.scratch/` 目录存在。所有目标和输出都留在该临时仓。

```javascript
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
    : value;
const put = (name, value) => fs.writeFileSync(name,
  typeof value === 'string' ? value : JSON.stringify(value));
if (process.argv[2] === 'prepare') {
  put('.gitignore', '.scratch/\n');
  put('source.txt', 'expected target\n');
  const host = { id: 'node', version: process.version };
  const target = { id: 'source.txt', revision: 'sha256:' + hash('expected target\n') };
  put('.scratch/recipe.cjs', `
const fs = require('node:fs');
const hash = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const host = {id:'node', version:process.version};
const target = {id:'source.txt', revision:'sha256:' + hash(fs.readFileSync('source.txt'))};
const checks = [
  {id:'host-version', status:host.version === ${JSON.stringify(host.version)} ? 'passed' : 'failed', evidence:['.scratch/evidence.txt']},
  {id:'target-content', status:target.revision === ${JSON.stringify(target.revision)} ? 'passed' : 'failed', evidence:['.scratch/evidence.txt']}
];
fs.writeFileSync('.scratch/evidence.txt', JSON.stringify({host,target,checks}) + '\\n');
fs.writeFileSync('.scratch/observation.json', JSON.stringify({version:1,
  attemptId:process.env.TASK_RECORD_ATTEMPT_ID, capabilityId:'content-check', host,target,checks}));
console.log('observed ' + process.env.TASK_RECORD_ATTEMPT_ID);
`);
  put('.scratch/input.json', {
    version:1, id:'demo', goal:'检查实际版本与目标内容', sourceRef:'local:ticket', mode:'explore',
    steps:[{id:'inspect', role:'worker', kind:'investigate', dependsOn:[],
      inputs:['source.txt','.scratch/recipe.cjs'],
      outputs:['.scratch/evidence.txt','.scratch/observation.json'], writePaths:[],
      requirements:[{id:'host-version',description:'运行时版本匹配'},
        {id:'target-content',description:'目标内容匹配'}],
      capability:{id:'content-check',host,target,recipe:'.scratch/recipe.cjs',observation:'.scratch/observation.json'},
      command:{argv:[process.execPath,'.scratch/recipe.cjs'],timeoutMs:5000,env:{}}}]
  });
} else if (process.argv[2] === 'expected') {
  const manifest = JSON.parse(fs.readFileSync('.scratch/input.json','utf8'));
  const step = manifest.steps[0];
  const git = spawnSync('git', ['ls-files','-z','--cached','--others','--exclude-standard'], {encoding:'utf8'});
  if (git.status !== 0) throw new Error(git.stderr);
  const names = new Set(git.stdout.split('\0').filter(Boolean));
  for (const s of manifest.steps) for (const name of [...s.inputs,...s.outputs]) names.add(name);
  const files = [...names].sort().map(name => {
    if (!fs.existsSync(name)) return {path:name,missing:true};
    const bytes = fs.readFileSync(name);
    return {path:name,bytes:bytes.length,digest:hash(bytes)};
  });
  put('.scratch/expected.json', {version:1,capabilityId:step.capability.id,
    sourceRef:manifest.sourceRef,sourceDigest:hash(JSON.stringify(canonical(files))),
    host:step.capability.host,target:step.capability.target,
    recipeDigest:hash(fs.readFileSync(step.capability.recipe))});
} else throw new Error('use prepare or expected');
```

在该临时仓根执行以下命令，`$recorder` 指向已核对的任务记录器绝对路径。该路径不必位于临时仓内。

```powershell
git init -q
node .scratch/demo.cjs prepare
node $recorder init --root . --task .scratch/task --from .scratch/input.json
node $recorder run --root . --task .scratch/task --step inspect
node .scratch/demo.cjs expected
node $recorder capability --root . --task .scratch/task --step inspect --from .scratch/expected.json
```

最后返回 `runtime:"passed"`，逐项检查及证据绑定本次 attempt。示例请求从执行前清单固定作用域，再独立读取当前文件字节计算源与配方摘要，不读取 query 的结果。改动 `source.txt`、配方、观测、证据或日志后，原请求不再通过。该示例只证明本地受控命令，不证明真实宿主派发、平台身份或独立验收。
