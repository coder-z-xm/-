import { createNoteMetrics } from './noteMetrics.js'
import { user } from './userStore.js'
import { requestSocialCloud } from './socialCloud.js'
export const noteMetrics = createNoteMetrics({
	identity: () => user.loggedIn && user.id ? (user.cloud ? 'cloud:' : 'local:') + user.id : 'guest',
	storage: () => typeof localStorage === 'undefined' ? null : localStorage,
	request: requestSocialCloud
})
if (typeof window !== 'undefined') window.addEventListener('online', () => { noteMetrics.flush().catch(() => {}) })
