# 槽位表:运行辅助资产模板族

本族是本仓自著的运行辅助资产。它们随 `/setup runtime` 装入目标仓的 `scripts/` 与 `scripts/checks/`，不属于基础 `/setup agents`。

## 资产与门控

| 资产 | 目标落点 | 默认 | 副作用 |
|---|---|---|---|
| `automation-policy.mjs` | `scripts/automation-policy.mjs` | 装 | 只读评估,不访问平台 |
| `platform-observer.mjs` | `scripts/platform-observer.mjs` | 装 | 只读宿主平台 |
| `control-plane.mjs` | `scripts/control-plane.mjs` | 不装 | 受信控制面:读写仓外 control-home、签发回执;须单独明确开启 |
| `merge-executor.mjs` | `scripts/merge-executor.mjs` | 不装 | 条件远端写入,须单独明确开启 |
| `task-record.mjs` | `scripts/task-record.mjs` | 不装 | 写本地任务记录,按清单执行本地命令,须单独明确选择 |
| 五件 `*.test.mjs` | `scripts/checks/` | 随对应资产 | 只跑受控桩或临时仓离线测试 |

## 运行边界

- 评估入口只接受控制面用私钥签发的 Ed25519 授权回执，并用 `AGENT_SCAFFOLD_AUTH_PUBLIC_KEY` 验证；普通标准输入不能铸造回执。
- 观察器依赖目标宿主已有认证 CLI；安装不创建凭据、不启动后台、不配置常驻唤醒。
- 控制面必须由持有仓外 control-home 与签发私钥的受信账户运行;执行器仅需验签公钥、记录MAC密钥和受信重验证入口,不读取签发私钥；不受信 worker 账户不得读写它们。控制账户与 worker 账户分离是信任前提；同账户运行只防误操作，不能当作跨身份安全边界。同账户测试只证明失败关闭，不证明跨账户隔离；安装不设置 ACL、不生成生产密钥。Windows 下文件 mode 与 chmod 不实现 owner/group/others 隔离，权限只能由外部账户与 ACL 保证。
- 控制面及其观察器、评估器和重验证入口的脚本树必须来自已核对的受信版本,不得由不受信 worker 写入;受信账户不可直接执行 worker 可修改的脚本或入口。控制面 CLI 不提供多 worker broker;外层若代理访问,须认证调用者并固定 run/task/owner 与相关环境。
- `AGENT_SCAFFOLD_CONTROL_HOME` 与 `AGENT_SCAFFOLD_CONTROL_SIGNING_KEY` 必须落在仓外且不得经链接回到仓内；状态写入不落密钥内容，日志与版本库不得出现私钥。`AGENT_SCAFFOLD_REPO_ROOT` 或 `--repo-root` 提供仓根用于越界检查。
- 控制面按 runId 保存一份签名 JSON，原子替换并用 `open('wx')` 独占锁；`wx` 只是创建时排他，不是操作系统级强租约，也不是跨账户安全边界，租约是受信账户下的逻辑状态。不先 exists 再 open，残留锁不按时间抢占，只能人工核实后移除。损坏、截断或签名不符的状态失败关闭，不凭普通文件标记成为受信授权。
- 锁描述符关闭失败或锁删除非 `ENOENT` 故障返回 `unknown/lock_release_failed`、退出4,不交付成功回执或token;同时发生业务失败时只附安全机器字段 `operationReason`。状态可能已经持久化,不回滚、不自动解锁或重试,须人工核实状态与残留锁。只有锁确实不存在的 `ENOENT` 可忽略,但不能抵消描述符关闭失败。
- 受信管理入口先登记 grant,begin 生成 attemptId/fence 后由独立验收者给出完整八要素报告,再登记独立验收；`mint`/`revalidate` 只消费已登记范围与证据，不从 stdin 铸造授权。验收登记只绑定报告者与契约版本，不证明报告内容真实；准入判定仍以评估入口为准。
- grant.mode 必须为 `merge`;holds 可省略为 `[]`,显式值只接受不重复动作名或 `*`;stopWhen 可省略,提供时只登记非空有限文本,不解析或执行。expiresAt 始终必需,停止描述不能替代期限。实际停止以受信 phase 转换为权威。
- 每个运行使用单写者尝试与有界租约，绑定 owner、attempt 与 fence。签发在观察、评估与签名后重核授权、验收及租约期限,过期租约不再批准新动作，恢复须显式 `result` 或 `reconcile`；预算按已持久化 `begin` 消费，重复 `mint` 不绕过预算；晚到结果必须精确匹配 runId、taskId、repo、pr、headSha、baseSha、attemptId 与 fence。
- `mint`/`revalidate` 每次以独立进程调 `platform-observer.mjs` 取快照，再以独立进程调 `automation-policy.mjs` 做完整准入；输入上限 1MiB。观察不可用或状态未知时失败关闭，不签回执。
- 执行器默认不装；即使装入，也只能消费受信控制面签发的授权回执，并在写入前重读平台、授权和 `STOP`。
- 执行器写入前必须通过 `AGENT_SCAFFOLD_AUTH_REVALIDATOR` 重新向控制面确认当前授权；没有重验证器时保持未知并拒绝写入。`STOP` 是本地预检信号，不替代控制面撤销。
- 执行器两轮均从初始已验签回执冻结身份、pin与method。平台读取之后、创建写入意图之前，执行器再次调用重验证器，以固定 argv 与 stdin 传原回执、期望 attempt/fence、method 与 pin；回执的 runId/taskId/目标/pin/method/attempt/fence 必须与原回执匹配。拒绝时零意图零写入。该回执只证明签发时刻，不证明从平台返回到网络写入的原子撤销，也不收回已发出的网络请求。
- 重验证回执中的授权与验收证据都必须带合法、未过期的 `expiresAt`,签名run必须带 `leaseExpiresAt`，格式为带三位毫秒的 UTC 时间。任一时间缺失或非法时返回 `invalid/authorization_time_invalid`，任一过期时返回 `refused/authorization_expired`，首次检查拒绝时不读平台、不执行写入;意图前及远端调用前再次核实三项期限和STOP,意图后到期保留带身份拒绝屏障,不发送请求。
- 每个 `grant.targets[]` 必须带 `acceptance: {ref, revision, requirements}`。`revision` 为 `sha256:` 加64位小写十六进制，`requirements` 是非空、唯一的要求 ID 集合。受信管理入口负责提供已认可规格的内容指纹与授权要求集合;控制面验证并登记,不声称独立计算该指纹，执行入口不抓取 `ref`。
- `evidence.acceptance: {ref, revision, results}` 必须匹配目标契约版本；每个结果为 `{requirementId, status, refs}`，恰好覆盖全部授权要求一次。状态只接受 `passed/failed/unknown/not-run`；只有全部 `passed` 才可准入，且每项必须有非空、唯一、属于 `evidence.refs` 的引用。总体 `verdict=pass` 不能覆盖逐项失败或未执行事实。
- evidence必须自带 runId/taskId/repo/pr/headSha/baseSha/attemptId/fence,登记与mint均匹配当前尝试;控制面不补身份,新尝试必须产生新报告。签名控制状态schema版本为2;pin级执行记录版本为2,MAC包含完整八要素identity。同pin同身份终态可回放,intent/unknown只做只读对账;跨身份保守拒绝且performed=[],不返回旧结果、不覆盖旧记录。无身份旧记录或未知版本失败关闭,不能因新attempt绕开pin屏障。
- 旧授权及证据缺少上述字段时拒绝准入；签发方与报告方必须一起迁移，不能用报告自行缩小要求集合。字段一致性不证明规格正确、证据真实或业务风险可接受。
- 执行器在重验证回执验签、目标绑定与既有时间检查之后，复用评估入口的完整准入判定；新写入的准入拒绝发生在平台读写之前。申请新写入时，控制面必须返回包含完整平台快照的新签名回执，其 `snapshot.checkedAt` 不得来自未来且距当前不超过60秒。仅刷新租约并返回陈旧快照仍会拒绝；本地平台重读不改写签名载荷。迁移需由实际控制面联调验证。
- 完整准入约束新写入。已合并回执仅允许可信终态回放或只读对账；若无本地记录且平台重读并非已合并，返回 `unknown/authorization_snapshot_conflict`，不创建写入意图。
- 运行日志、记录签名和叫停文件落目标仓的本地面；记录密钥为 `AGENT_SCAFFOLD_RECORD_SECRET`，默认日志目录为 `.agents/merge-runs/`。
- 普通任务记录器不属于只读默认件；仅在明确选择后装入，与合并执行器的选择相互独立。安装不启动命令、不创建凭据、不授予合并或部署权限。
- 普通任务记录目录必须位于目标仓内的忽略目录；`run` 执行清单中的本地命令，内容与写集检查发生在执行后，不是进程沙箱。命令输出直接留存在记录目录，调用者须选择适合保留的命令及证据。
- 普通任务记录器的 `inspect` 只读汇总异常，输出最后有效证据、重复失败、未闭合 attempt 和建议动作；不执行命令、不清锁、不自动恢复，也不探测进程活性。
- 普通任务记录器的 `finish` 只绑定导入报告与文件摘要，宿主回执固定标记 `local-reference`；均不证明可信执行或独立审阅。
- 目标仓离线门禁只调度已装资产的自测，不执行观察器、控制面、合并执行器或任务清单中的实际命令。控制面自测只在临时仓与临时 control-home 运行，不访问网络;独立装配未选择执行器时,仅相关全链用例明确skip为not-run,不隐式装配执行器;装齐后全部执行；任务记录自测仅在临时仓运行受控命令。

## 装配纪律

- 每个文件保留模板源印章；`SLOTS.md` 是登记表，不带印章。
- 已有同名文件沿用印章三态和逐文件批准策略，不静默覆盖。
- 只读资产和写入资产分级装配；不能用“全选”或默认参数间接开启控制面、合并执行器或普通任务记录器。
- 本族没有正文槽位；新增件沿用现有 `templates/runtime/` 归属集合和印章面，模板与实例对应关系登记在 `scripts/checks/agents-parity.mjs` 的族表。

## 能力只读消费

- 普通任务记录器沿用现有 manifest 与 attempt，可选绑定能力、宿主版本、目标修订、只读配方与观测输出；不新增资产族、状态库或默认装配。
- 静态能力名册只保存资产、发现与依赖声明，runtime 固定 not-run，evidence 为空；`capability --step <id> --from <expected-json>` 每次重核内容与环境，只对独立请求的作用域返回五态。
- 能力通过须来自本次正常命令、匹配 attempt 的逐项观测及受摘要保护的证据；imported 和 local-reference 不升级为可信执行。查询只读、不运行命令、不清锁、不自动恢复、不访问平台，不提供并发原子快照或写入授权。
