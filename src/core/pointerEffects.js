import { reactive, ref } from 'vue'
import { createPointerRenderer, normalizePointerMode, POINTER_MODES } from './pointerEffectRenderer.js'

const STORAGE_KEY = 'zhixu-pointer-effect:v1'
export const pointerEffectMode = ref('none')
export const pointerEffectState = reactive({ active: false, reason: '', storageWarning: '' })
export const POINTER_EFFECT_LABELS = { none: '无', ripple: '水波荡漾', trail: '流动尾迹' }
let renderer = null
let initialized = false

export function initPointerEffects() {
	if (initialized) return
	initialized = true
	try { pointerEffectMode.value = normalizePointerMode(uni.getStorageSync(STORAGE_KEY)) } catch { /* 默认关闭 */ }
	// #ifdef H5
	if (typeof window !== 'undefined' && typeof document !== 'undefined') {
		try {
			renderer = createPointerRenderer({ win: window, doc: document, onState: state => Object.assign(pointerEffectState, state) })
			renderer.setMode(pointerEffectMode.value)
		} catch { pointerEffectState.reason = '当前环境无法绘制鼠标特效' }
	}
	// #endif
}

export function setPointerEffectMode(value) {
	initPointerEffects()
	pointerEffectMode.value = normalizePointerMode(value)
	renderer?.setMode(pointerEffectMode.value)
	try {
		uni.setStorageSync(STORAGE_KEY, pointerEffectMode.value)
		pointerEffectState.storageWarning = ''
	} catch { pointerEffectState.storageWarning = '本机存储不可用，本次选择无法保存' }
}

export function cyclePointerEffect() {
	setPointerEffectMode(POINTER_MODES[(POINTER_MODES.indexOf(pointerEffectMode.value) + 1) % POINTER_MODES.length])
}
export function pausePointerEffects() { renderer?.pause() }
export function resumePointerEffects() { initPointerEffects(); renderer?.resume() }
export function destroyPointerEffects() {
	renderer?.destroy()
	renderer = null
	initialized = false
	pointerEffectState.active = false
}

// #ifdef H5
if (import.meta.hot) import.meta.hot.dispose(destroyPointerEffects)
// #endif
