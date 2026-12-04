import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export function findToolchain() {
	const roots = [process.env.HBUILDERX_HOME, process.env.HBUILDERX_PLUGINS_DIR].filter(Boolean)
	const desktop = path.join(os.homedir(), 'Desktop')
	if (fs.existsSync(desktop)) {
		for (const entry of fs.readdirSync(desktop, { withFileTypes: true })) {
			if (entry.isDirectory() && /^HBuilderX/i.test(entry.name)) {
				roots.push(path.join(desktop, entry.name), path.join(desktop, entry.name, 'HBuilderX'))
			}
		}
	}
	for (const root of roots) {
		for (const candidate of [root, path.join(root, 'plugins'), path.join(root, 'plugins', 'uniapp-cli-vite'), path.join(root, 'uniapp-cli-vite')]) {
			if (fs.existsSync(path.join(candidate, 'node_modules', '@vue', 'compiler-sfc'))) return candidate
		}
	}
	throw new Error('未找到 HBuilderX Vue3 工具链。请设置 HBUILDERX_HOME 为 HBuilderX 安装目录。')
}

export function sourceFiles(root, extension, skipped = new Set(['.git', '.codex_tmp', '.hbuilderx', 'unpackage', 'node_modules', 'uni_modules'])) {
	return fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
		if (skipped.has(entry.name)) return []
		const full = path.join(root, entry.name)
		return entry.isDirectory() ? sourceFiles(full, extension, skipped) : full.endsWith(extension) ? [full] : []
	})
}
