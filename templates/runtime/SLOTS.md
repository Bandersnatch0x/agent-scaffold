# 槽位表:运行辅助资产模板族

本族是本仓自著的运行辅助资产。它们随 `/setup runtime` 装入目标仓的 `scripts/` 与 `scripts/checks/`，不属于基础 `/setup agents`。

## 资产与门控

| 资产 | 目标落点 | 默认 | 副作用 |
|---|---|---|---|
| `automation-policy.mjs` | `scripts/automation-policy.mjs` | 装 | 只读评估,不访问平台 |
| `platform-observer.mjs` | `scripts/platform-observer.mjs` | 装 | 只读宿主平台 |
| `merge-executor.mjs` | `scripts/merge-executor.mjs` | 不装 | 条件远端写入,须单独明确开启 |
| `task-record.mjs` | `scripts/task-record.mjs` | 不装 | 写本地任务记录,按清单执行本地命令,须单独明确选择 |
| 四件 `*.test.mjs` | `scripts/checks/` | 随对应资产 | 只跑受控桩或临时仓离线测试 |

## 运行边界

- 评估入口只接受控制面用私钥签发的 Ed25519 授权回执，并用 `AGENT_SCAFFOLD_AUTH_PUBLIC_KEY` 验证；普通标准输入不能铸造回执。
- 观察器依赖目标宿主已有认证 CLI；安装不创建凭据、不启动后台、不配置常驻唤醒。
- 执行器默认不装；即使装入，也只能消费受信控制面签发的授权回执，并在写入前重读平台、授权和 `STOP`。
- 执行器写入前必须通过 `AGENT_SCAFFOLD_AUTH_REVALIDATOR` 重新向控制面确认当前授权；没有重验证器时保持未知并拒绝写入。`STOP` 是本地预检信号，不替代控制面撤销。
- 重验证回执中的授权与验收证据都必须带合法、未过期的 `expiresAt`，格式为带三位毫秒的 UTC 时间。任一时间缺失或非法时返回 `invalid/authorization_time_invalid`，任一过期时返回 `refused/authorization_expired`，均不读平台、不执行写入。
- 运行日志、记录签名和叫停文件落目标仓的本地面；记录密钥为 `AGENT_SCAFFOLD_RECORD_SECRET`，默认日志目录为 `.agents/merge-runs/`。
- 普通任务记录器不属于只读默认件；仅在明确选择后装入，与合并执行器的选择相互独立。安装不启动命令、不创建凭据、不授予合并或部署权限。
- 普通任务记录目录必须位于目标仓内的忽略目录；`run` 执行清单中的本地命令，内容与写集检查发生在执行后，不是进程沙箱。命令输出直接留存在记录目录，调用者须选择适合保留的命令及证据。
- 普通任务记录器的 `inspect` 只读汇总异常，输出最后有效证据、重复失败、未闭合 attempt 和建议动作；不执行命令、不清锁、不自动恢复，也不探测进程活性。
- 普通任务记录器的 `finish` 只绑定导入报告与文件摘要，宿主回执固定标记 `local-reference`；均不证明可信执行或独立审阅。
- 目标仓离线门禁只调度已装资产的自测，不执行观察器、合并执行器或任务清单中的实际命令。任务记录自测仅在临时仓运行受控命令。

## 装配纪律

- 每个文件保留模板源印章；`SLOTS.md` 是登记表，不带印章。
- 已有同名文件沿用印章三态和逐文件批准策略，不静默覆盖。
- 只读资产和写入资产分级装配；不能用“全选”或默认参数间接开启合并执行器或普通任务记录器。
- 本族没有正文槽位；新增两件沿用现有 `templates/runtime/` 归属集合和印章面，模板与实例对应关系登记在 `scripts/checks/agents-parity.mjs` 的族表。
