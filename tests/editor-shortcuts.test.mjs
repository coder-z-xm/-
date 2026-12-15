import test from 'node:test'
import assert from 'node:assert/strict'
import { bindEditorSaveShortcut } from '../src/core/editorShortcuts.js'
test('Ctrl/Cmd+S saves only the active editor, suppresses browser Save and cleans up on disposal',()=>{
	let listener,active=true,saved=0,removed=false
	const stop=bindEditorSaveShortcut({addEventListener(name,fn,capture){assert.equal(capture,true);listener=fn},removeEventListener(){removed=true}},{isActive:()=>active,save:()=>saved++})
	const press=options=>{let prevented=false;listener({key:'s',ctrlKey:true,preventDefault(){prevented=true},...options});return prevented}
	assert.equal(press({}),true);assert.equal(saved,1)
	assert.equal(press({key:'S',ctrlKey:false,metaKey:true}),true);assert.equal(saved,2)
	assert.equal(press({repeat:true}),true);assert.equal(press({isComposing:true}),true);assert.equal(saved,2)
	assert.equal(press({key:'z'}),false);assert.equal(press({altKey:true}),false)
	active=false;assert.equal(press({}),false);assert.equal(saved,2)
	stop();assert.equal(removed,true)
})
