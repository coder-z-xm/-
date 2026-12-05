import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export function findToolchain({ build = false } = {}) {
	const roots = [process.env.HBUILDERX_HOME, process.env.HBUILDERX_PLUGINS_DIR, process.env.HBUILDERX_NODE_MODULES, process.env.UNI_HBUILDERX_PLUGINS].filter(Boolean)
	const desktops = new Set([path.join(os.homedir(), 'Desktop'), process.env.OneDrive && path.join(process.env.OneDrive, 'Desktop')].filter(Boolean))
	for (const desktop of desktops) {
		if (!fs.existsSync(desktop)) continue
		try {
			const entries = fs.readdirSync(desktop, { withFileTypes: true }).filter(entry => entry.isDirectory() && /^HBuilderX/i.test(entry.name))
			entries.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))
			for (const entry of entries) roots.push(path.join(desktop, entry.name))
		} catch { /* 继续检查环境变量与常见安装位置 */ }
	}
	for (const parent of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'), '/Applications'].filter(Boolean)) roots.push(path.join(parent, 'HBuilderX'))
	const visited = new Set()
	for (const raw of roots) {
		const root = path.resolve(raw)
		const bases = [root, path.join(root, 'HBuilderX'), path.basename(root) === 'node_modules' ? path.dirname(root) : root]
		for (const base of bases) {
			for (const candidate of [base, path.join(base, 'plugins'), path.join(base, 'plugins', 'uniapp-cli-vite'), path.join(base, 'uniapp-cli-vite')]) {
				if (visited.has(candidate)) continue
				visited.add(candidate)
				const modules = path.join(candidate, 'node_modules')
				if (!fs.existsSync(path.join(modules, '@vue', 'compiler-sfc', 'package.json'))) continue
				if (build && !fs.existsSync(path.join(modules, '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js'))) continue
				return fs.realpathSync(candidate)
			}
		}
	}
	throw new Error(`未找到 HBuilderX Vue3 ${build ? 'H5 构建' : '验证'}工具链。请设置 HBUILDERX_HOME、HBUILDERX_PLUGINS_DIR 或 HBUILDERX_NODE_MODULES；无需 npm install。`)
}

export function sourceFiles(root, extension, skipped = new Set(['.git', '.codex_tmp', '.hbuilderx', 'unpackage', 'node_modules', 'uni_modules'])) {
	const extensions = Array.isArray(extension) ? extension : [extension]
	return fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
		if (skipped.has(entry.name)) return []
		const full = path.join(root, entry.name)
		return entry.isDirectory() ? sourceFiles(full, extensions, skipped) : entry.isFile() && extensions.some(suffix => full.endsWith(suffix)) ? [full] : []
	}).sort()
}
