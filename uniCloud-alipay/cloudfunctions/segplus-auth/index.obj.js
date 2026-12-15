'use strict'

/**
 * Segplus · 云端账号云对象。
 *
 * 方法：register / login / loginWithZhixu / me / updateProfile / logout
 * 数据库：segplus-users（见 database/segplus-users.schema.json）
 *
 * loginWithZhixu 用知序主应用的 token 换 Segplus 会话：同一个云空间里
 * 直接用 zhixu-auth-core 校验，登录知序后进入 Segplus 不再需要单独登录。
 *
 * 所有方法返回 { ok, ... }；客户端只判断 ok 与 code。
 */

const core = require('segplus-core')
const authCore = require('zhixu-auth-core')

const db = uniCloud.database()
const users = db.collection('segplus-users')
const zhixuUsers = db.collection('zhixu-users')

async function findUserById(uid) {
	if (!uid) return null

	const res = await users.doc(uid).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

/**
 * 知序账号在 Segplus 里的影子账号 ID。
 * zx_ 前缀与手动注册账号的 u_ 前缀隔离，避免同名知序账号直接接管已有的 Segplus 账号。
 */
function shadowUidFromZhixu(zhixuUid) {
	return 'zx_' + String(zhixuUid).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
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

	/**
	 * 用知序主应用的 token 换取 Segplus 会话，前端不必再注册或登录一次。
	 * - 需要 segplus-auth 与 zhixu-* 配置同一个 ZHIXU_TOKEN_SECRET（未配置时都用仓库内课程默认值）；
	 * - 首次调用创建 zx_ 前缀的影子账号，之后昵称跟随知序资料；
	 * - 影子账号没有密码，不能走用户名密码登录，也不会顶替同名的手动 Segplus 账号。
	 */
	async loginWithZhixu({ token } = {}) {
		const checked = authCore.verifyToken(token)
		if (!checked.ok) {
			return core.fail(checked.code, '知序登录状态无效，请重新登录知序主应用')
		}

		const zhixuUid = String(checked.payload.uid || '')
		if (!zhixuUid) return core.fail('TOKEN_INVALID', '知序登录状态无效，请重新登录知序主应用')

		let zhixuUser = null
		try {
			const res = await zhixuUsers.doc(zhixuUid).get()
			zhixuUser = res && res.data && res.data[0] ? res.data[0] : null
		} catch (error) {
			console.error('[segplus-auth] load zhixu user failed', error)
			return core.fail('DB_ERROR', '读取知序账号失败，请稍后再试')
		}
		if (!zhixuUser) return core.fail('ZHIXU_USER_NOT_FOUND', '知序账号不存在，请重新登录知序主应用')
		if (!authCore.sessionMatches(checked.payload, zhixuUser)) return core.fail('TOKEN_EXPIRED', '知序密码已重置，请重新登录主应用')

		const uid = shadowUidFromZhixu(zhixuUid)
		const now = new Date()
		const nickname =
			String(zhixuUser.nickname || zhixuUser.username || '').trim().slice(0, core.LIMITS.NICKNAME_MAX) ||
			'知序用户'

		let record = await findUserById(uid)
		if (!record) {
			try {
				await users.add({
					_id: uid,
					username: String(zhixuUser.username || '').slice(0, 32),
					nickname,
					bio: String(zhixuUser.bio || '').slice(0, core.LIMITS.BIO_MAX),
					password_hash: '',
					password_salt: '',
					source: 'zhixu',
					zhixu_uid: zhixuUid,
					created_at: now,
					updated_at: now
				})
			} catch (error) {
				// 并发首次关联可能撞 _id；能读回记录就继续，读不到才算失败
				console.warn('[segplus-auth] create shadow account raced', error)
			}

			record = await findUserById(uid)
			if (!record) return core.fail('DB_ERROR', '登录失败，请稍后再试')
		} else if (record.nickname !== nickname) {
			try {
				await users.doc(uid).update({ nickname, updated_at: now })
				record = { ...record, nickname }
			} catch (error) {
				console.warn('[segplus-auth] sync zhixu nickname failed', error)
			}
		}

		return core.ok({
			token: core.signToken({ uid }),
			user: core.publicUser(record),
			linked: 'zhixu'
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
