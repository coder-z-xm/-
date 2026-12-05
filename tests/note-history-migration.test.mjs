/**
 * noteHistory.copyNoteHistory：复制来源历史到迁移副本时，
 * 必须与副本已有的 / 同期新增的检查点合并，而不是整组覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const NL = String.fromCharCode(10)
const stripModule = source =>
	source
		.split(NL)
		.filter(line => !line.trimStart().startsWith('import '))
		.map(line => line.replace(/^export /, ''))
		.join(NL)

function historyHarness(seed = {}) {
	const meta = new Map(Object.entries(seed).map(([key, value]) => [key, structuredClone(value)]))
	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		getMeta: async key => (meta.has(key) ? structuredClone(meta.get(key)) : undefined),
		setMeta: async (key, value) => { meta.set(key, structuredClone(value)); return value }
	}
	const source = fs.readFileSync(new URL('../src/core/noteHistory.js', import.meta.url), 'utf8')
	vm.runInNewContext(
		`${stripModule(source)}
		 globalThis.api = { listNoteVersions, recordNoteVersion, reassignNoteHistory, copyNoteHistory, versionSnapshot };`,
		context
	)
	return { ...context.api, meta }
}

const entry = (id, at, noteId, ownerId, content = id) => ({
	id, at, reason: 'edit', noteId, ownerId,
	title: '标题', content, category: '数学', tags: [], cards: [], updatedAt: at
})

test('copying history merges source checkpoints into the copy without losing existing ones', async () => {
	const metaSeed = {
		'note-history:v2:source_local': [entry('s1', 100, 'source_local', 'local'), entry('s2', 200, 'source_local', 'local')],
		'note-history:v2:target_copy': [entry('t1', 300, 'target_copy', 'author-a')]
	}
	const h = historyHarness(metaSeed)

	const copied = await h.copyNoteHistory(
		{ id: 'source_local', ownerId: 'local' },
		{ id: 'target_copy', ownerId: 'author-a' }
	)
	assert.equal(copied, 2)

	const merged = h.meta.get('note-history:v2:target_copy')
	assert.equal(merged.length, 3)
	assert.deepEqual(merged.map(item => item.id), ['t1', 's2', 's1'], '按时间倒序且三类都在')
	assert.equal(merged.find(item => item.id === 's1').noteId, 'target_copy')
	assert.equal(merged.find(item => item.id === 's1').ownerId, 'author-a')

	// 重复复制幂等
	assert.equal(await h.copyNoteHistory(
		{ id: 'source_local', ownerId: 'local' },
		{ id: 'target_copy', ownerId: 'author-a' }
	), 0)
	assert.equal(h.meta.get('note-history:v2:target_copy').length, 3)

	// 来源历史保持原样
	assert.equal(h.meta.get('note-history:v2:source_local').length, 2)
})

test('a checkpoint recorded while history is being copied is preserved', async () => {
	const h = historyHarness({
		'note-history:v2:source_local': [entry('s1', 100, 'source_local', 'local')],
		'note-history:v2:target_copy': [entry('t1', 200, 'target_copy', 'author-a')]
	})

	// 两个操作同时进入 noteHistory 的串行链
	const copied = h.copyNoteHistory(
		{ id: 'source_local', ownerId: 'local' },
		{ id: 'target_copy', ownerId: 'author-a' }
	)
	const recorded = h.recordNoteVersion(
		{ id: 'target_copy', ownerId: 'author-a', title: '新增', content: '复制期间的新内容', category: '数学', tags: [], cards: [], updatedAt: 400 },
		'edit'
	)
	await Promise.all([copied, recorded])

	const merged = h.meta.get('note-history:v2:target_copy')
	const ids = merged.map(item => item.id)
	assert.ok(ids.includes('t1'), '原有检查点必须保留')
	assert.ok(ids.includes('s1'), '从来源复制的检查点必须保留')
	assert.equal(merged.length, 3, '加上复制期间新增的检查点')
	assert.equal(merged[0].content, '复制期间的新内容')
})

test('copying history between the same id is a no-op', async () => {
	const h = historyHarness({
		'note-history:v2:same': [entry('x1', 100, 'same', 'local')]
	})
	assert.equal(await h.copyNoteHistory({ id: 'same', ownerId: 'local' }, { id: 'same', ownerId: 'author-a' }), 0)
	assert.equal(h.meta.get('note-history:v2:same').length, 1)
})
