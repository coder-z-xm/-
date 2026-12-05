import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { findToolchain, sourceFiles } from './toolchain.mjs'

const args = new Set(process.argv.slice(2))
if (args.has('--help') || args.has('-h')) {
	console.log('用法：node scripts/verify.mjs [--syntax-only | --tests]\n默认：Vue/JS/JSON(C) 与全部行为测试。--syntax-only 只检查语法；--tests 只运行测试；同时传两项执行全检。')
	process.exit(0)
}
for (const arg of args) if (!['--syntax-only', '--tests'].includes(arg)) { console.error(`未知参数：${arg}`); process.exit(2) }
const root = fileURLToPath(new URL('../', import.meta.url))
const syntax = !args.has('--tests') || args.has('--syntax-only')
const tests = !args.has('--syntax-only') || args.has('--tests')
let failures = 0, count = 0
if (syntax) {
const toolchain = findToolchain()
console.log(`Toolchain: ${toolchain}`)
const toolRequire = createRequire(path.join(toolchain, 'package.json'))
const compiler = toolRequire('@vue/compiler-sfc')
const jsonc = toolRequire('jsonc-parser')
for (const file of sourceFiles(root, '.vue')) {
	const relative = path.relative(root, file)
	try {
		const { descriptor, errors } = compiler.parse(fs.readFileSync(file, 'utf8'), { filename: file })
		if (errors.length) throw errors[0]
		const id = `verify-${count++}`
		const script = descriptor.script || descriptor.scriptSetup ? compiler.compileScript(descriptor, { id }) : null
		if (descriptor.template) {
			const template = compiler.compileTemplate({ source: descriptor.template.content, filename: file, id, compilerOptions: { bindingMetadata: script?.bindings || {} } })
			if (template.errors.length) throw template.errors[0]
		}
		for (const style of descriptor.styles) {
			const compiled = compiler.compileStyle({ source: style.content, filename: file, id, scoped: style.scoped, preprocessLang: style.lang, preprocessCustomRequire: toolRequire })
			if (compiled.errors.length) throw compiled.errors[0]
		}
	} catch (error) { failures++; console.error(relative, String(error)) }
}
console.log(`Vue script/template/style: ${count} components, ${failures} failures`)
let jsonCount = 0, jsonFailures = 0
for (const file of sourceFiles(root, '.json')) {
	jsonCount++
	try {
		const input = fs.readFileSync(file, 'utf8')
		if (['manifest.json', 'pages.json'].includes(path.basename(file))) {
			const errors = []; jsonc.parse(input, errors, { allowTrailingComma: true, disallowComments: false })
			if (errors.length) throw new Error(`JSONC parse failed: ${JSON.stringify(errors)}`)
		} else JSON.parse(input)
	}
	catch (error) { failures++; jsonFailures++; console.error(path.relative(root, file), String(error)) }
}
console.log(`JSON/JSONC: ${jsonCount} files, ${jsonFailures} failures`)
let jsFailures = 0
const javascript = sourceFiles(root, ['.js', '.mjs', '.cjs'])
for (const file of javascript) {
	const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true })
	if (result.error || result.status !== 0) {
		failures++; jsFailures++
		console.error(path.relative(root, file), result.error?.message || result.stderr || `syntax checker exited ${result.status}`)
	}
}
console.log(`JavaScript syntax: ${javascript.length} files, ${jsFailures} failures`)
}
if (tests) {
	const files = fs.existsSync(path.join(root, 'tests')) ? sourceFiles(path.join(root, 'tests'), '.test.mjs') : []
	if (!files.length) { failures++; console.error('没有找到行为测试文件') }
	else {
		console.log(`Behavior tests: ${files.length} files`)
		const result = spawnSync(process.execPath, ['--test', '--test-reporter=dot', ...files], { cwd: root, stdio: 'inherit', windowsHide: true })
		if (result.error || result.status !== 0) { failures++; if (result.error) console.error(result.error.message) }
	}
}
console.log(`Verification ${failures ? `failed (${failures})` : 'passed'}`)
process.exitCode = failures ? 1 : 0
