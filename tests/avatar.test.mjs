import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { normalizeAvatar, prepareAvatar, MAX_AVATAR_DATA_LENGTH } from '../src/core/avatar.js'
const require = createRequire(import.meta.url)
const auth = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')
const jpeg = (w = 256, h = 256) => 'data:image/jpeg;base64,' + Buffer.from([255,216,255,192,0,11,8,h>>8,h&255,w>>8,w&255,1,1,17,0,255,217]).toString('base64')
function sourceImage(w = 800, h = 600) {
	const bytes = Buffer.alloc(24)
	Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes)
	bytes.writeUInt32BE(w,16); bytes.writeUInt32BE(h,20)
	return new Blob([bytes], { type: 'image/png' })
}
function environment({ width = 800, height = 600, oversized = false, onEncode } = {}) {
	const draws = [], canvas = { width: 256, height: 256 }
	let releases = 0, encodes = 0
	return {
		draws, canvas, get releases() { return releases }, get encodes() { return encodes },
		supported: () => true,
		decode: async () => ({ width, height, source: 'decoded', release: () => { releases++ } }),
		createCanvas: () => ({ canvas, ctx: { fillRect() {}, drawImage: (...args) => draws.push(args) } }),
		canvasToBlob: async () => { encodes++; onEncode?.(); return { type: 'image/jpeg', size: oversized ? 100000 : 20000 } },
		blobToDataURL: async () => jpeg()
	}
}

test('avatar is center-cropped and re-encoded locally, then releases its canvas and decoder', async () => {
	const env = environment()
	assert.equal(await prepareAvatar(sourceImage(), { env }), jpeg())
	assert.deepEqual(env.draws[0], ['decoded',100,0,600,600,0,0,256,256])
	assert.equal(env.encodes,1); assert.equal(env.releases,1); assert.equal(env.canvas.width,0)
})
test('avatar processing rejects unsupported, oversized and huge-pixel sources before decoding', async () => {
	const env = environment(); env.decode = () => assert.fail('must reject before decode')
	await assert.rejects(prepareAvatar(new Blob(['<svg/>']),{env}), /JPG 和 PNG/)
	await assert.rejects(prepareAvatar({size:9*1024*1024},{env}), /8MB/)
	await assert.rejects(prepareAvatar(sourceImage(10000,10000),{env}), /尺寸过大/)
})
test('cancelled and over-budget encodes never produce an avatar and still release resources', async () => {
	const controller = new AbortController(), env = environment({ onEncode: () => controller.abort() })
	await assert.rejects(prepareAvatar(sourceImage(),{env,signal:controller.signal}), error=>error.name==='AbortError')
	assert.equal(env.releases,1); assert.equal(env.canvas.height,0)
	const large = environment({oversized:true})
	await assert.rejects(prepareAvatar(sourceImage(),{env:large}), /压缩后仍过大/)
	assert.equal(large.encodes,3); assert.equal(large.releases,1)
})
test('avatar validators reject external URLs, SVG payloads, malformed JPEG and excessive dimensions', () => {
	assert.equal(normalizeAvatar(jpeg()),jpeg())
	assert.equal(auth.validateAvatar(jpeg()),'')
	assert.equal(auth.validateAvatar(''),'')
	for(const bad of ['https://example.com/avatar.jpg','data:image/svg+xml;base64,PHN2Zz4=',null,'data:image/jpeg;base64,YQ==',jpeg(900,900),'data:image/jpeg;base64,'+'A'.repeat(MAX_AVATAR_DATA_LENGTH)])assert.ok(auth.validateAvatar(bad))
	assert.equal(normalizeAvatar('https://example.com/a.jpg'),'')
})

function server() {
	const rows = new Map([['A',{_id:'A',username:'alpha',nickname:'Alpha',bio:'',avatar:jpeg()}],['B',{_id:'B',username:'beta',nickname:'Beta',avatar:''}]])
	const db = { collection(name) { return {
		doc(id) { return { get: async()=>({data:rows.has(id)?[{...rows.get(id)}]:[]}), update:async patch=>{Object.assign(rows.get(id),patch)} } },
		where() { return {update:async()=>({updated:0})} }
	} } }
	const context={module:{exports:{}}, require: name=>name==='zhixu-auth-core'?auth:name==='./emailRecovery'?require('../uniCloud-alipay/cloudfunctions/zhixu-auth/emailRecovery.js'):require(name),uniCloud:{database:()=>db},console,Buffer,Date}
	vm.runInNewContext(fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/zhixu-auth/index.obj.js',import.meta.url),'utf8'),context)
	return {api:context.module.exports,rows}
}
test('cloud profile saves/removes avatars only for the authenticated user and preserves omitted avatars', async () => {
	const h=server(), token=auth.signToken({uid:'A'})
	let result=await h.api.updateProfile({token,nickname:'Updated',bio:'new'})
	assert.equal(result.user.avatar,jpeg())
	result=await h.api.updateProfile({token,nickname:'Updated',bio:'new',avatar:''})
	assert.equal(result.user.avatar,''); assert.equal(h.rows.get('A').avatar,'')
	result=await h.api.updateProfile({token,nickname:'Updated',avatar:jpeg(128,128),uid:'B'})
	assert.equal(result.user.avatar,jpeg(128,128)); assert.equal(h.rows.get('B').avatar,'')
	assert.equal((await h.api.me({token})).user.avatar,jpeg(128,128))
	assert.equal((await h.api.updateProfile({token,nickname:'Bad',avatar:'javascript:bad'})).code,'INVALID_AVATAR')
	assert.equal(h.rows.get('A').nickname,'Updated')
	assert.equal((await h.api.updateProfile({token:'bad',nickname:'Bad',avatar:jpeg()})).ok,false)
})
test('local profile restores custom avatars after reload and clears them on logout or explicit removal', () => {
	const storage=new Map()
	const source=fs.readFileSync(new URL('../src/core/userStore.js',import.meta.url),'utf8').replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g,'').replace(/export /g,'')
	const boot=()=>vm.runInNewContext(source+';({user,login,logout,ensureUserLoaded})',{
		reactive:x=>x,normalizeAvatar,subscribeCloudSession(){},readCloudSession:()=>null,clearCloudSession(){},
		localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},console
	})
	const first=boot();first.login({name:'Alpha',avatar:jpeg()})
	const second=boot();second.ensureUserLoaded();assert.equal(second.user.avatar,jpeg())
	second.login({name:'New name'});assert.equal(second.user.avatar,jpeg())
	second.login({name:'New name',avatar:''});assert.equal(second.user.avatar,'')
	second.logout();assert.equal(second.user.avatar,'')
})

test('cloud avatar round trips survive a late profile refresh and old services cannot report false success', async () => {
	let finishMe, finishSave, payload
	const storage = new Map()
	const api = vm.runInNewContext(fs.readFileSync(new URL('../src/core/cloud.js',import.meta.url),'utf8').replace(/export /g,'')+';({saveCloudSession,readCloudSession,cloudMe,cloudUpdateProfile})',{
		localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
		uniCloud:{importObject:()=>({me:()=>new Promise(resolve=>{finishMe=resolve}),updateProfile:data=>{payload=data;return new Promise(resolve=>{finishSave=resolve})}})}
	})
	api.saveCloudSession({token:'token',user:{uid:'A',nickname:'Alpha',avatar:''}})
	const refresh=api.cloudMe()
	const save=api.cloudUpdateProfile({nickname:'Alpha',bio:'',avatar:jpeg()})
	assert.equal(payload.avatar,jpeg())
	finishSave({ok:true,user:{uid:'A',nickname:'Alpha',avatar:jpeg()}});await save
	finishMe({ok:true,user:{uid:'A',nickname:'Old',avatar:''}})
	assert.equal((await refresh).avatar,jpeg());assert.equal(api.readCloudSession().user.avatar,jpeg())
	const failed=api.cloudUpdateProfile({nickname:'Alpha',bio:'',avatar:jpeg(128,128)})
	finishSave({ok:true,user:{uid:'A',nickname:'Alpha'}})
	await assert.rejects(failed,error=>error.code==='AVATAR_SAVE_FAILED')
	assert.equal(api.readCloudSession().user.avatar,jpeg())
})

test('avatar picker ignores a late image after hiding or changing identity', async () => {
	const source=fs.readFileSync(new URL('../components/avatar-picker/avatar-picker.vue',import.meta.url),'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[^\n]+/g,'')
	for(const cancelWith of ['hide','identity','unmount']) {
		let resolveImage, hide, changeIdentity, unmount, processingStarted
		const started = new Promise(resolve => { processingStarted = resolve })
		const events=[], props={identity:'A',disabled:false,modelValue:''}
		const api=vm.runInNewContext(source+';({choose,choosing,error})',{
			defineProps:()=>props,defineEmits:()=>((...event)=>events.push(event)),ref:value=>({value}),
			watch:(_,callback)=>{changeIdentity=callback},onHide:callback=>{hide=callback},onBeforeUnmount:callback=>{unmount=callback},AbortController,
			pickFile:async()=>sourceImage(),prepareAvatar:()=>{processingStarted();return new Promise(resolve=>{resolveImage=resolve})}
		})
		const pending=api.choose();await started
		if(cancelWith==='hide')hide()
		else if(cancelWith==='identity'){props.identity='B';changeIdentity()}
		else unmount()
		resolveImage(jpeg());await pending
		assert.equal(api.choosing.value,false)
		assert.equal(events.some(event=>event[0]==='update:modelValue'),false,cancelWith)
	}
})
