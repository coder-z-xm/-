import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { notes as demoNotes } from '../src/data/demo.js'
import { starterNote } from '../src/data/starterNote.js'

function harness(database = new Map(), storage = new Map()) {
	const source = fs.readFileSync(new URL('../src/core/notesStore.js', import.meta.url), 'utf8')
		.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace(/^export /gm, '')
	const context = {
		console, structuredClone, setTimeout, demoNotes, user: { cloud: false, loggedIn: false },
		reactive: value => value, watchEffect() {}, ensureUserLoaded() {},
		getAllNotes: async () => [...database.values()].map(note => structuredClone(note)),
		putNote: async note => { database.set(note.id, structuredClone(note)); return structuredClone(note) },
		readAllDrafts: () => [], isFallbackMode: () => false, normalizeFormulaCards: cards => cards || [],
		normalizeTitle: title => String(title || '').trim(), summaryFromContent: content => String(content).slice(0, 80),
		hasCloudSession: () => false, syncAdapter: { mode: 'local' }, registerSyncHandlers() {},
		localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) }
	}
	const api = vm.runInNewContext(source + '\n;({ensureNotesLoaded,notes,storeState})', context)
	return { ...api, database, storage }
}

test('first use seeds an editable private guide with complete formatting examples', async () => {
	const h = harness(); await h.ensureNotesLoaded()
	const guide = h.notes.find(note => note.title === starterNote.title)
	assert.ok(guide)
	assert.equal(guide.ownerId, 'local'); assert.equal(guide.published, false)
	assert.equal(guide.content, starterNote.content)
	assert.ok(guide.tags.includes('入门'))
	assert.match(guide.content, /## 2\. 试试排版/)
	assert.match(guide.content, /\$a\^2\+b\^2=c\^2\$/)
	assert.equal(h.notes[0].id, guide.id, 'the guide is the first default note')
	const restarted = harness(h.database, h.storage); await restarted.ensureNotesLoaded()
	assert.equal(restarted.notes.filter(note => note.title === starterNote.title).length, 1)
})

test('existing notes are not replaced and deleting the guide does not seed it again', async () => {
	const original = { id: 'my_note', ownerId: 'local', title: '自己的内容', content: '原样保留', updatedAt: 1 }
	const old = harness(new Map([[original.id, original]])); await old.ensureNotesLoaded()
	assert.equal(old.notes.length, 1); assert.equal(old.notes[0].content, original.content)
	const first = harness(); await first.ensureNotesLoaded()
	const guideId = first.notes.find(note => note.title === starterNote.title).id
	first.database.delete(guideId)
	const afterDelete = harness(first.database, first.storage); await afterDelete.ensureNotesLoaded()
	assert.equal(afterDelete.notes.some(note => note.id === guideId), false)
	first.database.clear()
	const emptied = harness(first.database, first.storage); await emptied.ensureNotesLoaded()
	assert.equal(emptied.notes.length, 0); assert.match(emptied.storeState.warning, /没有找到/)
})
