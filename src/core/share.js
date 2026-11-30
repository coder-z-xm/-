/**
 * 基础分享：复制当前笔记的详情链接。
 *
 * 不接二维码 / 云端短链；H5 hash 路由下生成可直接打开的详情地址。
 */

export function buildNoteLink(noteId) {
	const id = encodeURIComponent(String(noteId || ''))
	const path = `/pages/detail/detail?id=${id}`

	if (typeof window !== 'undefined') {
		const base = window.location.href.split('#')[0]
		return `${base}#${path}`
	}

	return path
}

export function copyNoteLink(noteId) {
	const link = buildNoteLink(noteId)

	if (typeof uni === 'undefined' || typeof uni.setClipboardData !== 'function') {
		return Promise.resolve(false)
	}

	return new Promise(resolve => {
		uni.setClipboardData({
			data: link,
			success() {
				uni.showToast({ title: '链接已复制', icon: 'none' })
				resolve(true)
			},
			fail() {
				uni.showToast({ title: '复制失败，请手动分享', icon: 'none' })
				resolve(false)
			}
		})
	})
}
