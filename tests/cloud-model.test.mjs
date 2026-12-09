import test from 'node:test'
import assert from 'node:assert/strict'
import { CLOUD_LIMITS, validateCloudNote } from '../src/core/cloudModel.js'

const note = content => ({ title: '测试', content, summary: '', category: '未分类', tags: [] })

test('cloud note content limit accepts long notes up to 100000 characters', () => {
	assert.equal(CLOUD_LIMITS.content, 100000)
	assert.equal(validateCloudNote(note('甲'.repeat(20001))).ok, true)
	assert.equal(validateCloudNote(note('甲'.repeat(100000))).ok, true)
	const over = validateCloudNote(note('甲'.repeat(100001)))
	assert.equal(over.ok, false)
	assert.match(over.message, /100000/)
	assert.match(over.message, /保留在本机/)
})
