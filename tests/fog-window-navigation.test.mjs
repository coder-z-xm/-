import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'

const require = createRequire(path.join(findToolchain(), 'package.json'))
const Vue = require('vue')
const { compile } = require('@vue/compiler-dom')
const home = fs.readFileSync(new URL('../pages/index/index.vue', import.meta.url), 'utf8')
const effect = fs.readFileSync(new URL('../components/fog-window-effect/fog-window-effect.vue', import.meta.url), 'utf8')
const compileRender = template => new Function('Vue', compile(template, {
	mode: 'function', prefixIdentifiers: true, isCustomElement: tag => tag === 'view'
}).code)(Vue)

function renderer() {
	const node = type => ({ type, children: [], parentElement: null })
	const remove = child => {
		const parent = child.parentElement
		if (parent) parent.children.splice(parent.children.indexOf(child), 1)
		child.parentElement = null
	}
	return Vue.createRenderer({
		createElement: node, createText: node, createComment: node,
		insert(child, parent, anchor) {
			remove(child)
			const index = anchor ? parent.children.indexOf(anchor) : -1
			parent.children.splice(index < 0 ? parent.children.length : index, 0, child)
			child.parentElement = parent
		},
		remove, patchProp() {}, setText() {}, setElementText() {}, setScopeId() {},
		parentNode: child => child.parentElement,
		nextSibling: child => child.parentElement?.children[child.parentElement.children.indexOf(child) + 1] || null
	})
}

test('cached home-page returns recreate the fog canvas and clean up the previous effect', async () => {
	let show, hide, starts = 0, disposals = 0, live = 0
	const declarations = ['homeActive', 'fogVisit'].map(name => home.match(new RegExp(`const ${name} = ref\\([^\\n]+`))[0]).join('\n')
	const hooks = home.match(/onShow\(\(\) => \{[\s\S]*?\n\}\)/)[0] + '\n' + home.match(/onHide\(\(\) => \{[^\n]+/)[0]
	const fogScript = effect.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[^\n]+/g, '')
	const Fog = {
		setup() {
			return vm.runInNewContext(fogScript + '\n;({root})', {
				ref: Vue.ref, onMounted: Vue.onMounted, onBeforeUnmount: Vue.onBeforeUnmount,
				createFogWindowEffect(host, layer) {
					assert.equal(layer.parentElement, host)
					starts++; live++
					return () => { disposals++; live-- }
				}
			})
		},
		render: compileRender(effect.match(/<template>([\s\S]*?)<\/template>/)[1])
	}
	const app = renderer().createApp({
		components: { FogWindowEffect: Fog },
		setup() {
			return vm.runInNewContext(declarations + '\n' + hooks + '\n;({homeActive,fogVisit})', {
				ref: Vue.ref, onShow: callback => { show = callback }, onHide: callback => { hide = callback },
				ensureUserLoaded() {}, ensureNotesLoaded() {}, ensureSocialLoaded() {}
			})
		},
		render: compileRender(home.match(/<fog-window-effect\b[^>]*\/>/)[0])
	})
	app.mount({ children: [] })
	assert.equal(live, 1)
	show(); await Vue.nextTick()
	assert.equal(starts, 2)
	for (let visit = 0; visit < 3; visit++) {
		hide(); await Vue.nextTick()
		assert.equal(live, 0, 'hiding home must release the old canvas and listeners')
		show(); await Vue.nextTick()
		assert.equal(live, 1, 'returning home must start a fresh effect')
		assert.equal(starts, visit + 3)
	}
	// A fast round trip can be batched into one Vue update; the visit key must still change.
	hide(); show(); await Vue.nextTick()
	assert.equal(starts, 6)
	assert.equal(live, 1)
	app.unmount()
	assert.equal(live, 0)
	assert.equal(disposals, starts)
})
