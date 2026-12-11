// Local, read-only demonstrations. Never uploaded or presented as real cloud accounts.
const examples = [
	['sets', '用集合整理一次课程复习', '离散数学', ['集合', '复习'], '山岚', '把知识点按章节列成集合，再用交集找到反复出现的概念。复习路线也可以从一个简单的集合关系开始。', '## 先列出范围\n\n把本周要复习的知识点写成集合 A，把错题涉及的知识点写成集合 B。交集 A ∩ B 是这次最值得优先复习的部分。\n\n## 给概念一个例子\n\n对每个概念补上一个正例和一个反例。比如“属于”描述元素和集合的关系，“包含”描述两个集合之间的关系。\n\n## 回到题目\n\n完成一题后，标记它用到了哪些概念，再回看这些概念之间的联系。\n\n> 这是本地共享演示笔记，作者名为虚构样例。'],
	['convolution', '卷积：从滑动与叠加理解公式', '信号与系统', ['卷积', '信号'], '远山', '固定一个序列，翻转并移动另一个序列，逐项相乘再相加。卷积把每个位置的重合程度记录下来。', '## 从一个短序列开始\n\n设 x = [1, 2]，h = [1, 1]，逐项计算可以得到线性卷积 [1, 3, 2]。\n\n$$y(n)=\\sum_{k=-\\infty}^{\\infty}x(k)h(n-k)$$\n\n中间一项为 1×1 + 2×1 = 3。先手算小例子，再观察长序列，有助于把求和符号和移动过程对应起来。\n\n> 这是本地共享演示笔记，作者名为虚构样例。'],
	['waves', '用一张图记住振幅、频率与相位', '物理札记', ['简谐运动', '波'], '拾光', '先固定两个参数，只改变一个参数。把变化拆开看，比一次记住所有符号更容易建立直觉。', '## 振幅决定范围\n\n$$x(t)=A\\cos(2\\pi f t+\\varphi)$$\n\nA 决定位移的最大绝对值；f 决定单位时间的振动次数，周期 T = 1/f；φ 描述起始相位。\n\n每次只改变一个参数，同时记录曲线的变化，再用一句话解释原因。\n\n> 这是本地共享演示笔记，作者名为虚构样例。'],
	['reading', '给读过的书留三个问题', '读书摘录', ['阅读', '提问'], '纸舟', '作者想解决什么问题？用了什么证据？我能用自己的例子重新解释吗？三个问题可以成为下一次回看的入口。', '## 读完一节后\n\n1. 用一句话写下作者讨论的问题。\n2. 找到支持结论的一条关键证据。\n3. 用自己的例子重新解释它。\n\n摘录不必很长。把原文与自己的理解分开记录，下次回来时，就能看见自己在哪一步产生了疑问。\n\n> 这是本地共享演示笔记，作者名为虚构样例。'],
	['graph', '从一条路径认识图的连通性', '离散数学', ['图论', '路径'], '青禾', '先画顶点，再画边，最后追踪能否从一个顶点走到另一个顶点。定义可以从一条看得见的路径开始。', '## 画一个小图\n\n画出四个顶点 A、B、C、D，连接 AB、BC、CD。任意两个顶点之间都存在路径，所以这是一个连通图。\n\n## 移走一条边\n\n移走 BC，图分成两个连通分量。由此可以理解桥：删除后会使连通分量数增加的边。\n\n## 检查边界情况\n\n再尝试一个环。环上移走一条边后仍连通，因此不是每条边都是桥。\n\n> 这是本地共享演示笔记，作者名为虚构样例。']
]
export const sharedSamples = examples.map(([key, title, category, tags, author, summary, content], index) => ({
	id: 'demo_shared_' + key, ownerId: 'demo-other', published: true, demo: true,
	title, category, tags, author: author + '（演示）', summary, content,
	attachments: [], cards: [], createdAt: Date.UTC(2026, 10, 25 + index), updatedAt: Date.UTC(2026, 10, 25 + index), cloudVersion: 0
}))
export const getSharedSample = id => sharedSamples.find(note => note.id === id) || null

export function communityNotes(notes, currentUserId = '', minimum = 5) {
	const result = [...notes]
	let count = result.filter(note => note.published && note.ownerId && note.ownerId !== 'local' && note.ownerId !== currentUserId).length
	for (const sample of sharedSamples) {
		if (count >= minimum) break
		if (!result.some(note => note.id === sample.id)) { result.push(sample); count++ }
	}
	return result
}
export function featuredCommunityNotes(notes, currentUserId = '') {
	return communityNotes(notes, currentUserId).filter(note => note.published && note.ownerId && note.ownerId !== 'local' && note.ownerId !== currentUserId).slice(0, 8)
}
