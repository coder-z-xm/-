/**
 * 云端同步接口占位。
 *
 * 本轮只做本地优先：不联网、不排队、不上传。
 * 后续接后端时，在 push / pull 里实现「本地先落库 → outbox 保序推送 → 失败重试」，
 * 冲突策略用服务端 version 做 last-write-wins，并保留历史版本。
 *
 * 现在保持这个形状，是为了让 notesStore 将来只依赖接口，不改调用方。
 */

export const SYNC_MODE = 'local-only'

export const syncAdapter = {
	mode: SYNC_MODE,

	/**
	 * 推送一条本地笔记。
	 * @param {object} note 已落库的笔记（含 id / revision / updatedAt）
	 * @returns {Promise<{ ok: boolean, skipped?: boolean, reason?: string }>}
	 */
	async push(note) {
		return {
			ok: false,
			skipped: true,
			reason: 'cloud-sync-not-configured'
		}
	},

	/**
	 * 拉取服务端更新。
	 * @param {{ since?: number }} _options
	 * @returns {Promise<{ ok: boolean, notes: object[], skipped?: boolean }>}
	 */
	async pull(_options = {}) {
		return {
			ok: false,
			notes: [],
			skipped: true
		}
	}
}
