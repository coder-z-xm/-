import test from 'node:test'
import assert from 'node:assert/strict'

test('tab back visits previous pages without creating a two-page loop', async () => {
	const nav = await import('../src/core/navigation.js?back-test')
	nav.recordTabRoute('/pages/index/index'); nav.recordTabRoute('/pages/notes/notes'); nav.recordTabRoute('/pages/mine/mine')
	assert.equal(nav.previousTabRoute(), '/pages/notes/notes')
	nav.recordTabRoute('/pages/notes/notes')
	assert.equal(nav.previousTabRoute(), '/pages/index/index')
	nav.recordTabRoute('/pages/index/index')
	assert.equal(nav.previousTabRoute(), '/pages/index/index')
})

test('non-tab routes do not pollute the tab history', async () => {
	const nav = await import('../src/core/navigation.js?route-test')
	nav.recordTabRoute('pages/share/share'); nav.recordTabRoute('pages/detail/detail?id=private'); nav.recordTabRoute('pages/notes/notes?query=1')
	assert.equal(nav.previousTabRoute(), '/pages/share/share')
})
