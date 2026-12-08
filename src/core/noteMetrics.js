const PREFIX = 'zhixu:note-metrics:v1:'
const WINDOW = 30 * 60 * 1000
const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0
const normalize = value => ({ views: count(value?.views), downloads: count(value?.downloads) })
export function createNoteMetrics({ identity = () => 'guest', storage = () => null, request, now = Date.now, randomId = () => globalThis.crypto?.randomUUID?.() || 'event_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2) } = {}) {
	const contexts = new Map()
	function context() {
		const scope = identity()
		if (!contexts.has(scope)) {
			let value = null
			try { value = JSON.parse(storage()?.getItem(PREFIX + scope) || 'null') } catch { /* Memory fallback. */ }
			const state = { counts: Object.create(null), buckets: Object.create(null), pending: [], visitor: randomId(), remote: Object.create(null), running: null, durable: true }
			if (value && typeof value === 'object') {
				if (typeof value.visitor === 'string' && /^[A-Za-z0-9_-]{16,60}$/.test(value.visitor)) state.visitor = value.visitor
				for (const [id, count] of Object.entries(value.counts || {})) if (/^[A-Za-z0-9_-]{1,80}$/.test(id)) state.counts[id] = normalize(count)
				for (const [id, bucket] of Object.entries(value.buckets || {})) if (/^[A-Za-z0-9_-]{1,80}$/.test(id) && Number.isFinite(bucket)) state.buckets[id] = bucket
				if (Array.isArray(value.pending)) state.pending = value.pending.filter(event => event && /^[A-Za-z0-9_-]{6,64}$/.test(event.targetId) && ['view', 'download'].includes(event.kind) && /^[A-Za-z0-9_-]{16,100}$/.test(event.eventId))
			}
			contexts.set(scope, state)
		}
		return { scope, state: contexts.get(scope) }
	}
	function persist({ scope, state }) {
		try {
			const target = storage()
			if (!target) throw new Error('Storage unavailable')
			const snapshot = JSON.stringify({ counts: state.counts, buckets: state.buckets, pending: state.pending, visitor: state.visitor })
			target.setItem(PREFIX + scope, snapshot)
			state.durable = target.getItem(PREFIX + scope) === snapshot
		} catch { state.durable = false }
	}
	const cloudNote = note => note?.ownerId && !['local', 'demo-other'].includes(note.ownerId) && /^[A-Za-z0-9_-]{6,64}$/.test(note.id)
	function snapshot(note, selected = context()) {
		const { state } = selected
		const pending = state.pending.filter(event => event.targetId === note.id).length
		return { ...normalize(state.remote[note.id] || state.counts[note.id]), source: state.remote[note.id] ? 'cloud' : 'local', pending, durable: state.durable || Boolean(state.remote[note.id] && !pending), limited: Boolean(state.limited) }
	}
	function flush(selected) {
		const { state, scope } = selected
		if (state.running) return state.running
		state.running = (async () => {
			let processed = 0
			while (state.pending.length && processed++ < 100) {
				const event = state.pending[0]
				if (identity() !== scope) break
				try {
					const result = await request('recordMetric', event)
					if (identity() !== scope) break
					if (result.targetId !== event.targetId || !result.metrics) throw new Error('Invalid metrics')
					state.remote[event.targetId] = normalize(result.metrics)
					state.pending = state.pending.filter(item => item.eventId !== event.eventId || item.targetId !== event.targetId || item.kind !== event.kind)
					persist(selected)
				} catch { break }
			}
		})().finally(() => { state.running = null })
		return state.running
	}
	async function record(note, kind) {
		if (!note?.id || !['view', 'download'].includes(kind)) throw new Error('统计参数无效')
		const selected = context(), { state } = selected, bucket = Math.floor(now() / WINDOW)
		if (kind !== 'view' || state.buckets[note.id] !== bucket) {
			if (cloudNote(note) && state.pending.length >= 100) {
				await flush(selected)
				if (identity() !== selected.scope) return null
				if (state.pending.length >= 100) { state.limited = true; return snapshot(note, selected) }
			}
			state.limited = false
			const count = normalize(state.counts[note.id]); count[kind === 'view' ? 'views' : 'downloads']++
			state.counts[note.id] = count
			if (kind === 'view') state.buckets[note.id] = bucket
			if (cloudNote(note)) state.pending.push({ targetId: note.id, kind, eventId: kind === 'view' ? `${state.visitor}_${bucket}` : randomId() })
			persist(selected)
		}
		if (cloudNote(note)) await flush(selected)
		return identity() === selected.scope ? snapshot(note, selected) : null
	}
	async function refresh(note) {
		const selected = context()
		if (cloudNote(note)) {
			await flush(selected)
			if (identity() !== selected.scope) return null
			try {
				const result = await request('metricCounts', { targetId: note.id })
				if (identity() !== selected.scope) return null
				if (result.targetId === note.id && result.metrics) selected.state.remote[note.id] = normalize(result.metrics)
			} catch { /* Honest local-only figures until the service is ready. */ }
		}
		return snapshot(note, selected)
	}
	return { record, refresh, snapshot, flush: () => flush(context()) }
}
