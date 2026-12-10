import { ACCEPTED_EXTENSIONS, getFileExtension } from './fileImport.js'

export const MAX_DIRECTORY_FILES = 1000
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export const compareImportPaths = (a, b) => collator.compare(String(a), String(b)) || String(a).localeCompare(String(b))

/** Browser directory selection and Go packages both carry relative paths. */
export function importRelativePath(file) {
	const path = String(file?.relativePath || file?.webkitRelativePath || '')
	if (path && (path.length > 1024 || /[\\:\u0000-\u001f\u007f-\u009f]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..') || path.split('/').at(-1) !== file.name)) throw new Error('文件的相对路径无效，未导入')
	return path
}

export function importFolderCategory(file) {
	return importRelativePath(file).split('/').slice(0, -1).join('/') || '未分类'
}

export function prepareDirectorySelection(input) {
	const list = Array.from(input || [])
	if (list.length > MAX_DIRECTORY_FILES) throw new Error(`文件夹最多扫描 ${MAX_DIRECTORY_FILES} 个文件，请选择更小的子目录`)
	const files = list.filter(file => ACCEPTED_EXTENSIONS.includes(getFileExtension(file.name)))
	files.sort((a, b) => compareImportPaths(a.webkitRelativePath || a.name, b.webkitRelativePath || b.name))
	return { files, ignored: list.length - files.length }
}

/** Category paths persist through the existing local/cloud note model, with no new permission fields. */
export function buildImportFolderRows(notes) {
	const folders = new Map()
	for (const note of notes || []) {
		const parts = String(note.category || '未分类').split('/').filter(Boolean)
		for (let depth = 0; depth < parts.length; depth++) {
			const path = parts.slice(0, depth + 1).join('/')
			if (!folders.has(path)) folders.set(path, { path, name: parts[depth], depth, count: 0 })
			folders.get(path).count++
		}
	}
	return [...folders.values()].sort((a, b) => compareImportPaths(a.path, b.path))
}

export const noteInImportFolder = (note, path) => !path || note.category === path || String(note.category || '').startsWith(path + '/')
