import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const core = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')
const { createEmailRecovery, sendRecoveryMail } = require('../uniCloud-alipay/cloudfunctions/zhixu-auth/emailRecovery.js')

function harness(options = {}) {
	let time = Date.UTC(2026, 11, 16, 0, 0)
	const tables = new Map(), messages = []
	const db = { collection(name) {
		if (!tables.has(name)) tables.set(name, new Map())
		const rows = tables.get(name)
		const update = (filter, patch) => {
			let updated = 0
			for (const row of rows.values()) if (Object.entries(filter).every(([key, value]) => row[key] === value)) { Object.assign(row, structuredClone(patch)); updated++ }
			return { updated }
		}
		return {
			async add(row) { if (rows.has(row._id)) throw Error('Duplicate'); rows.set(row._id, structuredClone(row)); return { id: row._id } },
			doc(id) { return { async get() { return { data: rows.has(id) ? [structuredClone(rows.get(id))] : [] } }, async update(patch) { return update({ _id: id }, patch) } } },
			where(filter) { return { async update(patch) { return update(filter, patch) } } }
		}
	} }
	const uid = core.userIdFromUsername('test-account'), password = core.hashPassword('old-password')
	db.collection('zhixu-users')
	tables.get('zhixu-users').set(uid, { _id: uid, username: 'test-account', nickname: '测试', password_salt: password.salt, password_hash: password.hash, ...(options.bound ? { recovery_email: 'owner@example.com' } : {}) })
	const api = createEmailRecovery({ db, core, secret: 'test-code-secret-with-more-than-32-characters', now: () => time, sendMail: async message => { if (options.mailFails) throw Error('provider'); messages.push(message) } })
	const token = core.signToken({ uid })
	return { api, tables, db, messages, uid, token, advance(ms) { time += ms }, get user() { return tables.get('zhixu-users').get(uid) }, async request(purpose = 'bind', extra = {}) { return api.requestCode({ token, username: 'test-account', email: 'owner@example.com', purpose, ip: '127.0.0.1', ...extra }) } }
}

test('binding verifies the mailbox and never exposes its code, hash or full address in a session', async () => {
	const h = harness(), sent = await h.request()
	assert.equal(sent.ok, true); assert.equal(h.messages.length, 1)
	assert.equal((await h.api.bindEmail({ token: h.token, email: 'other@example.com', code: h.messages[0].code, challengeId: sent.challengeId })).ok, false)
	const result = await h.api.bindEmail({ token: h.token, email: 'OWNER@example.com', code: h.messages[0].code, challengeId: sent.challengeId })
	assert.equal(result.ok, true); assert.equal(h.user.recovery_email, 'owner@example.com'); assert.equal(result.user.recoveryEmailHint, 'o***@example.com')
	assert.doesNotMatch(JSON.stringify(result), /owner@example|code_hash|password_hash/)
	assert.equal((await h.api.bindEmail({ token: h.token, email: 'owner@example.com', code: h.messages[0].code, challengeId: sent.challengeId })).ok, false)
	const stored = h.tables.get('zhixu-auth-codes').get(sent.challengeId)
	assert.equal(stored.used, true); assert.notEqual(stored.code_hash, h.messages[0].code)
	assert.equal(core.publicUser({ _id: 'test', recovery_email: 'a@example.com' }).recoveryEmailHint, 'a***@example.com')
})

test('reset requires the verified account/email/code, rotates sessions and consumes the code only once under concurrency', async () => {
	const h = harness({ bound: true }), sent = await h.request('reset')
	const input = { username: 'test-account', email: 'owner@example.com', challengeId: sent.challengeId, code: h.messages[0].code, password: 'new-password' }
	const results = await Promise.all([h.api.resetPassword(input), h.api.resetPassword(input)])
	assert.equal(results.filter(result => result.ok).length, 1)
	assert.ok(core.verifyPassword('new-password', h.user.password_salt, h.user.password_hash))
	assert.equal(core.verifyPassword('old-password', h.user.password_salt, h.user.password_hash), false)
	assert.equal(core.sessionMatches(core.verifyToken(h.token).payload, h.user), false)
	const fresh = core.signToken({ uid: h.uid, sessionVersion: h.user.session_version })
	assert.equal(core.sessionMatches(core.verifyToken(fresh).payload, h.user), true)
	assert.equal((await h.api.resetPassword(input)).code, 'CODE_INVALID')
})

test('unknown accounts and unbound emails share the same public response and never send a reset message', async () => {
	for (const extra of [{ username: 'unknown-account' }, { email: 'someone@example.com' }]) {
		const h = harness({ bound: true }), result = await h.request('reset', extra)
		assert.equal(result.ok, true); assert.match(result.challengeId, /^ec_[a-f0-9]{48}$/); assert.equal(result.expiresIn, 600)
		assert.equal(h.messages.length, 0)
	}
})

test('reset invalidates every outstanding code issued before the password change', async () => {
	const h = harness({ bound: true }), first = await h.request('reset'), firstCode = h.messages[0].code
	h.advance(60000); const second = await h.request('reset'), secondCode = h.messages[1].code
	assert.equal((await h.api.resetPassword({ username: 'test-account', email: 'owner@example.com', challengeId: first.challengeId, code: firstCode, password: 'new-password' })).ok, true)
	assert.equal((await h.api.resetPassword({ username: 'test-account', email: 'owner@example.com', challengeId: second.challengeId, code: secondCode, password: 'other-password' })).code, 'CODE_INVALID')
})

test('codes expire, stop after five wrong attempts and cannot cross binding/reset purposes', async () => {
	const h = harness({ bound: true }), sent = await h.request('reset')
	const input = { username: 'test-account', email: 'owner@example.com', challengeId: sent.challengeId, code: h.messages[0].code, password: 'new-password' }
	assert.equal((await h.api.bindEmail({ ...input, token: h.token })).code, 'CODE_INVALID')
	const wrong = input.code === '000000' ? '111111' : '000000'
	for (let i = 0; i < 5; i++) assert.equal((await h.api.resetPassword({ ...input, code: wrong })).code, 'CODE_INVALID')
	assert.equal((await h.api.resetPassword(input)).code, 'CODE_INVALID')
	const expired = harness({ bound: true }), second = await expired.request('reset'); expired.advance(600001)
	assert.equal((await expired.api.resetPassword({ ...input, challengeId: second.challengeId, code: expired.messages[0].code })).code, 'CODE_INVALID')
})

test('server throttles resends and fails honestly when mail delivery/configuration is unavailable', async () => {
	const h = harness(); assert.equal((await h.request()).ok, true); assert.equal((await h.request()).code, 'RATE_LIMIT'); assert.equal(h.messages.length, 1)
	const failed = harness({ mailFails: true }); assert.equal((await failed.request()).code, 'MAIL_SEND_FAILED')
	assert.ok([...failed.tables.get('zhixu-auth-codes').values()].find(row => row.kind === 'code').used)
	const absent = createEmailRecovery({ db: h.db, core, secret: '' })
	assert.equal((await absent.requestCode({})).code, 'MAIL_NOT_CONFIGURED')
})

test('mail adapter uses server-only credentials and rejects provider failures', async () => {
	const oldCloud = globalThis.uniCloud, key = process.env.ZHIXU_RESEND_API_KEY, from = process.env.ZHIXU_MAIL_FROM
	process.env.ZHIXU_RESEND_API_KEY = 'unit-test-key'; process.env.ZHIXU_MAIL_FROM = 'test@example.com'
	try {
		let request
		globalThis.uniCloud = { httpclient: { async request(url, data) { request = { url, ...data }; return { status: 200, data: { id: 'mail-1' } } } } }
		await sendRecoveryMail({ email: 'owner@example.com', code: '123456', purpose: 'reset' })
		assert.equal(request.url, 'https://api.resend.com/emails'); assert.equal(request.headers.Authorization, 'Bearer unit-test-key'); assert.deepEqual(request.data.to, ['owner@example.com']); assert.match(request.data.text, /123456/)
		globalThis.uniCloud.httpclient.request = async () => ({ status: 403, data: {} })
		await assert.rejects(sendRecoveryMail({ email: 'owner@example.com', code: '123456', purpose: 'reset' }))
	} finally {
		globalThis.uniCloud = oldCloud
		if (key === undefined) delete process.env.ZHIXU_RESEND_API_KEY; else process.env.ZHIXU_RESEND_API_KEY = key
		if (from === undefined) delete process.env.ZHIXU_MAIL_FROM; else process.env.ZHIXU_MAIL_FROM = from
	}
})
