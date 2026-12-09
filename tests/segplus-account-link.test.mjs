import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const segCore = require('../uniCloud-alipay/cloudfunctions/common/segplus-core/index.js')
const authCore = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')

const UID_A = 'u_aaaaaaaaaaaaaaaaaaaaaaaa'
const UID_B = 'u_bbbbbbbbbbbbbbbbbbbbbbbb'
const UID_MISSING = 'u_ffffffffffffffffffffffff'
const SHADOW_A = 'zx_' + UID_A

function mockDatabase(initial) {
	const tables = new Map(
		Object.entries(initial).map(([name, rows]) => [name, new Map(rows.map(row => [row._id, structuredClone(row)]))])
	)

	function collection(name) {
		if (!tables.has(name)) tables.set(name, new Map())
		const rows = tables.get(name)

		return {
			doc(id) {
				return {
					async get() {
						return { data: rows.has(id) ? [structuredClone(rows.get(id))] : [] }
					},
					async update(patch) {
						if (!rows.has(id)) return { updated: 0 }
						Object.assign(rows.get(id), structuredClone(patch))
						return { updated: 1 }
					}
				}
			},
			async add(doc) {
				if (!doc || !doc._id) throw new Error('add requires _id in this mock')
				if (rows.has(doc._id)) throw Object.assign(new Error('duplicate key E11000'), { code: 'DUPLICATE_KEY' })
				rows.set(doc._id, structuredClone(doc))
				return { id: doc._id, inserted: 1 }
			}
		}
	}

	return { collection, tables }
}

function serverHarness() {
	const db = mockDatabase({
		'zhixu-users': [
			{ _id: UID_A, username: 'alpha', nickname: '知序用户甲', bio: '知序简介' },
			{ _id: UID_B, username: 'winwinqi', nickname: 'Winwin琪', bio: '' }
		],
		'segplus-users': []
	})

	const context = {
		require: name =>
			name === 'segplus-core' ? segCore : name === 'zhixu-auth-core' ? authCore : require(name),
		uniCloud: { database: () => db },
		console,
		module: { exports: {} }
	}
	vm.createContext(context)
	vm.runInContext(
		fs.readFileSync(
			new URL('../uniCloud-alipay/cloudfunctions/segplus-auth/index.obj.js', import.meta.url),
			'utf8'
		),
		context
	)

	return {
		api: context.module.exports,
		db,
		tokenA: authCore.signToken({ uid: UID_A }),
		tokenB: authCore.signToken({ uid: UID_B })
	}
}

function forgeZhixuToken(payload) {
	const secret = (process.env && process.env.ZHIXU_TOKEN_SECRET) || 'zhixu-course-dev-secret-2026-change-me'
	const body = Buffer.from(JSON.stringify(payload))
		.toString('base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
	const signature = crypto
		.createHmac('sha256', secret)
		.update(body)
		.digest('base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
	return body + '.' + signature
}

test('loginWithZhixu rejects missing, malformed and expired 知序 tokens', async () => {
	const h = serverHarness()

	assert.equal((await h.api.loginWithZhixu({})).code, 'TOKEN_INVALID')
	assert.equal((await h.api.loginWithZhixu({ token: 'not-a-token' })).code, 'TOKEN_INVALID')
	assert.equal(
		(await h.api.loginWithZhixu({ token: forgeZhixuToken({ uid: UID_A, iat: 1, exp: 2 }) })).code,
		'TOKEN_EXPIRED'
	)
	assert.equal(h.db.tables.get('segplus-users').size, 0)
})

test('loginWithZhixu requires an existing 知序 account', async () => {
	const h = serverHarness()
	const result = await h.api.loginWithZhixu({ token: authCore.signToken({ uid: UID_MISSING }) })

	assert.equal(result.ok, false)
	assert.equal(result.code, 'ZHIXU_USER_NOT_FOUND')
	assert.equal(h.db.tables.get('segplus-users').size, 0)
})

test('loginWithZhixu creates a password-less shadow account and a valid Segplus token', async () => {
	const h = serverHarness()
	const result = await h.api.loginWithZhixu({ token: h.tokenA })

	assert.equal(result.ok, true)
	assert.equal(result.linked, 'zhixu')
	assert.equal(result.user.uid, SHADOW_A)
	assert.equal(result.user.nickname, '知序用户甲')

	const doc = h.db.tables.get('segplus-users').get(SHADOW_A)
	assert.equal(doc.source, 'zhixu')
	assert.equal(doc.zhixu_uid, UID_A)
	assert.equal(doc.password_hash, '')
	assert.equal(doc.password_salt, '')

	const checked = segCore.verifyToken(result.token)
	assert.equal(checked.ok, true)
	assert.equal(checked.payload.uid, SHADOW_A)

	const me = await h.api.me({ token: result.token })
	assert.equal(me.ok, true)
	assert.equal(me.user.nickname, '知序用户甲')
})

test('loginWithZhixu is idempotent and keeps 知序 nickname in sync', async () => {
	const h = serverHarness()

	await Promise.all(Array.from({ length: 5 }, () => h.api.loginWithZhixu({ token: h.tokenA })))
	assert.equal(h.db.tables.get('segplus-users').size, 1)

	h.db.tables.get('zhixu-users').get(UID_A).nickname = '改名后的甲'
	const again = await h.api.loginWithZhixu({ token: h.tokenA })
	assert.equal(again.ok, true)
	assert.equal(again.user.nickname, '改名后的甲')
	assert.equal(h.db.tables.get('segplus-users').get(SHADOW_A).nickname, '改名后的甲')
})

test('同名知序账号不会接管已有的手动 Segplus 账号', async () => {
	const h = serverHarness()

	const manual = await h.api.register({ username: 'winwinqi', password: 'secret123', nickname: '手动账号' })
	assert.equal(manual.ok, true)

	const linked = await h.api.loginWithZhixu({ token: h.tokenB })
	assert.equal(linked.ok, true)
	assert.notEqual(linked.user.uid, manual.user.uid)
	assert.equal(linked.user.uid, 'zx_' + UID_B)
	assert.equal(linked.user.nickname, 'Winwin琪')

	// 手动账号的密码登录不受影响
	const login = await h.api.login({ username: 'winwinqi', password: 'secret123' })
	assert.equal(login.ok, true)
	assert.equal(login.user.uid, manual.user.uid)
})
