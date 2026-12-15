import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import {fromCloudNote,toCloudPayload} from '../src/core/cloudModel.js'
const require=createRequire(import.meta.url),auth=require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')
const A='u_aaaaaaaaaaaaaaaaaaaaaaaa',B='u_bbbbbbbbbbbbbbbbbbbbbbbb',C='u_cccccccccccccccccccccccc'
function database(){
	const tables=new Map()
	function collection(name){
		if(!tables.has(name))tables.set(name,new Map());const rows=tables.get(name)
		function query(filter={},skip=0,limit=100){const matches=row=>Object.entries(filter).every(([key,value])=>row[key]===value)
			return {where:next=>query({...filter,...next},skip,limit),orderBy:()=>query(filter,skip,limit),skip:value=>query(filter,value,limit),limit:value=>query(filter,skip,value),get:async()=>({data:structuredClone([...rows.values()].filter(matches).slice(skip,skip+limit))}),count:async()=>({total:[...rows.values()].filter(matches).length}),doc:id=>({get:async()=>({data:rows.has(id)?[structuredClone(rows.get(id))]:[]}),set:async value=>{rows.set(id,structuredClone({...value,_id:id}));return{updated:1}},update:async value=>{if(!rows.has(id))return{updated:0};rows.set(id,structuredClone({...rows.get(id),...value}));return{updated:1}}})}
		}
		return query()
	}
	return {tables,collection}
}
async function harness(){
	const db=database();for(const [id,username]of [[A,'alice'],[B,'bob'],[C,'carol']])await db.collection('zhixu-users').doc(id).set({username,nickname:username})
	const load=name=>{const context={module:{exports:{}},uniCloud:{database:()=>db},require:spec=>spec==='zhixu-auth-core'?auth:spec==='./formula-types.json'?require('../uniCloud-alipay/cloudfunctions/zhixu-notes/formula-types.json'):require(spec),Date,console};vm.runInNewContext(fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/'+name+'/index.obj.js',import.meta.url),'utf8'),context);return context.module.exports}
	return{db,social:load('zhixu-social'),notes:load('zhixu-notes'),token:Object.fromEntries([A,B,C].map(id=>[id,auth.signToken({uid:id})]))}
}
test('friendships require the recipient, block overrides all scopes and removing a friend revokes friend scopes',async()=>{
	const h=await harness(),call=(uid,action,targetId)=>h.social.changeContact({token:h.token[uid],action,targetId})
	assert.equal((await call(A,'request',B)).ok,true);assert.equal(await auth.areFriends(h.db,A,B),false)
	assert.equal((await call(A,'accept',B)).ok,false);assert.equal((await call(C,'accept',A)).ok,false)
	assert.equal((await call(B,'accept',A)).ok,true);assert.equal(await auth.areFriends(h.db,A,B),true)
	const selected={_id:'note_policy_01',owner_id:A,visibility:'selected',visibility_ids:[B],shared:false}
	assert.equal((await auth.noteAccess(h.db,selected,B)).canRead,true);assert.equal((await auth.noteAccess(h.db,selected,C)).canRead,false)
	assert.equal((await auth.noteAccess(h.db,selected,'')).canRead,false)
	assert.equal((await call(A,'block',B)).ok,true)
	for(const note of [selected,{...selected,visibility:'public',shared:true},{...selected,visibility:'excluded',visibility_ids:[]}]){assert.equal((await auth.noteAccess(h.db,note,B)).canRead,false);assert.equal((await auth.noteAccess(h.db,note,A)).isOwner,true)}
	assert.equal((await call(B,'request',A)).ok,false)
	assert.equal((await h.social.listContacts({token:h.token[A]})).blocked.length,1)
	assert.equal((await h.social.listContacts({token:h.token[B]})).friends.length,0)
	await call(A,'unblock',B);assert.equal((await auth.noteAccess(h.db,selected,B)).canRead,true)
	await call(A,'remove',B);assert.equal((await auth.noteAccess(h.db,selected,B)).canRead,false)
})
test('public/private/selected/excluded are enforced by the note API and audience lists remain author-only',async()=>{
	const h=await harness();await h.social.changeContact({token:h.token[A],action:'request',targetId:B});await h.social.changeContact({token:h.token[B],action:'accept',targetId:A})
	const document={_id:'note_policy_01',owner_id:A,title:'受限笔记',content:'不能泄露的正文',shared:false,visibility:'selected',visibility_ids:[B],version:1,updated_at:new Date()}
	await h.db.collection('notes').doc(document._id).set(document)
	assert.equal((await h.notes.get({id:document._id})).ok,false);assert.equal((await h.notes.get({id:document._id,token:h.token[C]})).ok,false)
	const allowed=await h.notes.get({id:document._id,token:h.token[B]});assert.equal(allowed.ok,true);assert.equal(allowed.note.readerId,B);assert.equal(allowed.note.visibilityIds,undefined)
	const own=await h.notes.get({id:document._id,token:h.token[A]});assert.deepEqual(Array.from(own.note.visibilityIds),[B])
	for(const [mode,ids,canRead]of [['excluded',[],true],['excluded',[B],false],['private',[],false],['public',[],true]]){await h.db.collection('notes').doc(document._id).set({...document,visibility:mode,visibility_ids:ids,shared:mode==='public'});assert.equal((await h.notes.get({id:document._id,token:h.token[B]})).ok,canRead)}
	assert.equal((await h.notes.get({id:document._id,token:'invalid'})).ok,false)
	await h.social.changeContact({token:h.token[A],action:'block',targetId:B})
	const hidden=await h.notes.listPublic({token:h.token[B],limit:1,skip:0});assert.equal(hidden.notes.length,0);assert.equal(hidden.nextSkip,1);assert.equal(hidden.hasMore,true)
	assert.equal((await h.notes.listPublic({limit:1,skip:0})).notes.length,1)
})
test('privacy payload survives a cloud round trip and private metadata never changes ownership',()=>{
	const note={id:'note_policy_01',ownerId:A,title:'笔记',content:'正文',published:false,visibility:'selected',visibilityIds:[B]}
	const payload=toCloudPayload(note);assert.equal(payload.visibility,'selected');assert.deepEqual(payload.visibilityIds,[B]);assert.equal(payload.shared,false);assert.equal(payload.ownerId,undefined)
	const restored=fromCloudNote({...note,sharedRead:true,readerId:B});assert.equal(restored.visibility,'selected');assert.equal(restored.readerId,B);assert.equal(restored.ownerId,A)
})
