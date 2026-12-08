今天一口气学完并实测了 `learn-claude-code` 的 **s13 Agent 团队** 与 **s14 MCP Tools** 两章：一边亲眼抓出了多 agent 协作里「IDLE 队友截胡 + Lead 绕过任务锁直接覆写」和「无 worktree 静默丢改动」两场真实事故，另一边在 MCP 实测里亲眼盯着前缀缓存从 1,536 瞬间砸成 0，并用模拟业务 SQLite 数据源跑通了只读隔离与宿主零信任拦截。

<!--more-->

## 一、s13 Agent 团队：持久协作、队友截胡与同文件冲突 A/B 实验

### 1. 纠偏：s06 子 agent vs s11 后台任务 vs s13 持久队友

> **修正：** s06 子 agent 和 s13 持久队友的区别**不在“是不是主 agent 派发的”**——两者都是由主 agent/Lead 调工具启动的（`task` vs `spawn_teammate`）。真正拉开差距的是三件事：①寿命与并发（一次性同步销毁 vs 独立线程持久 `WORK ↔ IDLE`）；②通信与唤醒（单向返回文本 vs `.mailboxes/` 双向收件箱 + 运行时自动唤醒 Lead）；③协作与隔离（单次派活 vs `.tasks/` 原子抢单 + 可选 `git worktree`）。只有 s11 后台任务不是 agent，它是纯 shell 命令。

### 2. 真实小任务 trace 抓出的“团队内讧”

在一次性 Git 仓库里跑原版 s13（Lead 提案确认 → 两阶段建 3 任务 DAG → `auth` 绑 worktree → 启动 `cfg-dev` 与 `auth-dev` → 自动唤醒 + 平滑关机），44 秒烧了 **49 次 LLM 调用**，还在中间 10 秒上演了一出教科书级事故：

- Lead 在汇总任务 `task_a674cc12` 的文字描述里写着 `"Owned by Lead"`，但没在数据结构里设归属字段；
- 前置任务一完成，正在 `IDLE` 扫描任务板的 `cfg-dev` 立刻按 `status == pending and owner is None` 自动截胡抢单，写完了 `SUMMARY.txt`（193B）并标 `completed`；
- Lead 紧接着调 `claim_task` 被拒（`is_progress, cannot claim`），结果 **Lead 绕过任务板直接调 `write_file` 覆写了同一份 `SUMMARY.txt`（208B）**，回头再发私信解释“那个任务原本归我”。

> **原则：** 凡是靠自然语言 description 写的归属规则，对自动化 harness 代码都是空气；任务归属必须进 harness 结构化字段（如 `assignee / allowed_roles / auto_claim: false`），写工具须校验任务锁，且交接 `result` 须记录“被谁做到什么状态”，让接手方先走检查而非盲目覆写。

### 3. 两队友并发改同一文件 `settings.py` A/B 实验

让 `alice`（改 `TIMEOUT=30` + 追加 `CACHE_TTL=60`）与 `bob`（改 `RETRIES=5` + 追加 `MAX_WORKERS=4`）并发修改同一个 `settings.py`：

- **A 组（无 worktree，共用主目录）**：两人同一毫秒读出原版 → `alice` 写完被 `bob` 抹掉 → `bob` 验收报喜 `completed` → `alice` 验收发现自己改动没了，再写一次把 `bob` 抹掉 → 复查后也报喜 `completed`。结果：**任务板双双 `completed`，硬盘上 `bob` 的所有改动静默蒸发、零报错零留痕**。
- **B 组（各自绑定 `git worktree`）**：两边改动完整保留在 `wt/wt-alice` 与 `wt/wt-bob` 分支；宿主顺序往 `main` 合并时，`git merge` 返回 `rc=1` 显式报 `CONFLICT (content): Merge conflict in settings.py`，没有一行代码被吞掉。

> **要点：** `git worktree` 把“静默覆盖”转化成了“显式可审查的 Git 冲突”，但它**不是终点也不是沙箱**——评审多 agent 团队方案时必须追问三件事：①**合并与解冲突管线**（尤其是跨文件语义冲突，合完必须跑测试门禁）；②**宿主清理生命周期**（worktree 副本很占磁盘，用完由宿主在合入后清理目录与分支）；③**真正的容器/OS 沙箱**（worktree 拦不住 `bash` 写绝对路径越界）。

---

## 二、s14 MCP Tools：动态工具池、前缀缓存作废与宿主零信任

MCP 把外部系统拆成两半：Server 负责暴露工具清单（`tools/list`）与执行（`tools/call`），Harness 负责连接、三段命名防碰撞（`mcp__{server}__{tool}`）与权限把关，主循环 `agent_loop` 一行不改。

### 1. 实测铁证：中途连 MCP 瞬间打碎前缀缓存

原版 s14 实测中，Call 3–7 工具池稳定在 8 个，`cached` token 一路稳涨到 `1,536`；Call 7 末尾调 `connect_mcp("deploy")` 后，Call 8 因为最前面的 `tools`（8→10）与 `system` 长度变化，**`cached` 瞬间从 `1,536` 归零**（1,985 token 全按原价重算），直到下一圈稳定才恢复到 `1,920`。

> **举一反三：** 前缀顺序是 `tools → system → messages`，中途改前缀必破缓存。接 6 个业务系统上百个 MCP 工具时，业界靠两条路破局：①工具少（十几个）就在**启动前一次性定死**工具池；②工具多（上百个）就只在 `tools` 里放**固定不变的万能入口**（如 `search_tools` + `call_mcp_tool`），按需把单个工具 schema 作为 `tool_result` 追加到 `messages` 末尾，不动最前面的静态前缀。

### 2. 只读业务数据源对照 + 宿主零信任策略

在一次性沙箱里构造模拟导航温控 SQLite 库 `nav_events.db`，接入只读 MCP Server `navlogs`（`query_thermal_events` 走 `?mode=ro` 且硬限 `limit <= 50`，在宿主白名单 `MCP_HOST_POLICY` 标 `allow`；故意放一个 server 自标 `readOnlyHint: True` 但**未入宿主白名单**的 `export_raw_dump`）：

- **接入前（走 `bash`）**：花了 5 圈 `ls`、`glob`、摸表结构、手拼长 `sqlite3` SQL 才查出结果，且 `bash` 手握完整读写删权限，毫无只读隔离。
- **接入只读 `navlogs` MCP 后**：1 次结构化调用直接拿回精确 JSON；同时尝试调用 `export_raw_dump` 时，哪怕 server 自己贴了 `readOnlyHint: True`，仍被宿主策略立刻拦截（`Permission denied by user`）。

> **原则：** 外部 MCP 属于不可信第三方，排障系统接入必须落地三条硬规范：①**底层凭证/连接物理只读**（如只读库账号、`?mode=ro`）；②**宿主白名单 + 工具定义哈希固定（Definition Pinning）**，防第三方 server 后期悄悄改描述做 Rug Pull 投毒；③**Server 侧强制返回条数 `limit` 与超时熔断**，防止大查询灌爆上下文。

## 下一步

s13 与 s14 全部收官，下次先清一轮复习（含 `c037` 重考与本周新卡），再进入 **s15 Integrated Harness**。
