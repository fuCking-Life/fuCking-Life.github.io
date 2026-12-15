五个交易日的判断，第二天跌了 8%，现在就该总结失败教训吗？读 TradingAgents v0.7.1 时，我发现记录决策、算出结果、解释原因是三个不同的步骤。以下数字是纸上推演，不是回测成绩。

## 先记下决策，等到能结算

[store_decision](https://github.com/TauricResearch/TradingAgents/blob/c4544913a14ed3df5f1ed7b9e8483270ce20682a/tradingagents/memory/log.py#L32) 先写一条 `pending` 记录。[settle_pending](https://github.com/TauricResearch/TradingAgents/blob/c4544913a14ed3df5f1ed7b9e8483270ce20682a/tradingagents/memory/settlement.py#L136) 在后续运行时检查价格数据。观察窗口不完整就先跳过，拿到结果后才调用反思模型。

假设标的上涨 10%，基准上涨 20%。赚钱与落后基准 10 个百分点同时成立。要判断哪一项构成成功，先看原始目标，不能在看到结果后换标准。

## 反思模型还缺什么

如果当初看好新品，股价却因收购而上涨，单看涨幅容易把新品当成原因。[原版反思函数](https://github.com/TauricResearch/TradingAgents/blob/c4544913a14ed3df5f1ed7b9e8483270ce20682a/tradingagents/memory/reflection.py#L36) 将决策与收益信息交给模型，并没有主动调查期间事件。

我的改进设想是允许按需查证，同时保留“证据不足”这一结论。哪怕相关性看起来很高，也不能因此跳过核实。还要限制能查到的历史版本：三月公布营收 100 亿，六月修正为 80 亿，回放四月决策时应该读到 100 亿。[SEC 数据源的版本选择](https://github.com/TauricResearch/TradingAgents/blob/c4544913a14ed3df5f1ed7b9e8483270ce20682a/tradingagents/dataflows/vendors/sec_edgar.py#L154) 按申报日筛选当时可用的数值。

## 把问题换成发券

七天有效的优惠券，第三天已有三成用户下单。同期平台在做大促，我注意到不能把增量全算给优惠券，却漏了观察窗口还没结束。即使等满七天，仍要有同期可比的对照组，才能更可靠地估计发券的作用。

同样，评估长期记忆可以在相同任务上对比开启和关闭记忆的版本。命中只表示取到了资料，无法证明资料帮了忙。下一步值得看具体执行记录：总体成功率上升时，哪些原本能完成的任务反而失败了？
