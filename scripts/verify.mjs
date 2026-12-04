import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { findToolchain, sourceFiles } from './toolchain.mjs'

const root = process.cwd()
const toolchain = findToolchain()
const toolRequire = createRequire(path.join(toolchain, 'package.json'))
const compiler = toolRequire('@vue/compiler-sfc')
const jsonc = toolRequire('jsonc-parser')
let failures = 0, count = 0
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
for (const file of sourceFiles(root, '.json')) {
	try {
		const input = fs.readFileSync(file, 'utf8')
		if (['manifest.json', 'pages.json'].includes(path.basename(file))) {
			const errors = []; jsonc.parse(input, errors, { allowTrailingComma: true })
			if (errors.length) throw new Error(`JSONC parse failed: ${JSON.stringify(errors)}`)
		} else JSON.parse(input)
	}
	catch (error) { failures++; console.error(path.relative(root, file), String(error)) }
}
const tests = fs.readdirSync(path.join(root, 'tests')).filter(file => file.endsWith('.test.mjs')).map(file => path.join('tests', file))
const result = spawnSync(process.execPath, ['--test', '--test-reporter=dot', ...tests], { stdio: 'inherit' })
if (result.status) failures++
process.exitCode = failures ? 1 : 0
