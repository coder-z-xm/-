/**
 * PRdone · Mermaid 示例模板（编辑器模板按钮与初始内容）
 */

export const MERMAID_TEMPLATES = [
	{
		id: 'flowchart',
		name: '流程图',
		code: `flowchart TD
    A["调研与拆解需求"] --> B["拆成待办清单"]
    B --> C{"优先级是否明确?"}
    C -->|"是"| D["实现并验证"]
    C -->|"否"| E["补充 PRD 排序"]
    E --> D
    D --> F["导出 PNG 并交付"]`
	},
	{
		id: 'sequence',
		name: '时序图',
		code: `sequenceDiagram
    participant U as 用户
    participant P as PRdone
    participant M as Mermaid
    U->>P: 勾选待办并调整优先级
    P->>P: 生成 PRD 与实现顺序
    P->>M: 渲染实施路线图
    M-->>P: 返回 SVG
    P-->>U: 预览并导出 PNG`
	},
	{
		id: 'gantt',
		name: '甘特图',
		code: `gantt
    title PRdone 迭代计划
    dateFormat YYYY-MM-DD
    axisFormat %m-%d
    section 设计
    需求梳理 :a1, 2026-12-01, 3d
    section 开发
    待办清单 :a2, after a1, 5d
    PRD 转换 :a3, after a2, 3d
    Mermaid 导出 :a4, after a3, 4d`
	},
	{
		id: 'pie',
		name: '饼图',
		code: `pie title 待办完成情况
    "已完成" : 2
    "进行中" : 3
    "待开始" : 1`
	},
	{
		id: 'class',
		name: '类图',
		code: `classDiagram
    class Todo {
        +String id
        +String text
        +String priority
        +Boolean done
        +toggle()
    }
    class PrdBuilder {
        +orderTodos(todos)
        +buildMarkdown()
    }
    Todo --> PrdBuilder : 生成 PRD`
	},
	{
		id: 'state',
		name: '状态图',
		code: `stateDiagram-v2
    [*] --> Todo
    Todo --> Doing : 开始处理
    Doing --> Done : 验收通过
    Done --> [*]`
	}
]

export function findTemplate(id) {
	return MERMAID_TEMPLATES.find(item => item.id === id) || MERMAID_TEMPLATES[0]
}
