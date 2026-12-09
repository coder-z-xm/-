'use strict'

/**
 * Segplus 云端公共模块。
 *
 * 只放纯逻辑：密码哈希、签名 token、参数校验、限额常量、返回结构。
 * 不访问数据库，三个云对象各自注入自己的集合。
 *
 * 设计参考同空间知序项目的 zhixu-auth-core：
 * - 自建账号，不依赖 uni-id；
 * - token 无状态签名，服务端不存会话表；
 * - 业务错误统一返回 { ok: false, code, message }，不靠抛异常。
 */

const crypto = require('crypto')

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60

// 正式上线前在云对象环境变量里配置 SEGPLUS_TOKEN_SECRET。
// 没有配置时用这个开发默认值，知道仓库内容的任何人都能伪造 token。
const DEV_TOKEN_SECRET = 'segplus-course-dev-secret-2026-change-me'

const USERNAME_PATTERN = /^[A-Za-z0-9_@.+-]{3,32}$/

const LIMITS = {
	// 账号
	NICKNAME_MAX: 20,
	BIO_MAX: 40,
	// 项目
	PROJECT_NAME_MAX: 60,
	PROJECTS_PER_USER_MAX: 50,
	FILES_PER_PROJECT_MAX: 300,
	PROJECT_BYTES_MAX: 20 * 1024 * 1024,
	// 单文件 / 单次保存
	FILE_BYTES_MAX: 384 * 1024,
	BATCH_FILES_MAX: 40,
	BATCH_BYTES_MAX: 384 * 1024,
	// 路径 / 语言
	PATH_MAX: 300,
	LANG_MAX: 30,
	// 分享
	SHARES_PER_PROJECT_MAX: 10,
	SHARE_DAYS_MIN: 1,
	SHARE_DAYS_MAX: 30,
	SHARE_DAYS_DEFAULT: 7
}

function getTokenSecret() {
	const fromEnv = process.env && process.env.SEGPLUS_TOKEN_SECRET
	return fromEnv || DEV_TOKEN_SECRET
}

function toBase64Url(input) {
	return Buffer.from(input)
		.toString('base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
}

function fromBase64Url(input) {
	const padded =
		String(input).replace(/-/g, '+').replace(/_/g, '/') +
		'='.repeat((4 - (String(input).length % 4)) % 4)
	return Buffer.from(padded, 'base64').toString('utf8')
}

function signText(text) {
	// 手动转 base64url，避免旧 Node 版本不支持 digest('base64url')
	return crypto
		.createHmac('sha256', getTokenSecret())
		.update(text)
		.digest('base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
}

function safeEqualText(left, right) {
	const a = Buffer.from(String(left))
	const b = Buffer.from(String(right))
	if (a.length !== b.length) return false

	return crypto.timingSafeEqual(a, b)
}

/**
 * 生成登录 token：base64url(payload).HMAC-SHA256(payload)。
 * 退出登录只需要客户端清掉 token。
 */
function signToken({ uid }) {
	if (!uid) throw new Error('signToken 需要 uid')

	const now = Math.floor(Date.now() / 1000)
	const payload = {
		uid: String(uid),
		iat: now,
		exp: now + TOKEN_TTL_SECONDS
	}

	const body = toBase64Url(JSON.stringify(payload))
	return `${body}.${signText(body)}`
}

/**
 * 校验 token。
 * @returns {{ ok: true, payload: object } | { ok: false, code: string, message: string }}
 */
function verifyToken(token) {
	if (!token || typeof token !== 'string') {
		return { ok: false, code: 'TOKEN_INVALID', message: '登录状态无效，请重新登录' }
	}

	const parts = token.split('.')
	if (parts.length !== 2) {
		return { ok: false, code: 'TOKEN_INVALID', message: '登录状态无效，请重新登录' }
	}

	const [body, signature] = parts
	if (!safeEqualText(signText(body), signature)) {
		return { ok: false, code: 'TOKEN_INVALID', message: '登录状态无效，请重新登录' }
	}

	let payload
	try {
		payload = JSON.parse(fromBase64Url(body))
	} catch (error) {
		return { ok: false, code: 'TOKEN_INVALID', message: '登录状态无效，请重新登录' }
	}

	if (!payload || !payload.uid) {
		return { ok: false, code: 'TOKEN_INVALID', message: '登录状态无效，请重新登录' }
	}

	if (Number(payload.exp) * 1000 <= Date.now()) {
		return { ok: false, code: 'TOKEN_EXPIRED', message: '登录已过期，请重新登录' }
	}

	return { ok: true, payload }
}

/** 每个用户独立盐 + scrypt 64 字节；库里只存 salt 与 hash */
function hashPassword(password) {
	const salt = crypto.randomBytes(16).toString('hex')
	const hash = crypto.scryptSync(String(password), salt, 64).toString('hex')

	return { salt, hash }
}

function verifyPassword(password, salt, hash) {
	try {
		const actual = crypto.scryptSync(String(password), String(salt), 64)
		const expected = Buffer.from(String(hash), 'hex')

		return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
	} catch (error) {
		return false
	}
}

function normalizeUsername(value) {
	return String(value || '').trim().toLowerCase()
}

/**
 * 用账号派生固定 _id，注册时天然去重，不需要额外唯一索引。
 */
function userIdFromUsername(username) {
	return 'u_' + crypto.createHash('sha256').update(normalizeUsername(username)).digest('hex').slice(0, 24)
}

/** 文件 _id 由「项目 + 路径」派生，同一路径重复保存是幂等的 */
function fileDocId(projectId, path) {
	return (
		'f_' +
		crypto
			.createHash('sha256')
			.update(`${projectId}\n${path}`)
			.digest('hex')
			.slice(0, 24)
	)
}

/** 分享 ID：24 位随机串，不可枚举 */
function newShareId() {
	return 's_' + toBase64Url(crypto.randomBytes(18))
}

function validateRegister(username, password, nickname) {
	if (!USERNAME_PATTERN.test(username)) {
		return '账号需为 3–32 位字母、数字或 _ @ . + -'
	}
	if (!password || password.length < 6 || password.length > 64) {
		return '密码需为 6–64 位'
	}
	if (!nickname || nickname.length > LIMITS.NICKNAME_MAX) {
		return `昵称需为 1–${LIMITS.NICKNAME_MAX} 个字符`
	}
	return ''
}

function validateProfile(nickname, bio) {
	if (!nickname || nickname.length > LIMITS.NICKNAME_MAX) {
		return `昵称需为 1–${LIMITS.NICKNAME_MAX} 个字符`
	}
	if (bio && bio.length > LIMITS.BIO_MAX) {
		return `简介最多 ${LIMITS.BIO_MAX} 个字符`
	}
	return ''
}

/** 返回清理后的项目名，不合法时返回空串 */
function normalizeProjectName(value) {
	const name = String(value || '').trim()
	if (!name || name.length > LIMITS.PROJECT_NAME_MAX) return ''
	if (/[\u0000-\u001f\u007f]/.test(name)) return ''

	return name
}

/** 统一为 a/b/c 形式；含 .. / 空段 / 控制字符时返回空串 */
function normalizePath(value) {
	let path = String(value || '').trim().replace(/\\/g, '/')
	if (!path) return ''

	path = path.replace(/\/+/g, '/').replace(/^\/+/, '')

	if (!path || path.length > LIMITS.PATH_MAX) return ''
	if (/[\u0000-\u001f\u007f]/.test(path)) return ''

	const parts = path.split('/')
	for (const part of parts) {
		if (!part || part === '.' || part === '..') return ''
	}

	return path
}

function normalizeLang(value) {
	const lang = String(value || '').trim()
	if (!lang) return ''
	if (lang.length > LIMITS.LANG_MAX) return ''
	if (/[\u0000-\u001f\u007f]/.test(lang)) return ''

	return lang
}

function pathBaseName(path) {
	const index = path.lastIndexOf('/')
	return index >= 0 ? path.slice(index + 1) : path
}

/**
 * 校验并整理一个待保存文件。
 * @returns {{ file: object, error?: undefined } | { error: string }}
 */
function normalizeFile(input) {
	if (!input || typeof input !== 'object') return { error: '文件参数不合法' }

	const path = normalizePath(input.path)
	if (!path) return { error: '文件路径不合法' }

	const content = typeof input.content === 'string' ? input.content : ''
	const size = Buffer.byteLength(content, 'utf8')
	if (size > LIMITS.FILE_BYTES_MAX) {
		return { error: `单个文件不能超过 ${Math.floor(LIMITS.FILE_BYTES_MAX / 1024)}KB` }
	}

	return {
		file: {
			path,
			name: pathBaseName(path),
			lang: normalizeLang(input.lang),
			content,
			size
		}
	}
}

function validateShareDays(value) {
	if (value === undefined || value === null || value === '') return LIMITS.SHARE_DAYS_DEFAULT

	const days = Number(value)
	if (!Number.isFinite(days) || days < LIMITS.SHARE_DAYS_MIN || days > LIMITS.SHARE_DAYS_MAX) {
		return null
	}

	return Math.floor(days)
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()

	return Number(value) || 0
}

function isExpired(value) {
	const time = toMillis(value)
	if (!time) return true

	return time <= Date.now()
}

function publicUser(doc) {
	return {
		uid: doc._id,
		username: doc.username,
		nickname: doc.nickname,
		bio: doc.bio || '',
		createdAt: toMillis(doc.created_at)
	}
}

function ok(data) {
	return { ok: true, ...data }
}

function fail(code, message) {
	return { ok: false, code, message }
}

module.exports = {
	TOKEN_TTL_SECONDS,
	LIMITS,
	getTokenSecret,
	signToken,
	verifyToken,
	hashPassword,
	verifyPassword,
	normalizeUsername,
	userIdFromUsername,
	fileDocId,
	newShareId,
	validateRegister,
	validateProfile,
	normalizeProjectName,
	normalizePath,
	normalizeFile,
	validateShareDays,
	toMillis,
	isExpired,
	publicUser,
	ok,
	fail
}
