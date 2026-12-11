import test from 'node:test'
import assert from 'node:assert/strict'
import { createHorizontalPager } from '../src/core/horizontalPager.js'
test('small trackpad deltas accumulate, inertia is locked, reverse direction works after release', () => {
	let time = 0, prevented = 0
	const turns = [], wheel = createHorizontalPager(step => turns.push(step), { now: () => time })
	const event = (deltaX, deltaY = 0, extra = {}) => ({ deltaX, deltaY, preventDefault() { prevented++ }, ...extra })
	for (let i = 0; i < 8; i++) { time += 15; wheel(event(8, 2)) }
	assert.deepEqual(turns, [1])
	for (let i = 0; i < 10; i++) { time += 15; wheel(event(15)) }
	assert.deepEqual(turns, [1])
	time += 750; wheel(event(-65, 5)); assert.deepEqual(turns, [1, -1])
	const before = prevented; wheel(event(3, 40)); assert.equal(prevented, before)
})
test('line-mode wheels and Shift+wheel work without trapping vertical scrolling', () => {
	const turns = [], wheel = createHorizontalPager(step => turns.push(step), { lockMs: 0 })
	wheel({ deltaX: 4, deltaY: 0, deltaMode: 1 })
	wheel({ deltaY: -65, shiftKey: true })
	wheel({ deltaX: 0, deltaY: 100 })
	assert.deepEqual(turns, [1, -1])
})
