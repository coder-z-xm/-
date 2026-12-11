import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
	clearCloudSession,
	ensureCloudSession,
	hasZhixuSession,
	readCloudSession,
	saveCloudSession
} from '../segplus-app/common/cloud.js'
import {
	clearCloudSession as clearZhixuSession,
	saveCloudSession as saveZhixuSession
} from '../src/core/cloud.js'

const UID_A = 'u_aaaaaaaaaaaaaaaaaaaaaaaa'
const UID_B = 'u_bbbbbbbbbbbbbbbbbbbbbbbb'
const SHADOW_A = 'zx_' + UID_A
const SHADOW_B = 'zx_' + UID_B

let storage
const calls = []
let authBehavior = null

const authInstance = {
	async loginWithZhixu(payload) {
		calls.push(payload)
		return authBehavior(payload)
	}
}

globalThis.localStorage = {
	getItem(key) {
		return storage.has(key) ? storage.get(key) : null
	},
	setItem(key, value) {
		storage.set(key, String(value))
	},
	removeItem(key) {
		storage.delete(key)
	},
	clear() {
		storage.clear()
	}
}

globalThis.uniCloud = {
	importObject(name) {
		return name === 'segplus-auth' ? authInstance : {}
	}
}

function loginZhixu(uid, token, nickname = '知序用户甲') {
	saveZhixuSession({ token, user: { uid, username: 'alpha', nickname } })
}

function linkResult(payload, uid, nickname = '知序用户甲') {
	return {
		ok: true,
		token: 'sp:' + payload.token,
		user: { uid: 'zx_' + uid, username: 'alpha', nickname }
	}
}

beforeEach(() => {
	storage = storage || new Map()
	storage.clear()
	clearZhixuSession()
	clearCloudSession()
	calls.length = 0
	authBehavior = async payload => linkResult(payload, String(payload.token).replace(/^zt:/, ''))
})

test('知序已登录时自动换出 Segplus 会话并记住关联账号', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)

	const session = await ensureCloudSession()

	assert.equal(calls.length, 1)
	assert.equal(calls[0].token, 'zt:' + UID_A)
	assert.equal(session.token, 'sp:zt:' + UID_A)
	assert.equal(session.zhixuUid, UID_A)
	assert.equal(session.user.uid, SHADOW_A)

	// 持久化后重启页面（清内存）仍能读回关联信息
	const raw = JSON.parse(storage.get('segplus:cloud-session:v1'))
	assert.equal(raw.zhixuUid, UID_A)
	assert.equal(hasZhixuSession(), true)
})

test('旧的独立 Segplus 会话不能覆盖知序身份', async () => {
	saveCloudSession({
		token: 'manual-token',
		user: { uid: 'u_manual', username: 'm', nickname: '手动账号' }
	})
	loginZhixu(UID_A, 'zt:' + UID_A)

	const session = await ensureCloudSession()

	assert.equal(session.token, 'sp:zt:' + UID_A)
	assert.equal(session.zhixuUid, UID_A)
	assert.equal(calls.length, 1)
})

test('知序换成另一个账号时作废旧会话并重新关联', async () => {
	saveCloudSession({
		token: 'old-token',
		user: { uid: SHADOW_A, username: 'alpha', nickname: '知序用户甲' },
		zhixuUid: UID_A
	})
	loginZhixu(UID_B, 'zt:' + UID_B)

	const session = await ensureCloudSession()

	assert.equal(calls.length, 1)
	assert.equal(calls[0].token, 'zt:' + UID_B)
	assert.equal(session.zhixuUid, UID_B)
	assert.equal(session.user.uid, SHADOW_B)
})

test('知序退出后，由知序关联出的 Segplus 会话一并失效', async () => {
	saveCloudSession({
		token: 'old-token',
		user: { uid: SHADOW_A, username: 'alpha', nickname: '知序用户甲' },
		zhixuUid: UID_A
	})
	assert.equal(hasZhixuSession(), false)

	const session = await ensureCloudSession()

	assert.equal(session, null)
	assert.equal(readCloudSession(), null)
	assert.equal(storage.has('segplus:cloud-session:v1'), false)
	assert.equal(calls.length, 0)
})

test('换会话失败时返回 null，绝不回退到其他独立账号', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)
	authBehavior = async () => ({ ok: false, code: 'TOKEN_EXPIRED', message: '知序登录已过期' })

	const session = await ensureCloudSession()

	assert.equal(session, null)
	assert.equal(readCloudSession(), null)
})

test('账号切换时旧的异步关联结果不能覆盖新账号', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)
	let finishA
	authBehavior = payload => payload.token.endsWith(UID_A) ? new Promise(resolve => { finishA = resolve }) : linkResult(payload, UID_B)
	const pending = ensureCloudSession()
	loginZhixu(UID_B, 'zt:' + UID_B)
	const current = await ensureCloudSession()
	finishA(linkResult({ token: 'zt:' + UID_A }, UID_A))
	assert.equal(await pending, null)
	assert.equal(current.zhixuUid, UID_B)
	assert.equal(readCloudSession().zhixuUid, UID_B)
})

test('退出后未完成的关联结果不能恢复登录', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)
	let finish
	authBehavior = () => new Promise(resolve => { finish = resolve })
	const pending = ensureCloudSession()
	clearZhixuSession()
	finish(linkResult({ token: 'zt:' + UID_A }, UID_A))
	assert.equal(await pending, null)
	assert.equal(readCloudSession(), null)
})

test('知序昵称变化后重新同步资料，仍保留关联 UID', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)
	await ensureCloudSession()
	loginZhixu(UID_A, 'zt:' + UID_A, '新昵称')
	assert.equal(readCloudSession(), null)
	authBehavior = payload => linkResult(payload, UID_A, '新昵称')
	const session = await ensureCloudSession()
	assert.equal(session.user.nickname, '新昵称')
	assert.equal(session.zhixuUid, UID_A)
	assert.equal(calls.length, 2)
})

test('并发调用只发起一次关联请求', async () => {
	loginZhixu(UID_A, 'zt:' + UID_A)
	authBehavior = async payload => {
		await new Promise(resolve => setTimeout(resolve, 10))
		return linkResult(payload, UID_A)
	}

	const sessions = await Promise.all([
		ensureCloudSession(),
		ensureCloudSession(),
		ensureCloudSession()
	])

	assert.equal(calls.length, 1)
	assert.ok(sessions.every(session => session && session.zhixuUid === UID_A))
})
