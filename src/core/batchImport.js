import { prepareFileForImport } from './fileImport.js'
import { extractFormulaCardsFromMarkdown } from './export.js'
import { importRelativePath, importFolderCategory } from './importFolders.js'

export const MAX_BATCH_FILES = 100

/** Sequential processing bounds decoded-image memory. Every file gets a receipt. */
export async function importFilesAsNotes(files, options) {
	const list = Array.from(files || [])
	if (list.length > MAX_BATCH_FILES) throw new Error(`一次最多导入 ${MAX_BATCH_FILES} 个文件，请分批选择`)
	const { save, createId, currentIdentity, signal, onProgress = () => {}, author = '我' } = options
	const prepare = options.prepare || prepareFileForImport
	const identity = currentIdentity(), results = []
	const stopped = () => signal?.aborted || currentIdentity() !== identity
	for (let index = 0; index < list.length; index++) {
		const file = list[index]
		let receipt = { name: String(file?.name || '未命名文件'), relativePath: String(file?.relativePath || file?.webkitRelativePath || ''), status: 'cancelled', error: '未导入' }
		if (!stopped()) {
			onProgress({ completed: index, total: list.length, name: receipt.name, results: results.slice() })
			try {
				const relativePath = importRelativePath(file)
				const category = importFolderCategory(file)
				const prepared = await prepare(file, 0, { signal })
				if (stopped() || prepared.reason === 'cancelled') receipt.error = '操作已取消或账号已切换'
				else if (!prepared.ok) receipt = { ...receipt, status: 'failed', error: prepared.error || '读取文件失败' }
				else {
					const imported = prepared.kind === 'markdown' ? extractFormulaCardsFromMarkdown(prepared.text) : { content: '', cards: [] }
					if (prepared.kind === 'markdown' && !String(prepared.text || '').trim()) throw new Error('文件为空，未创建笔记')
					const note = await save({
						id: createId(), title: receipt.name.replace(/\.[^.]+$/, '').slice(0, 60) || '导入笔记',
						content: imported.content, cards: imported.cards, author, category, tags: [], published: false,
						attachments: prepared.attachment ? [prepared.attachment] : [], createdAt: Date.now(), updatedAt: Date.now()
					})
					if (!note?.id) throw new Error('保存未完成，请重新导入')
					receipt = { ...receipt, relativePath, status: 'saved', id: note.id, error: '' }
				}
			} catch (error) {
				receipt = { ...receipt, status: stopped() || error?.name === 'AbortError' ? 'cancelled' : 'failed', error: String(error?.message || '导入失败') }
			}
		}
		results.push(receipt)
		onProgress({ completed: index + 1, total: list.length, name: '', results: results.slice() })
	}
	return results
}
