import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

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

test('active page detection handles route queries, cached tabs and page metadata',async()=>{
	const {isCurrentPage}=await import('../src/core/navigation.js')
	assert.equal(isCurrentPage('/pages/index/index',[{route:'pages/index/index?from=mail'}]),true)
	assert.equal(isCurrentPage('/pages/index/index',[{$page:{fullPath:'/pages/index/index'}}]),true)
	assert.equal(isCurrentPage('/pages/index/index',[{$page:{fullPath:'/'}}]),true)
	assert.equal(isCurrentPage('/pages/index/index',[{route:'pages/index/index'},{route:'pages/detail/detail'}]),false)
	assert.equal(isCurrentPage('/pages/index/index',[]),false)
})

test('header links to the active tab never hide or pause the current page',async()=>{
	const {isCurrentPage}=await import('../src/core/navigation.js')
	const source=fs.readFileSync(new URL('../components/app-header/app-header.vue',import.meta.url),'utf8')
	const go=source.slice(source.indexOf('function go(url)'),source.indexOf('function goBack()'))
	const calls=[],recorded=[];let active=true
	const context={isCurrentPage:url=>isCurrentPage(url,[{route:'pages/index/index'}]),recordTabRoute:url=>recorded.push(url),uni:{switchTab:options=>{active=false;calls.push(options)}}}
	vm.runInNewContext(go+';go("/pages/index/index")',context)
	assert.equal(active,true);assert.equal(calls.length,0);assert.equal(recorded.length,0)
	vm.runInNewContext('go("/pages/notes/notes")',context);assert.equal(calls.length,1);assert.equal(recorded[0],'/pages/notes/notes')
})
