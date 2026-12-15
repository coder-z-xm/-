'use strict'
const crypto = require('crypto')
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

function createEmailRecovery({ db, core, sendMail, secret, now = Date.now }) {
	const users = db.collection('zhixu-users'), codes = db.collection('zhixu-auth-codes')
	const digest = value => crypto.createHmac('sha256', secret).update(value).digest('hex')
	const record = async (collection, id) => (await collection.doc(id).get()).data?.[0] || null
	const invalidCode = () => core.fail('CODE_INVALID', '验证码无效、已过期或已使用，请重新获取')
	async function accountFor(token) {
		const checked = core.verifyToken(token)
		if (!checked.ok) return { error: core.fail(checked.code, checked.message) }
		const user = await record(users, checked.payload.uid)
		if (!user || !core.sessionMatches(checked.payload, user)) return { error: core.fail('TOKEN_EXPIRED', '登录状态已失效，请重新登录') }
		return { user }
	}
	async function claimLimit(key, bucketMs, time) {
		const id = 'rate_' + digest(key + ':' + Math.floor(time / bucketMs))
		try { await codes.add({ _id: id, kind: 'rate', created_at: time, expires_at: time + bucketMs * 2 }); return true }
		catch (error) { if (await record(codes, id)) return false; throw error }
	}
	async function requestCode({ token, username, email, purpose, ip = 'unknown' } = {}) {
		if (!secret || secret.length < 32 || typeof sendMail !== 'function') return core.fail('MAIL_NOT_CONFIGURED', '邮箱找回服务尚未配置，请稍后再试')
		email = normalizeEmail(email)
		if (!validEmail(email) || !['bind', 'reset'].includes(purpose)) return core.fail('INVALID_PARAM', '请输入有效的邮箱地址')
		let user
		if (purpose === 'bind') { const auth = await accountFor(token); if (auth.error) return auth.error; user = auth.user }
		else {
			const account = core.normalizeUsername(username)
			if (!/^[a-z0-9_@.+-]{3,32}$/.test(account)) return core.fail('INVALID_PARAM', '请输入有效的登录账号')
			user = await record(users, core.userIdFromUsername(account))
		}
		const time = now(), identity = user?._id || core.userIdFromUsername(username)
		// At most one send per minute and twelve sends per mailbox per hour.
		for (const [key, duration] of [['account:' + identity, 60000], ['mail:' + email, 60000], ['ip:' + String(ip).slice(0, 128), 60000], ['mail-hour:' + email + ':' + Math.floor(time / 60000) % 12, 3600000]]) {
			if (!await claimLimit(key, duration, time)) return core.fail('RATE_LIMIT', '验证码发送较频繁，请稍后再试')
		}
		const challengeId = 'ec_' + crypto.randomBytes(24).toString('hex')
		// Same public response for unknown accounts and a non-matching bound email.
		if (purpose === 'reset' && (!user || user.recovery_email !== email)) return core.ok({ challengeId, expiresIn: 600 })
		const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
		await codes.add({ _id: challengeId, kind: 'code', uid: user._id, purpose, email, session_version: user.session_version || '', code_hash: digest(challengeId + ':' + code), attempts: 0, used: false, created_at: time, expires_at: time + 600000 })
		try { await sendMail({ email, code, purpose }) }
		catch (error) { await codes.doc(challengeId).update({ used: true }); return core.fail('MAIL_SEND_FAILED', '验证码邮件暂时发送失败，请稍后重试') }
		return core.ok({ challengeId, expiresIn: 600 })
	}
	async function consume({ challengeId, email, code, purpose, user }) {
		if (typeof challengeId !== 'string' || !/^ec_[a-f0-9]{48}$/.test(challengeId) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false
		const row = await record(codes, challengeId)
		if (!row || row.uid !== user._id || row.session_version !== (user.session_version || '') || row.purpose !== purpose || row.email !== email || row.used || row.attempts >= 5 || row.expires_at <= now()) return false
		const actual = Buffer.from(digest(challengeId + ':' + code), 'hex'), expected = Buffer.from(row.code_hash, 'hex')
		const valid = actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
		// CAS claims the attempt and consumes valid codes before any account write.
		const result = await codes.where({ _id: challengeId, used: false, attempts: row.attempts }).update({ attempts: row.attempts + 1, used: valid })
		return valid && result.updated === 1
	}
	async function bindEmail({ token, email, code, challengeId } = {}) {
		if (!secret || secret.length < 32) return core.fail('MAIL_NOT_CONFIGURED', '邮箱找回服务尚未配置')
		const auth = await accountFor(token); if (auth.error) return auth.error
		email = normalizeEmail(email)
		if (!validEmail(email) || !await consume({ challengeId, email, code, purpose: 'bind', user: auth.user })) return invalidCode()
		const result = await users.where({ _id: auth.user._id, password_hash: auth.user.password_hash }).update({ recovery_email: email, updated_at: new Date(now()) })
		if (result.updated !== 1) return core.fail('SESSION_CHANGED', '账号状态已改变，请重新登录后绑定')
		return core.ok({ user: core.publicUser({ ...auth.user, recovery_email: email }) })
	}
	async function resetPassword({ username, email, code, challengeId, password } = {}) {
		if (!secret || secret.length < 32) return core.fail('MAIL_NOT_CONFIGURED', '邮箱找回服务尚未配置')
		if (typeof password !== 'string' || password.length < 6 || password.length > 64) return core.fail('INVALID_PARAM', '密码需为 6–64 位')
		email = normalizeEmail(email)
		const account = core.normalizeUsername(username)
		if (!/^[a-z0-9_@.+-]{3,32}$/.test(account)) return core.fail('INVALID_PARAM', '请输入有效的登录账号')
		const user = await record(users, core.userIdFromUsername(account))
		if (!user || !validEmail(email) || user.recovery_email !== email || !await consume({ challengeId, email, code, purpose: 'reset', user })) return invalidCode()
		const { salt, hash } = core.hashPassword(password)
		const result = await users.where({ _id: user._id, password_hash: user.password_hash, recovery_email: email }).update({ password_hash: hash, password_salt: salt, session_version: crypto.randomBytes(24).toString('hex'), updated_at: new Date(now()) })
		return result.updated === 1 ? core.ok({}) : core.fail('SESSION_CHANGED', '账号状态已改变，请重新获取验证码')
	}
	return { requestCode, bindEmail, resetPassword }
}

async function sendRecoveryMail({ email, code, purpose }) {
	const apiKey = process.env.ZHIXU_RESEND_API_KEY, from = process.env.ZHIXU_MAIL_FROM
	if (!apiKey || !from) throw Error('Mail configuration missing')
	const result = await uniCloud.httpclient.request('https://api.resend.com/emails', { method: 'POST', contentType: 'json', dataType: 'json', timeout: 12000, headers: { Authorization: 'Bearer ' + apiKey }, data: { from, to: [email], subject: '知序 · ' + (purpose === 'bind' ? '绑定邮箱' : '重置密码') + '验证码', text: `你的验证码是 ${code}，10 分钟内有效，仅可使用一次。请勿向他人透露。如非本人操作，请忽略此邮件。` } })
	if (result.status < 200 || result.status >= 300 || !result.data?.id) throw Error('Mail delivery rejected')
}

module.exports = { createEmailRecovery, sendRecoveryMail }
