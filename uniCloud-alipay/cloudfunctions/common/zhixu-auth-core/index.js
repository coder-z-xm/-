'use strict'

/**
 * 知序云端账号公共模块。
 *
 * 只放「登录」相关的纯逻辑：密码哈希、签名 token、参数校验、用户公开字段。
 * 不直接访问数据库，auth / notes 两个云对象各自注入自己的集合。
 *
 * 没有引入 uni-id-pages：项目需要的是「账号 + 密码 + 昵称」这一条最小闭环，
 * 自己用 Node crypto 实现，代码量小、答辩时每一行都能解释。
 */

const crypto = require('crypto')

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60

// 课程项目默认值。正式上线前在云函数环境变量里配置 ZHIXU_TOKEN_SECRET，
// 否则知道仓库内容的人可以伪造 token。
const DEV_TOKEN_SECRET = 'zhixu-course-dev-secret-2026-change-me'

const USERNAME_PATTERN = /^[A-Za-z0-9_@.+-]{3,32}$/

function getTokenSecret() {
	const fromEnv = process.env && process.env.ZHIXU_TOKEN_SECRET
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
	// 不用 digest('base64url')：部分云函数 Node 版本较旧，手动转 base64url 更稳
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
 * 不存服务端会话表，靠签名和 exp 校验；退出登录只清客户端 token。
 */
function signToken({ uid, sessionVersion = '' }) {
	if (!uid) throw new Error('signToken 需要 uid')

	const now = Math.floor(Date.now() / 1000)
	const payload = {
		uid: String(uid),
		ver: String(sessionVersion),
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

/** 每个用户固定盐 + scrypt 64 字节；库里只存 salt 与 hash */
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
 * 用账号派生固定 _id，注册时天然去重，不需要额外建唯一索引。
 * 冲突概率取 sha256 前 24 位十六进制，课程规模可以忽略。
 */
function userIdFromUsername(username) {
	return 'u_' + crypto.createHash('sha256').update(normalizeUsername(username)).digest('hex').slice(0, 24)
}

function validateRegister(username, password, nickname) {
	if (!USERNAME_PATTERN.test(username)) {
		return '账号需为 3–32 位字母、数字或 _ @ . + -'
	}
	if (!password || password.length < 6 || password.length > 64) {
		return '密码需为 6–64 位'
	}
	if (!nickname || nickname.length > 20) {
		return '昵称需为 1–20 个字符'
	}
	return ''
}

function validateProfile(nickname, bio) {
	if (!nickname || nickname.length > 20) {
		return '昵称需为 1–20 个字符'
	}
	if (bio && bio.length > 40) {
		return '简介最多 40 个字符'
	}
	return ''
}

/** Small raster-only avatar; bound both encoded bytes and JPEG dimensions. */
function validateAvatar(value) {
	if (value === '') return ''
	if (typeof value !== 'string' || value.length > 87408 || !/^data:image\/jpeg;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return '头像格式无效，请重新选择图片'
	const bytes = Buffer.from(value.slice(23), 'base64')
	if (bytes.length > 65536 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) return '头像格式或大小无效'
	let offset = 2
	while (offset + 3 < bytes.length) {
		if (bytes[offset++] !== 255) break
		while (bytes[offset] === 255) offset++
		const marker = bytes[offset++]
		if (marker === 217 || marker === 218) break
		if (marker === 216 || marker === 1 || marker >= 208 && marker <= 215) continue
		const length = bytes[offset] * 256 + bytes[offset + 1]
		if (length < 2 || offset + length > bytes.length) break
		if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 7) {
			const width = bytes[offset + 5] * 256 + bytes[offset + 6], height = bytes[offset + 3] * 256 + bytes[offset + 4]
			return width > 0 && height > 0 && width <= 512 && height <= 512 ? '' : '头像尺寸无效，请重新选择图片'
		}
		offset += length
	}
	return '头像图片无法识别'
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()

	return Number(value) || 0
}

function publicUser(doc) {
	return {
		uid: doc._id,
		username: doc.username,
		nickname: doc.nickname,
		bio: doc.bio || '',
		avatar: doc.avatar || '',
		recoveryEmailHint: doc.recovery_email ? doc.recovery_email.replace(/^([^@])[^@]*(@.*)$/, '$1***$2') : '',
		createdAt: toMillis(doc.created_at)
	}
}

function ok(data) {
	return { ok: true, ...data }
}

function fail(code, message) {
	return { ok: false, code, message }
}

function relationshipId(kind, first, second) {
	const pair = kind === 'friend' ? [first, second].sort() : [first, second]
	return (kind === 'friend' ? 'f_' : 'b_') + crypto.createHash('sha256').update(pair.join('\0')).digest('hex').slice(0, 40)
}
async function relationshipDoc(db, id) { const result = await db.collection('zhixu-relationships').doc(id).get(); return result?.data?.[0] || null }
async function blockedBetween(db, first, second) {
	if (!first || !second || first === second) return false
	const rows = await Promise.all([relationshipId('block', first, second), relationshipId('block', second, first)].map(id => relationshipDoc(db, id)))
	return rows.some(row => row?.active === true)
}
async function areFriends(db, first, second) {
	if (!first || !second || first === second) return false
	const row = await relationshipDoc(db, relationshipId('friend', first, second))
	return Boolean(row?.status === 'accepted' && [row.a_id, row.b_id].includes(first) && [row.a_id, row.b_id].includes(second))
}
function noteVisibility(note) {
	if (note.visibility === undefined) return note.shared === true ? 'public' : 'legacy-private'
	return ['public', 'private', 'selected', 'excluded'].includes(note.visibility) ? note.visibility : 'private'
}
async function noteAccess(db, note, uid) {
	const deny = { isOwner: false, canRead: false, canComment: false }
	if (!note) return deny
	if (uid && note.owner_id === uid) return { isOwner: true, canRead: true, canComment: true }
	if (uid && await blockedBetween(db, note.owner_id, uid)) return deny
	const mode = noteVisibility(note)
	if (mode === 'public') return { isOwner: false, canRead: true, canComment: Boolean(uid) }
	if (!uid || mode === 'private') return deny
	if (mode === 'selected' || mode === 'excluded') {
		if (!await areFriends(db, note.owner_id, uid)) return deny
		const listed = Array.isArray(note.visibility_ids) && note.visibility_ids.includes(uid)
		return (mode === 'selected' ? listed : !listed) ? { isOwner: false, canRead: true, canComment: true } : deny
	}
	// Keep explicit grants on old private notes until their author chooses a new scope.
	const id = 'g_' + crypto.createHash('sha256').update(note._id + '\0' + uid).digest('hex').slice(0, 40)
	const result = await db.collection('zhixu-note-grants').doc(id).get(), grant = result?.data?.[0]
	return grant && grant.note_id === note._id && grant.owner_id === note.owner_id && grant.grantee_id === uid && ['reader', 'commenter'].includes(grant.role) ? { isOwner: false, canRead: true, canComment: grant.role === 'commenter' } : deny
}

module.exports = {
	sessionMatches: (payload, user) => safeEqualText(payload?.ver || '', user?.session_version || ''),
	relationshipId, blockedBetween, areFriends, noteVisibility, noteAccess,
	TOKEN_TTL_SECONDS,
	signToken,
	verifyToken,
	hashPassword,
	verifyPassword,
	normalizeUsername,
	userIdFromUsername,
	validateRegister,
	validateProfile,
	validateAvatar,
	publicUser,
	toMillis,
	ok,
	fail
}
