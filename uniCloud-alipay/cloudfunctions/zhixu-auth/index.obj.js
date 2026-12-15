'use strict'

/**
 * 知序 · 云端账号云对象。
 *
 * 方法：register / login / me / updateProfile / logout
 * 数据库：zhixu-users（见 database/zhixu-users.schema.json）
 *
 * 约定：所有方法返回 { ok, ... }，不靠抛异常传递业务错误，
 * 客户端只判断 ok 与 code，避免 uniCloud 把错误包装成看不懂的 errMsg。
 */

const authCore = require('zhixu-auth-core')
const { createEmailRecovery, sendRecoveryMail } = require('./emailRecovery')

const db = uniCloud.database()
const users = db.collection('zhixu-users')

async function findUserById(uid) {
	if (!uid) return null

	const res = await users.doc(uid).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

function emailService() {
	// Recovery cannot rely on the repository's development token signing key.
	const secureTokens = typeof process.env.ZHIXU_TOKEN_SECRET === 'string' && process.env.ZHIXU_TOKEN_SECRET.length >= 32
	return createEmailRecovery({ db, core: authCore, secret: secureTokens ? process.env.ZHIXU_EMAIL_CODE_SECRET : '', sendMail: secureTokens && process.env.ZHIXU_RESEND_API_KEY && process.env.ZHIXU_MAIL_FROM ? sendRecoveryMail : null })
}

module.exports = {
	async requestEmailCode(payload = {}) {
		return emailService().requestCode({ ...payload, ip: this.getClientInfo?.()?.clientIP || 'unknown' })
	},
	async bindEmail(payload = {}) {
		return emailService().bindEmail(payload)
	},
	async resetPassword(payload = {}) {
		return emailService().resetPassword(payload)
	},
	_before() {
		// 预留：以后可在这里统一做频率限制 / 日志
	},

	/** 注册并直接返回 token，前端不用再登录一次 */
	async register({ username, password, nickname } = {}) {
		const account = authCore.normalizeUsername(username)
		const pass = String(password || '')
		const nick = String(nickname || '').trim() || account

		const invalid = authCore.validateRegister(account, pass, nick)
		if (invalid) return authCore.fail('INVALID_PARAM', invalid)

		const uid = authCore.userIdFromUsername(account)
		const existing = await findUserById(uid)
		if (existing) return authCore.fail('ACCOUNT_EXISTS', '账号已注册，请直接登录')

		const { salt, hash } = authCore.hashPassword(pass)
		const now = new Date()

		try {
			await users.add({
				_id: uid,
				username: account,
				nickname: nick,
				bio: '',
				password_hash: hash,
				password_salt: salt,
				created_at: now,
				updated_at: now
			})
		} catch (error) {
			// 并发注册时 add 可能撞 _id；再查一次区分「已存在」与真正的数据库错误
			const raced = await findUserById(uid).catch(() => null)
			if (raced) return authCore.fail('ACCOUNT_EXISTS', '账号已注册，请直接登录')
			console.error('[zhixu-auth] register failed', error)
			return authCore.fail('DB_ERROR', '注册失败，请稍后再试')
		}

		return authCore.ok({
			token: authCore.signToken({ uid }),
			user: {
				uid,
				username: account,
				nickname: nick,
				bio: '',
				createdAt: now.getTime()
			}
		})
	},

	async login({ username, password } = {}) {
		const account = authCore.normalizeUsername(username)
		const pass = String(password || '')

		if (!account || !pass) return authCore.fail('INVALID_PARAM', '请输入账号和密码')

		const user = await findUserById(authCore.userIdFromUsername(account))
		if (!user) return authCore.fail('ACCOUNT_NOT_FOUND', '账号未注册')

		if (!authCore.verifyPassword(pass, user.password_salt, user.password_hash)) {
			return authCore.fail('PASSWORD_WRONG', '密码不正确')
		}

		return authCore.ok({
			token: authCore.signToken({ uid: user._id, sessionVersion: user.session_version }),
			user: authCore.publicUser(user)
		})
	},

	/** 用本地保存的 token 换取最新资料；顺便验证 token 是否仍有效 */
	async me({ token } = {}) {
		const checked = authCore.verifyToken(token)
		if (!checked.ok) return authCore.fail(checked.code, checked.message)

		const user = await findUserById(checked.payload.uid)
		if (!user) return authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录')
		if (!authCore.sessionMatches(checked.payload, user)) return authCore.fail('TOKEN_EXPIRED', '密码已重置，请重新登录')

		return authCore.ok({ user: authCore.publicUser(user) })
	},

	async updateProfile({ token, nickname, bio, avatar } = {}) {
		const checked = authCore.verifyToken(token)
		if (!checked.ok) return authCore.fail(checked.code, checked.message)

		const user = await findUserById(checked.payload.uid)
		if (!user) return authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录')
		if (!authCore.sessionMatches(checked.payload, user)) return authCore.fail('TOKEN_EXPIRED', '密码已重置，请重新登录')

		const nick = String(nickname || '').trim()
		const intro = String(bio || '').trim()
		const invalid = authCore.validateProfile(nick, intro)
		if (invalid) return authCore.fail('INVALID_PARAM', invalid)

		if (avatar !== undefined) {
			const avatarError = authCore.validateAvatar(avatar)
			if (avatarError) return authCore.fail('INVALID_AVATAR', avatarError)
		}
		await users.doc(user._id).update({
			nickname: nick,
			bio: intro,
			...(avatar === undefined ? {} : { avatar }),
			updated_at: new Date()
		})

		// 作者昵称冗余在笔记里，改名后同步；失败不影响资料保存
		try {
			await db.collection('notes').where({ owner_id: user._id }).update({
				author_name: nick
			})
		} catch (error) {
			console.warn('[zhixu-auth] sync author_name failed', error)
		}

		return authCore.ok({
			user: {
				...authCore.publicUser(user),
				nickname: nick,
				bio: intro,
				...(avatar === undefined ? {} : { avatar })
			}
		})
	},

	/**
	 * token 是无状态签名，退出只需要客户端清掉 token。
	 * 保留这个方法，方便以后加 token 黑名单 / 登录设备管理。
	 */
	async logout() {
		return authCore.ok({})
	}
}
