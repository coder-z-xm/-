import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const source = fs.readFileSync(new URL('../src/core/attachmentLinks.js', import.meta.url), 'utf8')
const { linkCloudAttachment, unlinkCloudAttachment } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

test('cloud attachment mapping preserves local bytes and separates local and remote IDs', () => {
	const files = [{ id: 'local_1', dataUrl: 'data:application/pdf;base64,JVBERg==', size: 4 }, { id: 'local_2', cloudId: 'remote_2' }]
	const linked = linkCloudAttachment(files, 'local_1', { id: 'remote_1', dataUrl: 'untrusted', size: 99 })
	assert.deepEqual(linked[0], { ...files[0], cloudId: 'remote_1' })
	assert.equal(files[0].cloudId, undefined)
	assert.deepEqual(unlinkCloudAttachment(linked, 'remote_1'), files)
	assert.equal(linked[1].cloudId, 'remote_2')
})

test('invalid remote ID is rejected before local metadata can be changed', () => {
	assert.throws(() => linkCloudAttachment([{ id: 'local_1' }], 'local_1', { id: 'cloud://path/file.pdf' }), /标识/)
})
