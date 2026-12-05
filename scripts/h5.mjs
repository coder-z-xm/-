/** 使用本机 HBuilderX 内置依赖构建/启动 H5；不安装依赖、不改服务空间配置、不部署。 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { findToolchain, sourceFiles } from './toolchain.mjs'

function usage() {
	console.log('用法：\n  node scripts/h5.mjs build\n  node scripts/h5.mjs serve --port 5173 [--host 127.0.0.1]\n\n自动使用本机 HBuilderX Vue3 工具链，无需 npm install。生产产物：unpackage/dist/build/h5。\nCLI 不包含 HBuilderX 运行菜单的服务空间注入；构建/预览成功不代表云端鉴权、同步或安全域名已验收。')
}

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) { usage(); process.exit(0) }
const mode = args.shift() || 'build'
if (!['build', 'serve'].includes(mode)) { usage(); process.exit(2) }
let port = 5173, host = '127.0.0.1'
while (args.length) {
	const arg = args.shift()
	if (arg === '--port' && args.length) port = Number(args.shift())
	else if (arg === '--host' && args.length) host = args.shift()
	else { console.error(`未知或缺值的参数：${arg}`); process.exit(2) }
}
if (!Number.isInteger(port) || port < 1 || port > 65535 || !host || /[\s/\\]/.test(host)) { console.error('端口必须为 1–65535 的整数，host 不能包含空白或路径。'); process.exit(2) }

const root = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const toolchain = findToolchain({ build: true })
const modules = path.join(toolchain, 'node_modules')
const cli = path.join(modules, '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js')
const working = path.join(root, '.codex_tmp', 'h5')
const output = path.join(root, 'unpackage', 'dist', mode === 'build' ? 'build' : 'dev', 'h5')
function assertOwnedTarget(target) {
	let existing = target
	while (!fs.existsSync(existing)) {
		const parent = path.dirname(existing)
		if (parent === existing) throw new Error('无法确认输出目录归属')
		existing = parent
	}
	const actual = path.resolve(fs.realpathSync(existing), path.relative(existing, target))
	const relative = path.relative(root, actual)
	if (relative.startsWith('..') || path.isAbsolute(relative) || !['.codex_tmp', 'unpackage'].includes(relative.split(path.sep)[0])) {
		throw new Error(`拒绝写入项目临时目录以外的位置：${actual}`)
	}
}
assertOwnedTarget(working)
assertOwnedTarget(output)
fs.mkdirSync(working, { recursive: true })
// Vite 的部分 resolver 不读取 NODE_PATH；临时链接复用 IDE 依赖，不安装或复制。
const linkedModules = path.join(working, 'node_modules')
try {
	const existing = fs.lstatSync(linkedModules)
	if (!existing.isSymbolicLink() || fs.realpathSync(linkedModules) !== fs.realpathSync(modules)) throw new Error('临时 node_modules 已指向其他位置，请检查 .codex_tmp/h5/node_modules')
} catch (error) {
	if (error.code !== 'ENOENT') throw error
	fs.symlinkSync(modules, linkedModules, process.platform === 'win32' ? 'junction' : 'dir')
}
// HBuilderX 项目没有根 package.json；独立 CLI 所需元数据放在临时目录。
const installed = JSON.parse(fs.readFileSync(path.join(toolchain, 'package.json'), 'utf8'))
fs.writeFileSync(path.join(working, 'package.json'), JSON.stringify({
	name: 'zhixu-local-h5-runner', private: true,
	dependencies: Object.fromEntries(['@dcloudio/uni-app', '@dcloudio/uni-h5', 'vue'].map(name => [name, installed.dependencies?.[name] || '*'])),
	devDependencies: { '@dcloudio/vite-plugin-uni': installed.devDependencies?.['@dcloudio/vite-plugin-uni'] || '*' }
}, null, 2))
const config = path.join(working, `vite.${mode}${mode === 'serve' ? '.' + port : ''}.config.cjs`)
const literal = value => JSON.stringify(value)
fs.writeFileSync(config, `const toolRequire = require('node:module').createRequire(${literal(path.join(toolchain, 'package.json'))});
const moduleUni = toolRequire('@dcloudio/vite-plugin-uni');
const uni = moduleUni.default || moduleUni;
module.exports = {
 root: ${literal(root)}, plugins: [uni()],
 cacheDir: ${literal(path.join(working, 'vite-cache-' + mode))},
 build: { outDir: ${literal(output)}, emptyOutDir: true },
 server: { host: ${literal(host)}, port: ${port}, strictPort: true, open: false,
   fs: { allow: [${literal(root)}, ${literal(modules)}] },
   watch: { ignored: ['**/.codex_tmp/**', '**/unpackage/**'] } }
};
`, 'utf8')

const env = {
	...process.env, NODE_PATH: [modules, process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
	UNI_PROJECT_TYPE: 'cli', UNI_APP_X: '', UNI_INPUT_DIR: root, UNI_OUTPUT_DIR: output,
	VITE_ROOT_DIR: root, UNI_PLATFORM: 'h5', NODE_ENV: mode === 'build' ? 'production' : 'development',
	UNI_APP_CACHE_DIR: path.join(working, 'uni-cache-' + mode)
}
const options = mode === 'build' ? ['build', '-p', 'h5', '--config', config] : ['-p', 'h5', '--config', config, '--host', host, '--port', String(port), '--strictPort']
console.log(`Toolchain: ${toolchain}\nH5 ${mode}: ${output}`)
console.log('云端边界：CLI 不注入 HBuilderX 服务空间配置；本次仅验证 H5 编译与浏览器访问。')
const startedAt = Date.now()
const reportFile = path.join(working, 'build-report.json')
if (mode === 'build') fs.writeFileSync(reportFile, JSON.stringify({ status: 'building', at: new Date().toISOString(), output, cloudVerified: false }, null, 2))
let transcript = '', stopping = false
const child = spawn(process.execPath, [cli, ...options], { cwd: working, env, stdio: ['inherit', 'pipe', 'pipe'], windowsHide: true })
child.stdout.on('data', chunk => { process.stdout.write(chunk); transcript += chunk.toString() })
child.stderr.on('data', chunk => { process.stderr.write(chunk); transcript += chunk.toString() })
const serviceFile = path.join(working, `serve-${port}.json`)
if (mode === 'serve') fs.writeFileSync(serviceFile, JSON.stringify({ wrapperPid: process.pid, childPid: child.pid, host, port, status: 'running', at: new Date().toISOString(), cloudVerified: false }, null, 2))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stopping = true; child.kill(signal) })
child.once('error', error => { console.error(error.message); process.exitCode = 1 })
child.once('close', (code, signal) => {
	fs.writeFileSync(path.join(working, mode === 'build' ? 'build.log' : `serve-${port}.log`), transcript)
	if (mode === 'serve') fs.writeFileSync(serviceFile, JSON.stringify({ wrapperPid: process.pid, childPid: child.pid, host, port, status: 'stopped', at: new Date().toISOString(), exitCode: code, signal, cloudVerified: false }, null, 2))
	if (mode === 'serve' && stopping) { console.log('H5 server stopped'); return }
	const reportedError = /(?:^|\n)(?:Error:|\s*(?:X |✘ )?\[ERROR\]|error during build:|Build failed|failed to load config)/i.test(transcript)
	if (code !== 0 || reportedError) {
		if (mode === 'build') fs.writeFileSync(reportFile, JSON.stringify({ status: 'failed', at: new Date().toISOString(), output, exitCode: code, signal, reportedError, cloudVerified: false }, null, 2))
		console.error(`H5 ${mode} failed: ${signal || code}${reportedError ? ' (compiler reported an error)' : ''}`)
		process.exitCode = code || 1; return
	}
	if (mode !== 'build') return
	if (!fs.existsSync(path.join(output, 'index.html'))) { console.error('构建进程没有生成 index.html'); process.exitCode = 1; return }
	const files = sourceFiles(output, '')
	const sizes = files.map(file => ({ file: path.relative(output, file).replace(/\\/g, '/'), bytes: fs.statSync(file).size }))
	const text = files.filter(file => /\.(?:js|css|html|json|svg|txt)$/.test(file))
	const report = {
		status: 'passed', at: new Date().toISOString(), mode, toolchain, output, elapsedMs: Date.now() - startedAt,
		files: sizes.length, totalBytes: sizes.reduce((total, item) => total + item.bytes, 0),
		textGzipBytes: text.reduce((total, file) => total + gzipSync(fs.readFileSync(file)).length, 0),
		largestFiles: sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 10), cloudVerified: false
	}
	fs.writeFileSync(reportFile, JSON.stringify(report, null, 2))
	console.log(`H5 build passed: ${report.files} files, ${(report.totalBytes / 1024).toFixed(1)} KiB raw, ${(report.textGzipBytes / 1024).toFixed(1)} KiB text gzip, ${(report.elapsedMs / 1000).toFixed(1)} s`)
	console.log('Build report: .codex_tmp/h5/build-report.json')
})
