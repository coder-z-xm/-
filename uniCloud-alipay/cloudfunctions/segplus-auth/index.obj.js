'use strict'

/**
 * Segplus · 云端账号云对象。
 *
 * 方法：register / login / me / updateProfile / logout
 * 数据库：segplus-users（见 database/segplus-users.schema.json）
 *
 * 所有方法返回 { ok, ... }；客户端只判断 ok 与 code。
 */

const core = require('segplus-core')

const db = uniCloud.database()
const users = db.collection('segplus-users')

async function findUserById(uid) {
	if (!uid) return null

	const res = await users.doc(uid).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

module.exports = {
	_before() {
		// 预留：以后可在这里统一做频率限制 / 审计日志
	},

	/** 注册并直接返回 token，前端不用再登录一次 */
	async register({ username, password, nickname } = {}) {
		const account = core.normalizeUsername(username)
		const pass = String(password || '')
		const nick = String(nickname || '').trim() || account

		const invalid = core.validateRegister(account, pass, nick)
		if (invalid) return core.fail('INVALID_PARAM', invalid)

		const uid = core.userIdFromUsername(account)
		const existing = await findUserById(uid)
		if (existing) return core.fail('ACCOUNT_EXISTS', '账号已注册，请直接登录')

		const { salt, hash } = core.hashPassword(pass)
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
			// 并发注册可能撞 _id；再查一次区分「已存在」与真正的数据库错误
			const raced = await findUserById(uid).catch(() => null)
			if (raced) return core.fail('ACCOUNT_EXISTS', '账号已注册，请直接登录')
			console.error('[segplus-auth] register failed', error)
			return core.fail('DB_ERROR', '注册失败，请稍后再试')
		}

		return core.ok({
			token: core.signToken({ uid }),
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
		const account = core.normalizeUsername(username)
		const pass = String(password || '')

		if (!account || !pass) return core.fail('INVALID_PARAM', '请输入账号和密码')

		const user = await findUserById(core.userIdFromUsername(account))
		if (!user) return core.fail('ACCOUNT_NOT_FOUND', '账号未注册')

		if (!core.verifyPassword(pass, user.password_salt, user.password_hash)) {
			return core.fail('PASSWORD_WRONG', '密码不正确')
		}

		return core.ok({
			token: core.signToken({ uid: user._id }),
			user: core.publicUser(user)
		})
	},

	/** 用本地保存的 token 换最新资料，顺便验证 token 是否仍有效 */
	async me({ token } = {}) {
		const checked = core.verifyToken(token)
		if (!checked.ok) return core.fail(checked.code, checked.message)

		const user = await findUserById(checked.payload.uid)
		if (!user) return core.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录')

		return core.ok({ user: core.publicUser(user) })
	},

	async updateProfile({ token, nickname, bio } = {}) {
		const checked = core.verifyToken(token)
		if (!checked.ok) return core.fail(checked.code, checked.message)

		const user = await findUserById(checked.payload.uid)
		if (!user) return core.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录')

		const nick = String(nickname || '').trim()
		const intro = String(bio || '').trim()
		const invalid = core.validateProfile(nick, intro)
		if (invalid) return core.fail('INVALID_PARAM', invalid)

		await users.doc(user._id).update({
			nickname: nick,
			bio: intro,
			updated_at: new Date()
		})

		return core.ok({
			user: {
				...core.publicUser(user),
				nickname: nick,
				bio: intro
			}
		})
	},

	/**
	 * token 是无状态签名，退出只需要客户端清掉 token。
	 * 保留这个方法，方便以后加 token 黑名单 / 登录设备管理。
	 */
	async logout() {
		return core.ok({})
	}
}
