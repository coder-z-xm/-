import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source=fs.readFileSync(new URL('../components/review-inbox/review-inbox.vue',import.meta.url),'utf8')
function harness(){
	const listeners=new Map(),hooks={},reads=[],routes=[],watches=[]
	let refreshes=0,focused=0
	const context={ref:value=>({value}),getCurrentInstance:()=>({uid:1}),onMounted:fn=>{hooks.mount=fn},onBeforeUnmount:fn=>{hooks.unmount=fn},watch:(read,fn)=>watches.push(fn),nextTick:fn=>fn?.(),isDark:{value:false},user:{id:'local'},notePreviewText:()=>'',openReviewQueue:id=>routes.push(id),readReviewNotice:(id,time)=>reads.push({id,time}),refreshReviews:()=>refreshes++,reviewNotices:{value:[]},reviewState:{error:''},unreadReviewCount:{value:0},window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)}}
	const script=source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*\n/gm,'')
	vm.runInNewContext(script+';globalThis.api={open,trigger,toggleInbox,openNotice,openCurve,closeInbox}',context)
	context.api.trigger.value={focus(){focused++}}
	hooks.mount()
	return{api:context.api,reads,routes,listeners,watches,hooks,get refreshes(){return refreshes},get focused(){return focused}}
}
test('mail icon opens its list without completing or automatically marking every reminder read',()=>{
	const h=harness();h.api.toggleInbox();assert.equal(h.api.open.value,true);assert.equal(h.refreshes,1);assert.equal(h.reads.length,0);assert.equal(h.routes.length,0)
	h.api.openNotice({note:{id:'note-a'},nextAt:123});assert.equal(h.api.open.value,false);assert.deepEqual(h.reads,[{id:'note-a',time:123}]);assert.deepEqual(h.routes,['note-a'])
	h.api.toggleInbox();h.api.openCurve();assert.equal(h.api.open.value,false);assert.equal(h.routes.at(-1),undefined)
})
test('Escape, navigation and account switching close the inbox; global listeners are cleaned up',()=>{
	const h=harness();h.api.toggleInbox();let prevented=false
	h.listeners.get('keydown')({key:'Escape',preventDefault(){prevented=true}});assert.equal(prevented,true);assert.equal(h.api.open.value,false);assert.equal(h.focused,1)
	h.api.toggleInbox();h.listeners.get('hashchange')();assert.equal(h.api.open.value,false)
	h.api.toggleInbox();h.watches[0]();assert.equal(h.api.open.value,false)
	h.hooks.unmount();assert.equal(h.listeners.size,0)
})
