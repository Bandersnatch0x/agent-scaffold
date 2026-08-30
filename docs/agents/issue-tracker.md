# Issue tracker — agent-scaffold

本仓 issue 与 spec 全部放 GitHub Issues,操作一律走 `gh` CLI;日常票同走 GitHub Issues,无 `wayfinder:*` 标签即日常票,标签复用仓内默认集(裁决:#12)。research / prototype 产物捕获在 `research/*`、`prototype/*` 分支,不并入 main。

## 基本操作

- 建票:`gh issue create --title "..." --body "..."`(多行 body 用 heredoc)
- 读票:`gh issue view <n> --comments`
- 列票:`gh issue list --state open --json number,title,labels`
- 评论:`gh issue comment <n> --body "..."`
- 标签:`gh issue edit <n> --add-label / --remove-label`
- 关票:`gh issue close <n> --comment "..."`

## Wayfinding operations

供 /wayfinder 使用。地图 = 一张带 `wayfinder:map` 标签的 issue;票 = 地图的 sub-issue。

- **地图**:`wayfinder:map` 标签,body 承载 Destination / Notes / Decisions so far / Not yet specified / Out of scope。
- **子票**:通过 sub-issues 端点挂到地图(`gh api --method POST repos/<o>/<r>/issues/<map>/sub_issues -F sub_issue_id=<child-db-id>`),body 顶部写 `Part of #<map>`;类型标签 `wayfinder:<type>`(research / prototype / grilling / task)。
- **阻塞**:GitHub 原生 issue dependencies——`gh api --method POST repos/<o>/<r>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`(db id 取 `gh api repos/<o>/<r>/issues/<n> --jq .id`,不是 #号)。全部 blocker 关闭即解锁。
- **frontier**:open + 无 open blocker + 无 assignee 的子票;图内顺序靠前者优先。
- **claim**:`gh issue edit <n> --add-assignee @me`,动工前第一笔写操作。
- **resolve**:答案评论进票 → 关票 → 地图 Decisions so far 追加一行(票名链接 + 一句要旨)。
- **research 票**:发现捕获在一次性 `research/<slug>` 分支(文件放 `docs/research/<slug>.md`),票内评论给分支指针。
