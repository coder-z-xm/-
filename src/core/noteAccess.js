import { CloudError, cloudGetNote, readCloudSession } from './cloud.js'
import { getSharedNote } from './collabCloud.js'

const DENIED = new Set(['FORBIDDEN', 'NOT_FOUND', 'NOT_AVAILABLE'])

/** Granted private notes stay in the page's memory, outside the ordinary note cache. */
export function createNoteAccessReader({ getNote = cloudGetNote, getGrantedNote = getSharedNote, session = readCloudSession } = {}) {
	return async function readNoteAccess(id) {
		const before = session()
		const uid = before?.user?.uid || ''
		const token = before?.token || ''
		const guard = () => {
			const now = session()
			if ((now?.user?.uid || '') !== uid || (now?.token || '') !== token) throw new CloudError('SESSION_CHANGED', '账号已切换，请重新打开笔记')
		}
		try {
			const note = await getNote(id)
			guard()
			return { note, sharedFor: note?.sharedRead && uid && note.readerId === uid ? uid : '' }
		} catch (error) {
			guard()
			if (!uid || !token || !DENIED.has(error?.code)) throw error
			const note = await getGrantedNote({ noteId: id })
			guard()
			if (!note || note.id !== id) throw new CloudError('NOT_AVAILABLE', '这篇笔记未向当前账号开放')
			return { note, sharedFor: uid }
		}
	}
}
