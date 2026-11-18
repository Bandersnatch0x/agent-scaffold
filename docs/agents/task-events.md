# CI 与审查事件观察器

`scripts/task-events.mjs` 通过宿主已认证的 `gh` 读取流水线运行与代码审查，把真实事件归一、去重并绑定本地任务。同一 workflow run 的重试以 attempt 区分。它只读远端；不评论、不合并、不部署，也不保存令牌。

## 查询

```powershell
node scripts/task-events.mjs poll --root . --repo Bandersnatch0x/agent-scaffold --state-dir .agents/task-events --tasks .scratch/tasks --since-hours 72
```

首次查询只建立 seen 基线，不重放窗口内历史事件。后续查询把新的行动事件加入待处理队列；宿主未运行、派发失败或代理未确认时，后续 precheck 继续返回这些事件。`latest.json` 的 `events` 是当前可派发事件，`pendingCount` 还包含租约中的事件，`newEvents` 是本次新观察到的事件；`events.jsonl` 保存观察账，`outcomes.jsonl` 保存已确认结果。已见和已确认 ID 不按固定数量截断。

同一状态目录使用单写者锁。锁只记录一个进程；所有者已退出时下次运行会回收，活动锁失败关闭，损坏锁要求人工核对。查询失败不会推进 seen 或待处理队列。状态目录必须是 `.agents/` 的严格子目录，祖先链接与 `state.json` 文件链接均被拒绝。

`--limit` 默认 `100`，允许 `1..1000`。宿主接口没有可靠的更新时间分页，因此查询会多取一行判断历史规模是否超过上限；workflow run 或 PR 数量超过上限时直接失败且不推进状态。这样可以覆盖旧 run 在窗口内重跑的 attempt，代价是历史规模超限时必须提高 `--limit`，而不是静默漏事件。

## 路由

- CI：completed failure/cancelled/timed-out 等为行动事件；success 只记录。
- Review：`CHANGES_REQUESTED` 为行动事件；approved/commented/dismissed 只记录。
- 事件 URL、审查 URL 或 `sha:<repo>@<sha>` 与任务 manifest 的 `sourceRef`/`relatedRefs` 精确匹配时为 `host` 路由。
- 未绑定的行动事件为 `model` 路由；非行动事件为 `record`。
- 任务清单损坏或同一引用绑定多个任务时查询失败，不静默降级为 `model`。
- `--exit-new` 在存在未确认行动事件时退出 `0`，适合宿主 precheck；待处理队列为空退出 `1`，查询错误退出 `2`。

## 确认

新入队事件带 `claimRequired`；代理处理前必须抢占事件租约，未 claim 直接 `ack` 会失败。默认租约 360 分钟，覆盖宿主单次运行观察上限；活动租约期间 precheck 返回 `1`，不会重复派发：

```powershell
node scripts/task-events.mjs claim --root . --repo Bandersnatch0x/agent-scaffold --event "gh:..." --lease-minutes 360
```

第一次抢占退出 `0` 并返回 `claimToken`；已有活动租约退出 `1`、`claimed:false`，该代理必须跳过事件。租约过期后允许重新抢占。

代理完成处理后，使用同一 token 确认并保存简短结果：

```powershell
node scripts/task-events.mjs ack --root . --repo Bandersnatch0x/agent-scaffold --event "gh:..." --claim "<claimToken>" --outcome "已核对失败原因并记录后续动作"
```

`ack` 幂等：第一次确认移出待处理队列并写入结果，重复确认返回 `alreadyHandled: true`，未知事件、未 claim 或错误 token 退出 `2`。旧状态中没有 `claimRequired` 的历史 pending 保留 tokenless 兼容。投递语义是至少一次；claim 防止并发处理，但不承诺 exactly-once。代理在执行外部副作用前仍须按事件 ID 检查结果并保持动作幂等。

## 宿主调度

宿主计划任务使用现有 worktree 和宿主代理，每 15 分钟执行 precheck：

```text
node scripts/task-events.mjs poll --root . --repo Bandersnatch0x/agent-scaffold --state-dir .agents/task-events --since-hours 72 --exit-new
```

只有 precheck 退出 `0` 时宿主才启动代理。任务读取 `.agents/task-events/latest.json` 的 `events`：`host` 事件按确定性动作处理；`model` 事件才判断归属。每个事件先 `claim`，取得 token 后处理并 `ack`；未取得 token 必须跳过。代理崩溃且未 `ack` 时，租约到期后会重新派发。所有远端写入、合并或消息回复仍须另有明确授权。

如果 automation 运行在独立 worktree，precheck 必须将 `--root` 显式指向该 worktree 的绝对路径。宿主的项目 runContext 可能仍指项目主仓，使用相对 `.` 会让 precheck 与代理读取不同状态目录；`--root` 不得依赖宿主 cwd 推断。
