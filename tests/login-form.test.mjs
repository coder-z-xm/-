import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source = fs.readFileSync(new URL('../pages/login/login.vue', import.meta.url), 'utf8')
const submit = source.slice(source.indexOf('async function submitCloud()'), source.indexOf('function emailRequestKey()'))
function harness(mode = 'register', request = async () => {}) {
	const ref = value => ({ value }), calls = [], toasts = []
	const context = { cloudMode: ref(mode), name: ref('昵称'), account: ref('account'), password: ref('abc123'), passwordConfirmation: ref(''), recoveryEmail: ref('owner@example.com'), emailCode: ref('123456'), emailChallenge: ref('challenge'), busy: ref(false), uni: { showToast: value => toasts.push(value.title) }, cloudRegister: async value => { calls.push(['register', value]); await request() }, cloudLogin: async value => { calls.push(['login', value]); await request() }, cloudResetPassword: async value => { calls.push(['reset', value]); await request() }, syncNotesFromCloud: async () => {}, setTimeout() {}, goBack() {}, clearEmailChallenge() {} }
	vm.runInNewContext(submit + ';globalThis.submit=submitCloud', context)
	return { ...context, calls, toasts }
}
test('registration requires matching confirmation, while ordinary login needs only its password', async () => {
	const h = harness(); await h.submit(); assert.equal(h.calls.length, 0); assert.match(h.toasts.at(-1), /再次输入/)
	h.passwordConfirmation.value = 'wrong-password'; await h.submit(); assert.equal(h.calls.length, 0); assert.match(h.toasts.at(-1), /不一致/)
	h.passwordConfirmation.value = 'abc123'; await h.submit(); assert.equal(h.calls.length, 1); assert.equal(h.calls[0][0], 'register'); assert.equal(h.password.value, ''); assert.equal(h.passwordConfirmation.value, '')
	const login = harness('login'); await login.submit(); assert.equal(login.calls[0][0], 'login')
})
test('Enter and click use the same guarded submit path and cannot submit twice while awaiting the server', async () => {
	let resolve
	const h = harness('login', () => new Promise(done => { resolve = done }))
	const first = h.submit(); await h.submit(); assert.equal(h.calls.length, 1); resolve(); await first; assert.equal(h.busy.value, false)
	const inputs = [...source.matchAll(/<input\b[\s\S]*?\/>/g)].map(match => match[0])
	for (const model of ['account', 'password', 'passwordConfirmation']) assert.ok(inputs.some(input => input.includes(`v-model="${model}"`) && input.includes('@confirm="submitCloud"')))
})
test('reset requires both matching passwords and a mail challenge, then returns to login', async () => {
	const h = harness('reset'); await h.submit(); assert.equal(h.calls.length, 0)
	h.passwordConfirmation.value = h.password.value; h.emailChallenge.value = ''; await h.submit(); assert.equal(h.calls.length, 0)
	h.emailChallenge.value = 'challenge'; await h.submit(); assert.equal(h.calls[0][0], 'reset'); assert.equal(h.cloudMode.value, 'login'); assert.equal(h.password.value, '')
})
