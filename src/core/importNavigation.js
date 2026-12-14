// Tab pages cannot receive query parameters. Carry the one-shot import intent
// through the shared module without opening a file picker outside a user click.
let pending = false

export function requestBatchImport() { pending = true }
export function consumeBatchImport() {
	const requested = pending
	pending = false
	return requested
}
