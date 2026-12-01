/**
 * 前端笔记权限。
 *
 * - ownerId === 'local'：本机创建的笔记，始终可编辑；
 * - ownerId === 'demo-other'：演示数据里的别人笔记，始终只读；
 * - 云端笔记：ownerId 等于当前账号 uid 才可编辑。
 *
 * 注意：昵称只是展示名，不作为授权依据。否则任何人登录成「林间笔记」
 * 就能改那条演示笔记，等于没有权限。
 *
 * 前端权限只控制界面；真正的写权限由 `zhixu-notes` 云函数按 token 再校验。
 */

import { user } from './userStore.js'

export function currentAuthorName() {
	return user.loggedIn && user.name ? user.name : '我'
}

export function canEditNote(note) {
	if (!note) return false

	if (note.ownerId === 'local') return true
	if (note.ownerId === 'demo-other') return false

	// 云端笔记：必须已登录且 uid 与 ownerId 一致
	if (user.loggedIn && user.id && note.ownerId === user.id) return true

	return false
}

/**
 * 阅读权限：退出 / 换账号后，上一账号缓存在本机的私有笔记不能继续显示。
 * - 公开笔记（published）任何人可读；
 * - ownerId === 'local' 的本机笔记只在未登录云端账号时可读；
 * - 云端笔记只有当前登录的本人可读。
 */
export function canReadNote(note) {
	if (!note) return false
	if (note.published) return true
	if (note.ownerId === 'local') return !user.cloud
	if (note.ownerId === 'demo-other') return false

	if (user.cloud && user.loggedIn && user.id && note.ownerId === user.id) return true

	return false
}
