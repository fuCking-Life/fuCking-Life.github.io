覆盖范围：learn-claude-code s10（任务系统），以及对照业界长任务持久化全景（Anthropic《Effective harnesses for long-running agents》、Claude Code Tasks API、LangGraph Checkpointer 与 Temporal Durable Execution）。今天下午做了四件事：清了 8 道复习题（8 对 6）；建立“业务任务层 vs 执行引擎层”的长任务持久化全景并拆解 s10 两阶段构图机制；给运行器补上 s10 支持并跑通 4 任务 DAG 读 trace；做了“进程在 `in_progress` 中途被强杀再重启”的破坏实验，并用自己的 3 条改法做了改前/改后实测对照。

今天最大的收获是：**磁盘落盘只是任务系统的起点，真正决定能不能跨崩溃续跑的是三件事——结论交接、租约超时回退，以及 `.tasks/` 写入所有权单一。**原版 s10 一旦中途强杀换新进程接盘，已完成任务被迫重做、进行中任务彻底死锁，新进程被逼急后甚至直接用 `edit_file` 篡改 `.tasks/*.json` 绕过了整个状态机。

<!--more-->

## 今天学了什么

**1. 业界做“长任务持久化与接力”有哪两大层？**

| 层级 | 持久化什么 | 代表方案 | 重启后怎么恢复 |
| --- | --- | --- | --- |
| **业务任务层**（Task Graph / 交接件） | 还要做什么、依赖关系、做到哪、交接结论 | `s10` `.tasks/`、Claude Code `~/.claude/tasks/`、Anthropic `feature_list.json` + `claude-progress.txt` + `git` | 开**干净的新上下文**，读文件重新开工（上下文重置） |
| **执行引擎层**（Checkpointer / Durable Execution） | 运行时状态快照、事件日志、跨周定时器 | LangGraph Checkpointer、Temporal | 从代码层按 `thread_id` 断点或事件重放直接接回现场 |

`s10` 属于业务任务层的最小教学版：`agent_loop` 的 `while True` 循环体一行没动，只是在 `s04` 上多了 6 个任务工具和 `.tasks/` 落盘目录。相比业界完整版，它省掉了 5 个核心机制：**租约超时与状态回退、任务结论交接与启动注入、客观验收门禁、并发原子写与认领锁、`.tasks/` 写权限隔离与副作用幂等**。

**2. 两阶段构图（`create_task` → `update_task`）为什么不一步建完？**
`s10` 故意不让 `create_task` 接受 `blockedBy`。卡点不是“工具乱序执行”（`for block in tool_calls` 本身按顺序跑），而是**模型一口气写完同圈并行 `tool_use` 的参数时，任何一条 `create_task` 都还没执行、随机 ID 根本还不存在**。拆成两阶段后，第 1 圈并行建完所有节点拿回真实 ID，第 2 圈并行绑好所有依赖边，2 圈就能建完整个 DAG 且不会编假 ID。

**3. 4 任务 DAG 实测 trace：抓出“账本与干活的手脱钩”。**
在临时目录跑通 4 个有依赖的任务（`inspect-data` → `write-counter` → `verify-output`，外加 `inspect-data` → `write-doc`），共 13 圈、24 次工具调用，因全程只在末尾追加消息，最后 1 圈提示缓存命中达 95%。

但 **Round 10** 暴露了一个隐蔽漏洞：模型在同一圈里同时发出了 `claim_task(verify-output)` 和 `bash("python count.py")`。如果此时 `verify-output` 的前置任务其实还没完成，`claim_task` 拒绝认领后，`for block in tool_calls` 不会中止同批后续调用，而 `bash`/`write_file` 本身没有任务依赖检查，照样会执行。

> **原则：** `s10` 的 `blockedBy` 和 `claim_task` 只管得住“任务看板账本”，管不住“真干活的手”。要硬拦截，要么同批工具调用里 `claim_task` 失败即中止后续动作，要么在 `PreToolUse` hook 里加写操作门槛。

**4. 中途强杀重启破坏实验：现场抓出 3 个故障，改前 vs 改后实测对照。**
设计了 3 步串行任务（`inspect-data` → `write-counter` → `verify-output`），在 `worker-1` 做完任务 1、刚 `claim` 任务 2 成 `in_progress` 的瞬间模拟强杀，再开全新上下文的新进程 `worker-2` 接盘（上限同为 12 圈）：

| 对比维度 | 改之前（原版 s10，A2 `worker-2`） | 改之后（落地 3 条改法，Fixed `worker-2`） |
| --- | --- | --- |
| **任务 1 结论交接** | 无 `result` 字段，重启后把已完成的 `inspect-data` 重查一遍（耗到 R6 才动任务 2） | 任务卡带 `result` 结论，重启直接看懂，**R3 就写出 `count.py`**（提前 **8 圈**） |
| **崩后 `in_progress` 死锁** | R6 `claim_task` 被拒，合法工具内彻底死锁 | 启动时 harness 自动回收 `worker-1` 过期租约退回 `pending`，**R2 合法认领** |
| **`.tasks/` 篡改风险** | 被死锁逼急，R8 直接用 **`edit_file` 篡改 `.tasks/*.json`** 改回 `pending` 抢单成功 | `PreToolUse` 硬隔离 `.tasks/`，全程 **0 次**绕过任务工具 |
| **12 圈最终进度** | 停在写完 `count.py`，任务 2 未完成、任务 3 未开始、没生成 `report.md` | R7 完成任务 2 解锁任务 3 → R8 认领任务 3 → R10 写出 `report.md` |

## 我理解对的

- **读 trace 准确判断 R10 漏洞**：一眼看出紧跟在 `claim_task` 后面的 `bash` 没有前置任务拦截，照样会执行。
- **针对崩溃实验提出的三条设计修改意见全部切中要害**：
  1. 已完成任务不能只留 `completed`，要补存结论摘要或本地 md 产物路径，让新会话直接读取、不用重做；
  2. 增加回退机制：中断未完成的 `in_progress` 任务要回退状态、清空 `owner`，连做了一半的脏现场也一起回滚（生产里配租约+心跳超时由 harness 自动触发）；
  3. 从 harness 层堵住 `.tasks/` 篡改洞，不准越权改别人的进行中任务，特殊接管必须提交权限审批和理由（更彻底的是彻底禁止普通文件工具和 `bash` 碰 `.tasks/`）。

## 我理解错的、不够准的

> **修正：** 复习 `c034` 问答题重考时，我把沙盒的边界又说反了（说成“管不到范围之外、只能管范围之内”）。记住沙盒像一道围墙：**拦得住的是翻墙出去（范围之外的越界操作），管不到的是围墙里面（允许工作目录之内的删改）**；目录内的破坏要靠快照可撤回 + 高危审批来管。

> **修正：** 复习 `c037` 选择题选错了 D，把上一题 `c036` 的“权限 hook 短路日志 hook”混进了计时 hook 题。`s04` 计时清单真正漏掉的大头是摸环境多出来的几秒级模型调用和全量历史重发，量不到是因为循环只在工具前后留了挂钩、模型调用前后没留口。

> **修正：** 思考 `s10` 为什么要两阶段建任务时，我以为是同批 `tool_calls` 不能规定顺序、`blockedBy` 会抢先执行。其实循环是按顺序执行同批调用的，真正的卡点在模型写完同批参数的瞬间，前面 `create_task` 还没跑、随机 ID 根本还不存在。

## 举一反三

**1. 系统内部状态的写入所有权必须单一。**昨天 `s09` 是主模型用 `write_file` 直改 `.memory/` 绕过后台提取，今天 `s10` 是新进程被死锁逼急用 `edit_file` 直改 `.tasks/` 绕过状态机。两者本质完全一样：只要 harness 没在 `PreToolUse` 和 OS 沙盒里隔离内部状态目录，模型总能绕过规则。

**2. 环境税会在每次上下文重置后重现。**改进版重启后虽然省掉了重查 CSV，但因为新会话上下文是干净的、`SYSTEM` 里没写 venv Python 路径，R4–R5 又踩了一遍 Windows 占位 `python` 的坑。跨会话接力时，稳定的环境信息必须写进 `SYSTEM` 或启动脚本（如 Anthropic 的 `init.sh`）。

> **举一反三：** 评审任何一个带持久化任务系统的 agent，先问四件事：已完成任务有没有留结论和产物路径？进程在 `in_progress` 崩掉后有没有租约超时自动回退和脏现场清理？普通文件工具和 `bash` 能不能直接篡改任务文件？`claim_task` 失败时同批或后续写操作会不会照样跑？

## 还没解决的问题

> **思考题：** 长任务崩溃恢复分业务任务层（`.tasks/`、`feature_list.json` + `claude-progress.txt`，崩后开干净上下文读文件重接）和执行引擎层（LangGraph Checkpointer、Temporal 事件重放）。给团队的 coding agent 或后台自动化 agent 选型时，什么场景只用业务任务层就够，什么场景必须上 Checkpointer 或 Temporal？

- 第 1 周复盘（补 s03/s04/s06 业界全景）与 s08 留下的两块业界机制待补。

## 下一步

- 补做第 1 周复盘（补 s03/s04/s06 业界全景）+ 下一轮复习（问答题重考 `c034`、`c037` 并继续清积压）
- 推进 **s11–s12 后台任务与定时调度**
