/**
 * 本地笔记权限。
 *
 * 没有云端账号体系时，用 ownerId 做前端权限：
 * - ownerId === 'local'：本机创建的笔记，始终可编辑；
 * - ownerId === 'demo-other'：演示数据里的别人笔记，始终只读。
 *
 * 注意：昵称只是展示名，不作为授权依据。否则任何人登录成「林间笔记」
 * 就能改那条演示笔记，等于没有权限。
 *
 * 这只是前端交互限制，不是安全边界；真正权限要等 uni-id / 云函数。
 */

import { user } from './userStore.js'

export function currentAuthorName() {
	return user.loggedIn && user.name ? user.name : '我'
}

export function canEditNote(note) {
	if (!note) return false

	if (note.ownerId === 'local') return true
	if (note.ownerId === 'demo-other') return false

	// 旧数据（没有 ownerId）兜底：只认作者「我」
	return note.author === '我'
}
