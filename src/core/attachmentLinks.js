export function linkCloudAttachment(files, localId, remote) {
	if (typeof localId !== 'string' || typeof remote?.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(remote.id)) throw new Error('附件标识无效')
	return (Array.isArray(files) ? files : []).map(file => file.id === localId ? { ...file, cloudId: remote.id } : { ...file })
}

export function unlinkCloudAttachment(files, cloudId) {
	return (Array.isArray(files) ? files : []).map(file => {
		if (file.cloudId !== cloudId) return { ...file }
		const { cloudId: ignored, ...local } = file
		return local
	})
}
