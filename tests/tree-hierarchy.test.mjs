import test from 'node:test'
import assert from 'node:assert/strict'
import {
	HOOK_RADIUS, TOPIC_HEIGHT, TOPIC_WIDTH,
	childTreePosition, descendantsOf, endPointOf, findHookTarget,
	hookPointOf, readTreeParents, sanitizeTreeParents, settleChildTreeNode, planTreeParenting, selectedTreeRoots
} from '../src/core/treeLayout.js'

test('readTreeParents rejects corrupt storage, bad ids and prototype keys', () => {
	for (const raw of ['{', '[]', 'null', '1', 'true', '', null, undefined, [], 7]) assert.deepEqual(readTreeParents(raw), {})
	const raw = '{"a":"root","b":"a","bad key!":"a","c":"bad key!","d":"__proto__","__proto__":"a",'
		+ '"constructor":"a","e":"constructor","prototype":"a","f":"' + 'x'.repeat(121) + '"}'
	const parents = readTreeParents(raw)
	assert.deepEqual(parents, { a: 'root', b: 'a' })
	assert.equal(Object.hasOwn(parents, '__proto__'), false)
	assert.equal(Object.hasOwn(parents, 'constructor'), false)
	assert.equal(Object.getPrototypeOf(parents), Object.prototype)
	assert.deepEqual(readTreeParents({ a: 'root', b: 'a' }), { a: 'root', b: 'a' })
})

test('sanitizeTreeParents drops self, missing endpoints and every cycle member', () => {
	const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
	assert.deepEqual(sanitizeTreeParents(nodes, { b: 'a', c: 'b', d: 'ghost', a: 'a', zzz: 'a' }), { b: 'a', c: 'b' })
	assert.deepEqual(sanitizeTreeParents(nodes, { a: 'b', b: 'a', c: 'a' }), { c: 'a' })
	assert.deepEqual(sanitizeTreeParents(nodes, { a: 'b', b: 'c', c: 'a' }), {})
	assert.deepEqual(sanitizeTreeParents(nodes, null), {})
	assert.deepEqual(sanitizeTreeParents(undefined, { a: 'b' }), {})
	assert.equal(Object.getPrototypeOf(sanitizeTreeParents(nodes, { b: 'a' })), Object.prototype)
})

test('descendantsOf follows the parent map and tolerates cycles', () => {
	const parents = { b: 'a', c: 'b', d: 'b', e: 'x', a: 'c' }
	assert.deepEqual([...descendantsOf('a', parents)].sort(), ['b', 'c', 'd'])
	assert.deepEqual([...descendantsOf('b', parents)].sort(), ['a', 'c', 'd'])
	assert.deepEqual([...descendantsOf('nobody', parents)], [])
	assert.deepEqual([...descendantsOf('a', null)], [])
	assert.deepEqual([...descendantsOf('a', {})], [])
})

test('hook sits on the side facing the root while the end stays on the outer side', () => {
	assert.deepEqual(hookPointOf({ x: 100, y: 50 }), { x: 100 - TOPIC_WIDTH / 2, y: 50 })
	assert.deepEqual(hookPointOf({ x: -100, y: 50 }), { x: -100 + TOPIC_WIDTH / 2, y: 50 })
	assert.deepEqual(endPointOf({ x: 100, y: 50 }), { x: 100 + TOPIC_WIDTH / 2, y: 77 })
	assert.deepEqual(endPointOf({ x: -100, y: 50 }), { x: -100 - TOPIC_WIDTH / 2, y: 77 })
	assert.deepEqual(hookPointOf(undefined), { x: -TOPIC_WIDTH / 2, y: 0 })
	assert.doesNotThrow(() => endPointOf(null))
})

test('findHookTarget honors the radius but never hooks onto self or descendants', () => {
	const target = { id: 't1', x: 300, y: 100 }
	const end = endPointOf(target)
	// 右侧拖拽卡片的挂钩在左缘，中心需比末端再向右一张卡宽。
	const dragPoint = { x: end.x + TOPIC_WIDTH / 2, y: end.y }
	assert.equal(findHookTarget('drag', dragPoint, [target]), 't1')
	assert.equal(findHookTarget('drag', { x: dragPoint.x, y: dragPoint.y + HOOK_RADIUS }, [target]), 't1')
	assert.equal(findHookTarget('drag', { x: dragPoint.x, y: dragPoint.y + HOOK_RADIUS + 8 }, [target]), '')
	assert.equal(findHookTarget('drag', dragPoint, [{ id: 'drag', x: target.x, y: target.y }]), '')
	assert.equal(findHookTarget('drag', dragPoint, [{ id: 'kid', x: target.x, y: target.y }], { kid: 'drag' }), '')
	const far = { id: 'far', x: target.x, y: target.y + 40 }
	assert.equal(findHookTarget('drag', dragPoint, [far, target]), 't1')
	assert.doesNotThrow(() => findHookTarget('drag', undefined, undefined, undefined))
})

test('findHookTarget also accepts dropping the hook onto a card body', () => {
	const target = { id: 't1', x: 300, y: 100 }
	// 右侧拖拽卡片的挂钩在左缘；中心 (402,100) 时挂钩落在目标卡片内部。
	assert.equal(findHookTarget('drag', { x: 402, y: 100 }, [target]), 't1')
	// 卡片上边缘附近 20px 也算，40px 以外不算。
	assert.equal(findHookTarget('drag', { x: 402, y: 100 - TOPIC_HEIGHT / 2 - 20 }, [target]), 't1')
	assert.equal(findHookTarget('drag', { x: 402, y: 100 - TOPIC_HEIGHT / 2 - 40 }, [target]), '')
})

test('childTreePosition puts the child hook beside the parent end on the outward side', () => {
	const right = childTreePosition({ x: 300, y: 100 })
	assert.deepEqual(right, { x: 300 + TOPIC_WIDTH, y: 167 })
	const left = childTreePosition({ x: -300, y: 100 })
	assert.deepEqual(left, { x: -300 - TOPIC_WIDTH, y: 167 })
	assert.deepEqual(childTreePosition({ x: 0, y: 0 }), { x: TOPIC_WIDTH, y: 67 })
	const rightHook = hookPointOf(right), rightEnd = endPointOf({ x: 300, y: 100 })
	assert.ok(Math.hypot(rightHook.x - rightEnd.x, rightHook.y - rightEnd.y) <= HOOK_RADIUS)
	const leftHook = hookPointOf(left), leftEnd = endPointOf({ x: -300, y: 100 })
	assert.ok(Math.hypot(leftHook.x - leftEnd.x, leftHook.y - leftEnd.y) <= HOOK_RADIUS)
	assert.doesNotThrow(() => childTreePosition(undefined))
})

test('settleChildTreeNode avoids cards without the |x|>=220 clamp', () => {
	// 靠近根的位置保持原样：不会被推到 220 之外。
	assert.deepEqual(settleChildTreeNode('kid', { x: 0, y: 0 }, []), { x: 0, y: 0 })
	assert.deepEqual(settleChildTreeNode('kid', { x: 10, y: 10 }, []), { x: 8, y: 8 })
	const blocker = { id: 'other', x: 8, y: 8 }
	const moved = settleChildTreeNode('kid', { x: 8, y: 8 }, [blocker])
	assert.ok(Math.abs(moved.y - blocker.y) >= TOPIC_HEIGHT + 20)
	assert.ok(Math.abs(moved.x - blocker.x) < TOPIC_WIDTH + 20)
	assert.deepEqual(settleChildTreeNode('kid', { x: 8, y: 8 }, [{ id: 'kid', x: 8, y: 8 }]), { x: 8, y: 8 })
	assert.deepEqual(settleChildTreeNode('kid', { x: -9000, y: 20000 }, []), { x: -6000, y: 6000 })
	assert.deepEqual(settleChildTreeNode('kid', { x: 9000, y: -9000 }, []), { x: 6000, y: -6000 })
	assert.deepEqual(settleChildTreeNode('kid', undefined, undefined), { x: 0, y: 0 })
})

test('batch parenting preserves selected branches and rejects self, descendants and missing parents',()=>{
	const nodes=['a','b','c','parent','other'].map(id=>({id})),parents={b:'a',c:'b',other:'a'}
	assert.deepEqual(selectedTreeRoots(['a','b','c'],parents),['a'])
	const plan=planTreeParenting(['a','b','c'],'parent',nodes,parents)
	assert.deepEqual(plan.roots,['a']);assert.deepEqual(plan.parents,{a:'parent',b:'a',c:'b',other:'a'})
	for(const target of ['a','b','c','other','missing'])assert.equal(planTreeParenting(['a','b'],target,nodes,parents),null)
	assert.deepEqual(planTreeParenting(['b','c'],'',nodes,parents).parents,{c:'b',other:'a'})
	assert.equal(planTreeParenting(['__proto__'],'parent',[...nodes,{id:'__proto__'}],{}),null)
	assert.deepEqual(parents,{b:'a',c:'b',other:'a'})
})
