export function bindEditorSaveShortcut(target, { isActive, save }) {
	const keydown=event=>{
		if(!isActive()||event.altKey||!(event.ctrlKey||event.metaKey)||String(event.key).toLowerCase()!=='s')return
		event.preventDefault()
		if(!event.repeat&&!event.isComposing)save()
	}
	target.addEventListener('keydown',keydown,true)
	return()=>target.removeEventListener('keydown',keydown,true)
}
