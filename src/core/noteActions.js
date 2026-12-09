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

export function requestNoteDelete(note) {
	if (!note || !note.id) return

	if (!canEditNote(note)) {
		uni.showToast({ title: '只能删除自己的笔记', icon: 'none' })
		return
	}

	uni.showModal({
		title: '删除笔记',
		content: user.cloud
			? '将删除本机与云端副本，本机回收站会保留 30 天，恢复后是新的私有副本。'
			: '本机回收站会保留 30 天，确定删除这条笔记？',
		confirmText: '删除',
		confirmColor: '#b45309',
		success(result) {
			if (result.confirm) performNoteDelete(note.id)
		}
	})
}

export async function performNoteDelete(id) {
	try {
		const outcome = await deleteNote(id)
		if (!outcome.ok) {
			uni.showToast({ title: outcome.reason === 'forbidden' ? '没有删除权限' : '笔记不存在或已删除', icon: 'none' })
			return
		}

		uni.showToast({
			title: outcome.cloudDeletePersisted === false ? '已移入回收站，云端删除记录暂未同步' : '已移入本机回收站',
			icon: 'none',
			duration: outcome.cloudDeletePersisted === false ? 3500 : 1500
		})
	} catch (error) {
		uni.showToast({ title: error?.message || '删除失败，请重试', icon: 'none' })
	}
}
