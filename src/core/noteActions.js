/**
 * 笔记快捷操作：各页面右键笔记时统一走这里。
 *
 * 只有当前账号可编辑的笔记才弹删除确认；别人的公开笔记只提示，
 * 不把「右键」当成绕过权限的入口。确认后复用 notesStore.deleteNote，
 * 回收站、云端删除排队与原子删除保护与详情页删除按钮保持一致。
 */
import { canEditNote } from './permissions.js'
import { deleteNote } from './notesStore.js'
import { user } from './userStore.js'

const pendingDeletes = new Map()
const identity = () => `${user.cloud}:${user.loggedIn}:${user.id || ''}`

export function requestNoteDelete(note) {
	if (!note || !note.id) return Promise.resolve(false)

	if (!canEditNote(note)) {
		uni.showToast({ title: '只能删除自己的笔记', icon: 'none' })
		return Promise.resolve(false)
	}

	const actor = identity(), id = note.id, key = `${actor}:${id}`
	if (pendingDeletes.has(key)) return pendingDeletes.get(key)
	let finish
	const pending = new Promise(resolve => { finish = resolve })
	pendingDeletes.set(key, pending)
	const done = value => { pendingDeletes.delete(key); finish(value) }
	try { uni.showModal({
		title: '删除笔记',
		content: user.cloud
			? '将删除本机与云端副本，本机回收站会保留 30 天，恢复后是新的私有副本。'
			: '本机回收站会保留 30 天，确定删除这条笔记？',
		confirmText: '删除',
		confirmColor: '#b45309',
		async success(result) {
			if (!result.confirm) { done(false); return }
			if (identity() !== actor) {
				uni.showToast({ title: '账号已切换，请重新操作', icon: 'none' })
				done(false); return
			}
			done(await performNoteDelete(id))
		},
		fail() { done(false) }
	}) } catch { done(false) }
	return pending
}

export async function performNoteDelete(id) {
	try {
		const outcome = await deleteNote(id)
		if (!outcome.ok) {
			uni.showToast({ title: outcome.reason === 'forbidden' ? '没有删除权限' : '笔记不存在或已删除', icon: 'none' })
			return false
		}

		uni.showToast({
			title: outcome.cloudDeletePersisted === false ? '已移入回收站，云端删除记录暂未同步' : '已移入本机回收站',
			icon: 'none',
			duration: outcome.cloudDeletePersisted === false ? 3500 : 1500
		})
		return true
	} catch (error) {
		uni.showToast({ title: error?.message || '删除失败，请重试', icon: 'none' })
		return false
	}
}
