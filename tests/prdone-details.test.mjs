import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { PRIORITIES,createTodo,normalizeTodos,updateTodoDetails,nextPriority } from '../prdone-app/common/todoStore.js'
import { parseTodoDate,formatTodoDate } from '../prdone-app/common/todoDetails.js'
import { orderTodos,todoToMermaid } from '../prdone-app/common/prd.js'

test('switching route order updates both generated source and the already-open preview',()=>{
	const source=fs.readFileSync(new URL('../prdone-app/components/prdone-view.vue',import.meta.url),'utf8')
	const functions=source.slice(source.indexOf('function changeRouteSort('),source.indexOf('async function copyMermaid('))
	const todos={value:[{id:'late',text:'晚任务',priority:'P0',startAt:200},{id:'early',text:'早任务',priority:'P4',startAt:100}]},mermaidCode={value:''},prdOptions={sortBy:'priority'},calls=[]
	const context={todos,mermaidCode,prdOptions,activeTab:{value:'mermaid'},todoToMermaid,persistPrdMeta(){},persistMermaid(){},scheduleRender:value=>calls.push(value),notify(){}}
	vm.runInNewContext(functions+';changeRouteSort("time")',context)
	assert.ok(mermaidCode.value.indexOf('早任务')<mermaidCode.value.indexOf('晚任务'));assert.match(mermaidCode.value,/按时间/);assert.deepEqual(calls,[true])
	vm.runInNewContext('changeRouteSort("priority")',context);assert.ok(mermaidCode.value.indexOf('晚任务')<mermaidCode.value.indexOf('早任务'));assert.deepEqual(calls,[true,true])
})
test('five priorities, optional second-resolution dates and custom colors round trip without losing legacy values',()=>{
	assert.equal(PRIORITIES.length,5);assert.equal(nextPriority('P4'),'P0')
	const start=parseTodoDate('2026-12-15T08:09:10'),end=parseTodoDate('2026-12-15 12:13:14');assert.equal(start.ok,true);assert.equal(formatTodoDate(start.value),'2026-12-15 08:09:10');assert.equal(parseTodoDate('2026-02-30T12:00:00').ok,false);assert.deepEqual(parseTodoDate(''),{ok:true,value:0})
	const original=createTodo('任务',{id:'a'}).todo
	const changed=updateTodoDetails([original],'a',{text:'编辑任务',priority:'P4',startAt:start.value,completedAt:end.value,color:'#46a'})
	assert.equal(changed.error,'');const loaded=normalizeTodos(changed.todos)[0];assert.equal(loaded.startAt,start.value);assert.equal(loaded.completedAt,end.value);assert.equal(loaded.color,'#4466aa');assert.equal(loaded.priority,'P4');assert.equal(loaded.createdAt,original.createdAt)
	assert.match(updateTodoDetails([loaded],'a',{...loaded,completedAt:start.value-1}).error,/早于/)
	assert.match(updateTodoDetails([loaded],'a',{...loaded,color:'#aaa;fill:url(x)'}).error,/颜色/)
	const cleared=normalizeTodos(updateTodoDetails([loaded],'a',{...loaded,startAt:0,completedAt:0,color:''}).todos)[0];assert.equal(cleared.startAt,0);assert.equal(cleared.completedAt,0)
})
test('Mermaid uses the chosen ordering and safe per-task colors',()=>{
	const tasks=[{id:'a',text:'稍后的紧急任务',priority:'P0',startAt:200,color:'#1166aa'},{id:'b',text:'先开始的普通任务',priority:'P2',startAt:100},{id:'c',text:'无日期任务',priority:'P4'}]
	assert.deepEqual(orderTodos(tasks).map(item=>item.id),['a','b','c']);assert.deepEqual(orderTodos(tasks,{sortBy:'time'}).map(item=>item.id),['b','a','c'])
	const chart=todoToMermaid(tasks,{sortBy:'time'});assert.ok(chart.indexOf('先开始')<chart.indexOf('稍后'));assert.match(chart,/style S2 fill:#1166aa,stroke:#1166aa,color:#ffffff/)
	assert.doesNotMatch(todoToMermaid([{...tasks[0],color:'red;click S1 callback'}]),/style S1/)
})
