'use strict'

/** 每人每个目标只有一条状态记录；计数来自 active 记录，重复 set 不会重复计数。 */
const crypto = require('crypto')
const authCore = require('zhixu-auth-core')
const db = uniCloud.database()
const social = db.collection('zhixu-social')
const users = db.collection('zhixu-users')
const notes = db.collection('notes')
const metrics = db.collection('zhixu-note-metrics')
const ID = /^[A-Za-z0-9_-]{6,64}$/
const KINDS = ['like', 'favorite', 'follow']

async function getDocument(collection, id) {
	const result = await collection.doc(id).get()
	return result?.data?.[0] || null
}

async function requireUser(token) {
	if (typeof token !== 'string' || token.length > 4096) return { error: authCore.fail('TOKEN_INVALID', '请先登录云端账号') }
	const checked = authCore.verifyToken(token)
	if (!checked.ok) return { error: authCore.fail(checked.code, checked.message) }
	const user = await getDocument(users, checked.payload.uid)
	if (user && !authCore.sessionMatches(checked.payload, user)) return { error: authCore.fail('TOKEN_EXPIRED', '密码已重置，请重新登录') }
	return user ? { uid: user._id } : { error: authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录') }
}

const readable = async (note, uid) => (await authCore.noteAccess(db,note,uid)).canRead
const unavailable = () => authCore.fail('NOT_AVAILABLE', '目标不存在或当前不可访问')
const recordId = (uid, kind, targetId) => 's_' + crypto.createHash('sha256').update(`${uid}\0${kind}\0${targetId}`).digest('hex').slice(0, 40)
async function likeCount(targetId) {
	const result = await social.where({ kind: 'like', target_id: targetId, active: true }).count()
	return Number(result.total) || 0
}
async function metricCounts(targetId) {
	const [views, downloads] = await Promise.all(['view', 'download'].map(kind => metrics.where({ target_id: targetId, kind }).count()))
	return { views: Number(views.total) || 0, downloads: Number(downloads.total) || 0 }
}
async function metricAccess(token, targetId) {
	if (typeof targetId !== 'string' || !ID.test(targetId)) return { error: authCore.fail('INVALID_PARAM', '笔记ID不合法') }
	let uid = ''
	if (token !== undefined && token !== '') {
		const auth = await requireUser(token)
		if (auth.error) return auth
		uid = auth.uid
	}
	return await readable(await getDocument(notes, targetId), uid) ? { uid } : { error: unavailable() }
}

module.exports = {
	async listContacts({token}={}) {
		const auth=await requireUser(token);if(auth.error)return auth.error
		const relations=db.collection('zhixu-relationships'),uid=auth.uid
		const read=async filter=>{const rows=[];for(let page=0;page<20;page++){const result=await relations.where(filter).orderBy('_id','asc').skip(page*100).limit(100).get();rows.push(...(result.data||[]));if((result.data||[]).length<100)return rows}throw Error('联系人数量过多，请联系管理员')}
		const [left,right,blocks]=await Promise.all([read({a_id:uid}),read({b_id:uid}),read({owner_id:uid,kind:'block',active:true})])
		const blockedIds=new Set(blocks.map(row=>row.target_id)),friends=[],incoming=[],outgoing=[],blocked=[]
		const person=async id=>{const doc=await getDocument(users,id);return doc?{id:doc._id,username:String(doc.username||''),name:String(doc.nickname||doc.username||'知序用户').slice(0,20),avatar:String(doc.avatar||'')}:null}
		for(const row of [...left,...right]){
			const other=row.a_id===uid?row.b_id:row.a_id
			if(blockedIds.has(other)||await authCore.blockedBetween(db,uid,other))continue
			const target=await person(other);if(!target)continue
			if(row.status==='accepted')friends.push(target)
			else if(row.status==='pending')(row.requested_by===uid?outgoing:incoming).push(target)
		}
		for(const id of blockedIds){const target=await person(id);if(target)blocked.push(target)}
		return authCore.ok({friends,incoming,outgoing,blocked})
	},
	async changeContact({token,action,username,targetId}={}){
		const auth=await requireUser(token);if(auth.error)return auth.error
		if(!['request','accept','reject','remove','block','unblock'].includes(action))return authCore.fail('INVALID_PARAM','联系人操作无效')
		let target
		if(typeof targetId==='string'&&ID.test(targetId))target=await getDocument(users,targetId)
		else if(typeof username==='string'&&username.trim().length<=32){const result=await users.where({username:authCore.normalizeUsername(username)}).limit(1).get();target=result.data?.[0]}
		if(!target||target._id===auth.uid)return authCore.fail('NOT_AVAILABLE','账号不存在或无法添加')
		const uid=auth.uid,other=target._id,relations=db.collection('zhixu-relationships')
		if(action==='block'||action==='unblock'){
			await relations.doc(authCore.relationshipId('block',uid,other)).set({kind:'block',owner_id:uid,target_id:other,active:action==='block',updated_at:new Date()})
			return authCore.ok({action,targetId:other})
		}
		if(await authCore.blockedBetween(db,uid,other))return authCore.fail('NOT_AVAILABLE','当前无法进行好友操作')
		const id=authCore.relationshipId('friend',uid,other),row=await getDocument(relations,id)
		if(action==='request'){
			if(row?.status==='accepted'||row?.status==='pending')return authCore.ok({action,status:row.status})
			const [a_id,b_id]=[uid,other].sort()
			await relations.doc(id).set({kind:'friend',a_id,b_id,requested_by:uid,status:'pending',updated_at:new Date()})
		}else{
			if(!row||![row.a_id,row.b_id].includes(uid)||![row.a_id,row.b_id].includes(other))return unavailable()
			if(action==='accept'&&(row.status!=='pending'||row.requested_by===uid))return authCore.fail('FORBIDDEN','只能接受对方发来的好友申请')
			if(action==='reject'&&(row.status!=='pending'||row.requested_by===uid))return authCore.fail('FORBIDDEN','只能拒绝对方发来的好友申请')
			await relations.doc(id).set({...row,status:action==='accept'?'accepted':'removed',updated_at:new Date()})
		}
		return authCore.ok({action,targetId:other})
	},
	async recordMetric({ token, targetId, kind, eventId } = {}) {
		if (!['view', 'download'].includes(kind) || typeof eventId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(eventId)) return authCore.fail('INVALID_PARAM', '统计事件不合法')
		const access = await metricAccess(token, targetId)
		if (access.error) return access.error
		const id = 'm_' + crypto.createHash('sha256').update(`${targetId}\0${kind}\0${eventId}`).digest('hex').slice(0, 48)
		// One deterministic document per event: repeated requests never increment twice.
		await metrics.doc(id).set({ target_id: targetId, kind, created_at: new Date() })
		// Public status may have changed during the write; do not expose private totals.
		const result = await metricCounts(targetId)
		const recheck = await metricAccess(token, targetId)
		return recheck.error || authCore.ok({ targetId, metrics: result })
	},
	async metricCounts({ token, targetId } = {}) {
		const access = await metricAccess(token, targetId)
		if (access.error) return access.error
		const result = await metricCounts(targetId)
		const recheck = await metricAccess(token, targetId)
		return recheck.error || authCore.ok({ targetId, metrics: result })
	},
	async set({ token, kind, targetId, active } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!KINDS.includes(kind) || typeof targetId !== 'string' || !ID.test(targetId) || typeof active !== 'boolean') {
			return authCore.fail('INVALID_PARAM', '社交操作参数不合法')
		}
		let note = null
		if (kind === 'follow') {
			if (active && (targetId === auth.uid || !await getDocument(users, targetId))) return unavailable()
			if(active&&await authCore.blockedBetween(db,auth.uid,targetId))return unavailable()
		} else {
			note = await getDocument(notes, targetId)
			if (active && !await readable(note, auth.uid)) return unavailable()
		}
		const id = recordId(auth.uid, kind, targetId)
		// 不为从未操作的目标新建 false 记录，避免无意义的墓碑堆积。
		const existed = active || await getDocument(social, id)
		// false 同样保留为状态，重试仍是幂等的；token uid 是唯一可信归属。
		if (existed) await social.doc(id).set({
			owner_id: auth.uid, kind, target_id: targetId, active, updated_at: new Date()
		})
		const result = { kind, targetId, active }
		if (kind === 'like' && await readable(note, auth.uid)) result.count = await likeCount(targetId)
		return authCore.ok(result)
	},

	async listMine({ token, skip = 0, limit = 100 } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!Number.isInteger(skip) || skip < 0 || skip > 100000 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
			return authCore.fail('INVALID_PARAM', '分页参数不合法')
		}
		// 按不变的 _id 分页，更新状态不会移动记录而导致翻页漏项。
		const result = await social.where({ owner_id: auth.uid }).orderBy('_id', 'asc').skip(skip).limit(limit).get()
		const rows = result.data || []
		const entries = (await Promise.all(rows.map(async row => {
			if (!KINDS.includes(row.kind) || !ID.test(String(row.target_id || ''))) return null
			if (row.kind === 'follow') {
				const author = await getDocument(users, row.target_id)
				if (!author || row.target_id === auth.uid) return null
				return { kind: row.kind, targetId: row.target_id, active: row.active === true, name: String(author.nickname || '知序用户').slice(0, 20) }
			}
			if (!await readable(await getDocument(notes, row.target_id), auth.uid)) return null
			return { kind: row.kind, targetId: row.target_id, active: row.active === true }
		}))).filter(Boolean)
		return authCore.ok({ entries, nextSkip: skip + rows.length, hasMore: rows.length === limit })
	},

	async counts({ token, noteIds } = {}) {
		if (!Array.isArray(noteIds) || noteIds.length > 50 || noteIds.some(id => typeof id !== 'string' || !ID.test(id))) {
			return authCore.fail('INVALID_PARAM', '每次最多查询 50 个合法笔记 ID')
		}
		let uid = ''
		if (token !== undefined && token !== '') {
			const auth = await requireUser(token)
			if (auth.error) return auth.error
			uid = auth.uid
		}
		const counts = Object.create(null)
		await Promise.all([...new Set(noteIds)].map(async id => {
			if (await readable(await getDocument(notes, id), uid)) counts[id] = await likeCount(id)
		}))
		return authCore.ok({ counts })
	}
}
