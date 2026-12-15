import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { cosmicBeamPath, openingSequence, lightJourneyState } from '../src/core/lightJourney.js'
import { openingBirth, openingMarks } from '../src/core/openingMark.js'
import { createLightJourney3D, fringeCameraDistance } from '../src/core/lightJourney3D.js'
import { cacheSolarSurface, paintEarthSurface, solarFragmentShader, solarVertexShader } from '../src/core/celestialSurfaces.js'
import { batchJourneyGeometry } from '../src/core/journeyBatching.js'
import { createJourneyTrack, journeyKeyword, journeyKeywordLayout } from '../src/core/journeyMotion.js'
import { sampleKeywordFragments } from '../src/core/journeyKeywordShards.js'
const library={window:{},console}
vm.runInNewContext(fs.readFileSync(new URL('../static/note-card-stack/three.global.js',import.meta.url),'utf8'),library)
const THREE={...library.window.THREE,WebGLRenderer:class{layers=[];depthClears=0;setPixelRatio(value){this.ratio=value}setSize(){}clearDepth(){this.depthClears++}render(scene,camera){this.layers.push(scene);scene.updateMatrixWorld(true);camera.updateMatrixWorld(true)}dispose(){this.disposed=true}forceContextLoss(){}}}
function stage(){return createLightJourney3D(THREE,{addEventListener(){},removeEventListener(){}},{width:1366,height:768,pixelRatio:2})}

test('the opening timeline follows solar flight, station, Earth, Michelson, fringes, then the existing identity animation',()=>{
	assert.deepEqual([.05,.25,.43,.57,.67,.78].map(p=>lightJourneyState(p).stage),[0,1,2,3,4,5])
	assert.equal(openingSequence(.70).markOpacity,0);assert.equal(openingSequence(.72).birth,0)
	assert.ok(openingSequence(.77).birth>0&&openingSequence(.77).birth<1)
	assert.equal(openingSequence(.82).legacyProgress,0);assert.equal(openingSequence(1).legacyProgress,1)
	assert.equal(openingSequence(0).blueOpacity,1);assert.equal(openingSequence(.95).blueOpacity,0)
	assert.deepEqual(lightJourneyState(.43),lightJourneyState(.43))
})
test('interference circles change from white to six colors and unfurl into the same six starting chevrons',()=>{
	const start=openingBirth(0),end=openingBirth(1),legacy=openingMarks(0)
	assert.ok(start.marks.every(mark=>mark.color==='rgb(255,255,255)'))
	assert.equal(new Set(openingBirth(.28).marks.map(mark=>mark.color)).size,6)
	for(let i=0;i<6;i++){assert.ok(Math.abs(end.marks[i].x-legacy[i].x)<1e-8);assert.ok(Math.abs(end.marks[i].y-legacy[i].y)<1e-8);assert.equal(end.marks[i].rotation%360,0)}
	assert.match(start.shape,/Z$/);assert.match(end.shape,/Z$/)
})
test('real perspective geometry has a pure black background, a cropped nearby Sun, a close station flyby and a long flight',()=>{
	const s=stage();s.update(0,1570)
	assert.equal(s.scene.background.getHexString(),'000000');assert.equal(s.scene.fog,null);assert.equal(s.renderer.toneMapping,THREE.NoToneMapping);assert.equal(s.renderer.ratio,1.5)
	const sunCenter=s.debug.sun.getWorldPosition(new THREE.Vector3()).project(s.camera)
	assert.ok(sunCenter.x<-.9&&sunCenter.y<-.9,'solar center stays outside the frame, showing a quarter sphere at the edge')
	assert.ok(s.camera.isPerspectiveCamera)
	s.update(.25,1570);assert.ok(s.camera.position.distanceTo(s.debug.station.position)<2000)
	const before=s.camera.position.z;s.update(.31,1570);assert.ok(s.camera.position.z<before&&s.camera.position.z<s.debug.station.position.z)
	s.update(.69,1570);assert.ok(s.camera.position.z<-44000,'the viewpoint travels far beyond the orbital station into the laboratory')
	assert.ok(s.debug.station.children.some(child=>child.position.z>200));assert.ok(s.debug.station.children.some(child=>child.position.z< -200))
	s.dispose();assert.equal(s.renderer.disposed,true)
})
test('real coastlines are mapped continuously across the dateline with black water, blue land and white coast outlines',()=>{
	const land=JSON.parse(fs.readFileSync(new URL('../src/data/earthLand.json',import.meta.url),'utf8')),colors=[],points=[]
	const context={set fillStyle(value){colors.push(value)},set strokeStyle(value){colors.push(value)},fillRect(){},beginPath(){},moveTo(x,y){points.push([x,y])},lineTo(x,y){points.push([x,y])},closePath(){},fill(){},stroke(){}}
	assert.ok(paintEarthSurface(context,land)>100);assert.ok(points.length>10000);assert.ok(points.every(point=>point.every(Number.isFinite)))
	assert.deepEqual(colors,['#000000','#0047FD','#ffffff'])
	const s=stage();assert.ok(s.debug.solarSurface.material.isShaderMaterial);assert.match(s.debug.solarSurface.material.fragmentShader,/cellHash/)
	s.update(.25,1570);assert.equal(s.debug.earth.visible,false);s.update(.4,1570);assert.equal(s.debug.earth.visible,true)
	s.dispose()
})

test('solar granulation is cached once and the lightweight animated surface restores the previous render target',()=>{
	const previous={name:'previous target'},targets=[],source=new THREE.ShaderMaterial({uniforms:{solarTime:{value:0}},vertexShader:solarVertexShader,fragmentShader:solarFragmentShader})
	let draws=0,temporaryGeometryDisposed=false
	const renderer={capabilities:{maxTextureSize:1024},getRenderTarget:()=>previous,setRenderTarget:target=>targets.push(target),render(scene){draws++;scene.children[0].geometry.addEventListener('dispose',()=>{temporaryGeometryDisposed=true})}}
	const cached=cacheSolarSurface(THREE,renderer,source)
	assert.equal(draws,1);assert.equal(cached.target.width,1024);assert.equal(cached.target.height,512)
	assert.equal(targets[0],cached.target);assert.equal(targets.at(-1),previous);assert.equal(temporaryGeometryDisposed,true)
	assert.equal(cached.material.uniforms.solarAtlas.value,cached.target.texture);assert.equal(cached.material.uniforms.solarTime,source.uniforms.solarTime)
	assert.doesNotMatch(cached.material.fragmentShader,/cellHash|for\s*\(/,'the on-screen Sun no longer runs a per-pixel cellular neighbourhood loop')
	assert.match(cached.material.fragmentShader,/solarTime/,'the cached surface still advects during the flight')
	cached.target.dispose();cached.material.dispose();source.dispose()
})
test('the two perpendicular Michelson arms return to the splitter and interfere at a screen aligned with the existing icon',()=>{
	const s=stage(),data=s.debug.beamData
	const armA=new THREE.Vector3(...data.horizontal[1]).sub(new THREE.Vector3(...data.horizontal[0])),armB=new THREE.Vector3(...data.vertical[1]).sub(new THREE.Vector3(...data.vertical[0]))
	assert.equal(armA.dot(armB),0)
	assert.equal(data.horizontalReturn[1][0],0);assert.equal(data.verticalReturn[1][2],0);assert.equal(data.combined[1][2],225)
	s.update(.56,1570);const incomplete=s.debug.beams.horizontal.object.geometry.getAttribute('position').getX(1);assert.ok(incomplete>0&&incomplete<300)
	s.update(.72,1570)
	const projected=new THREE.Vector3(78,40,-44770).project(s.camera),pixelRadius=projected.x*1366/2
	assert.ok(Math.abs(pixelRadius-78*1570/480)<.001,'3D outer fringe and 2D identity ring have the same projected radius')
	assert.ok(fringeCameraDistance(768,1570)>0)
	s.dispose()
})

test('camera waypoints keep continuous nonzero velocity instead of easing to a halt at each one',()=>{
	const s=stage(),step=.000001
	for(const [time]of s.debug.cameraFrames.slice(1)){
		s.update(time-step,1570);const before=s.camera.position.clone()
		s.update(time,1570);const middle=s.camera.position.clone()
		s.update(time+step,1570);const after=s.camera.position.clone()
		const incoming=middle.clone().sub(before).divideScalar(step),outgoing=after.clone().sub(middle).divideScalar(step)
		assert.ok(incoming.length()>1000,'the camera keeps travelling at intermediate waypoints')
		assert.ok(incoming.distanceTo(outgoing)/Math.max(incoming.length(),outgoing.length())<.005,'velocity is continuous on both sides of the waypoint')
	}
	s.dispose()
	const track=createJourneyTrack([[0,[0,1]],[.3,[2,2]],[.7,[5,4]],[1,[8,5]]])
	for(let p=0;p<=1;p+=.01){const [x,y]=track.sample(p);assert.ok(x>=0&&x<=8&&y>=1&&y<=5)}
})

test('large keyword introductions track real 3D illustrations in a foreground layer across screen sizes',()=>{
	for(const [width,height]of[[1366,768],[390,844]]){
		const s=createLightJourney3D(THREE,{addEventListener(){},removeEventListener(){}},{width,height})
		for(const [index,p]of[.08,.25,.42,.58].entries()){
			const presentation=s.update(p,1570,p*7),model=s.debug.products.models[index]
			assert.equal(presentation.index,index);assert.ok(presentation.opacity>.5)
			assert.ok(presentation.x>=width*.18&&presentation.x<=width*.72);assert.ok(presentation.y>=height*.12&&presentation.y<=height*.50)
			assert.equal(s.debug.products.root.parent,s.debug.productScene)
			assert.equal(s.renderer.layers.at(-1),s.debug.productScene);assert.ok(s.renderer.depthClears>0,'the main planets cannot occlude the product illustration')
			const size=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());assert.ok(size.x>0&&size.y>0&&size.z>0,'illustrations have depth rather than flat image planes')
		}
		for(let p=.01;p<.65;p+=.01){
			const label=s.update(p,1200,p*7);if(label.opacity<.2)continue
			const bounds=new THREE.Box3().setFromObject(s.debug.products.models[label.index]);let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
			for(const x of[bounds.min.x,bounds.max.x])for(const y of[bounds.min.y,bounds.max.y])for(const z of[bounds.min.z,bounds.max.z]){
				const projected=new THREE.Vector3(x,y,z).project(s.camera),screenX=(projected.x+1)*width/2,screenY=(1-projected.y)*height/2
				assert.ok(screenX>=0&&screenX<=width&&screenY>=0&&screenY<=height,'the following illustration stays inside the viewport throughout the shot')
				left=Math.min(left,screenX)
				right=Math.max(right,screenX)
				top=Math.min(top,screenY);bottom=Math.max(bottom,screenY)
			}
			assert.ok(right<=width*.65,'the illustration stays in the left portion with generous space from the right edge')
			const font=width<=600?Math.max(36,Math.min(52,width*.1)):Math.max(58,Math.min(112,width*.06)),wordWidth=font*label.word.length
			assert.ok(label.x-wordWidth*.6>=0&&label.x+wordWidth*.4<=width,'the moving keyword stays inside the viewport')
			assert.ok(label.x+wordWidth*.4<=width*.55,'the complete keyword stays in the left portion with its illustration')
			assert.ok(label.x+wordWidth*.4<left||label.x-wordWidth*.6>right||label.y+font*.54<top||label.y-font*.54>bottom,'the moving keyword and its illustration occupy separate areas')
		}
		s.dispose()
	}
	assert.deepEqual([.08,.25,.42,.58].map(p=>journeyKeyword(p).word),['思维导图','代码分割','公式实验','笔记分享'])
	assert.equal(journeyKeyword(.08,.1).opacity,journeyKeyword(.08,.3).opacity,'holding the same animation phase never introduces periodic flashing')
})

test('keywords draw their outline, fill with one color, then break into fragments without blinking',()=>{
	const at=phase=>journeyKeyword(.17*phase)
	const entry=at(.1),filling=at(.26),hold=at(.45),breaking=at(.72),scatter=at(.93)
	assert.equal(entry.stage,'outline');assert.equal(entry.fill,0);assert.equal(entry.blur,0)
	assert.equal(filling.stage,'fill');assert.ok(filling.fill>0&&filling.fill<1)
	assert.equal(hold.stage,'hold');assert.equal(hold.blur,0);assert.equal(hold.opacity,1);assert.equal(hold.breakup,0)
	assert.equal(hold.fill,1)
	assert.ok([entry,filling,hold,breaking,scatter].every(value=>value.color===entry.color),'all letters and all phases of the same keyword retain one color')
	assert.equal(new Set([.08,.25,.42,.58].map(p=>journeyKeyword(p).color)).size,4,'each keyword has its own color')
	assert.equal(breaking.stage,'break');assert.ok(breaking.breakup>0&&breaking.breakup<1)
	assert.equal(scatter.stage,'scatter');assert.equal(scatter.textOpacity,0);assert.ok(scatter.fragmentOpacity>0)
	const early=journeyKeywordLayout(at(.2),1366,768),late=journeyKeywordLayout(at(.8),1366,768)
	assert.ok(Math.hypot(early.x-late.x,early.y-late.y)>40,'keyword position travels during its own shot')
	const next=journeyKeywordLayout(journeyKeyword(.2),1366,768)
	assert.ok(Math.hypot(next.x-early.x,next.y-early.y)>80,'successive keywords use different areas of the frame')
})

test('fragment sampling follows the actual glyph mask and preserves its color and sweep order',()=>{
	const width=16,height=8,data=new Uint8ClampedArray(width*height*4)
	for(const [x,y,color]of[[2,2,[20,220,250]],[10,2,[230,30,210]],[14,6,[120,40,250]]]){const offset=(y*width+x)*4;data.set([...color,255],offset)}
	const sample=sampleKeywordFragments(data,width,height,{size:8,pad:0,pitch:4,inkWidth:16})
	assert.equal(sample.count,3);assert.equal(sample.origins.length,9);assert.equal(sample.colors.length,9);assert.equal(sample.seeds.length,12)
	assert.ok(sample.delays[0]<sample.delays[1]&&sample.delays[1]<sample.delays[2])
	assert.deepEqual(sample.colors.slice(0,3),[20/255,220/255,250/255])
	assert.deepEqual(sampleKeywordFragments(data,width,height,{size:8,pad:0,pitch:4,inkWidth:16}),sample)
})
test('solar ejection expands in depth, light is a continuous tube, and the bench and detector are engineered grid and square assemblies',()=>{
	const s=stage();s.update(0,1570);const before=s.debug.cme.scale.x
	s.update(.13,1570);assert.ok(s.debug.cme.scale.x>before)
	let cmeVertices=0;s.debug.cme.traverse(object=>{if(object.isLine)cmeVertices+=object.geometry.getAttribute('position').count})
	assert.ok(cmeVertices>=16*80);assert.ok(s.debug.lightRibbon.geometry.isBufferGeometry)
	assert.equal(s.debug.lightRibbon.geometry.type,'TubeGeometry');assert.ok(s.debug.lightRibbon.geometry.drawRange.count>0)
	assert.ok(s.debug.benchGrid.isLineSegments);assert.equal(s.debug.detector.geometry.type,'ExtrudeGeometry')
	let stationVertices=0;s.debug.station.traverse(object=>{stationVertices+=object.geometry?.getAttribute('position')?.count||0})
	assert.ok(stationVertices>10000,'merged station geometry retains its modules, collars, radiators and service equipment')
	assert.equal(s.debug.station.children.filter(object=>typeof object.userData.basePitch==='number').length,8,'all eight articulated panel groups remain independent')
	for(const progress of[.1,.18,.25,.3,.43]){
		s.update(progress,1570);const geometry=s.debug.lightRibbon.geometry
		if(geometry.drawRange.count){const first=geometry.index.getX(geometry.drawRange.start),point=new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('position'),first);assert.ok(point.distanceTo(s.camera.position)>295,'the solid light beam cannot intersect the near camera and cover the viewport in white')}
	}
	s.dispose()
})

test('static batching preserves world positions, closed wire loops and independent moving assemblies',()=>{
	const root=new THREE.Group(),geometry=new THREE.BoxGeometry(2,2,2),material=new THREE.MeshBasicMaterial({color:0x000000})
	root.position.set(10,20,30);root.rotation.y=.2
	const a=new THREE.Mesh(geometry,material),b=new THREE.Mesh(geometry,material);a.position.x=-5;b.position.x=5;root.add(a,b)
	const outline=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(1,1,0)]),new THREE.LineBasicMaterial({color:0x0047fd}));a.add(outline)
	const moving=new THREE.Group();moving.position.z=5;moving.add(new THREE.Mesh(geometry,material));root.add(moving)
	const wireMaterial=new THREE.LineBasicMaterial({color:0xffffff})
	for(const x of[-3,3]){const loop=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x,0,0),new THREE.Vector3(x+1,0,0),new THREE.Vector3(x,1,0)]),wireMaterial);root.add(loop)}
	root.updateMatrixWorld(true);const original=outline.getWorldPosition(new THREE.Vector3())
	let disposedGeometry=0,disposedMaterial=0;geometry.addEventListener('dispose',()=>disposedGeometry++);material.addEventListener('dispose',()=>disposedMaterial++)
	batchJourneyGeometry(THREE,root,new Set([moving]));root.updateMatrixWorld(true)
	assert.ok(outline.getWorldPosition(new THREE.Vector3()).distanceTo(original)<1e-6,'an unmerged child of a batched mesh remains visible at the same world position')
	assert.equal(moving.parent,root);assert.equal(moving.children[0].geometry,geometry);assert.equal(disposedGeometry,0);assert.equal(disposedMaterial,0)
	const mesh=root.children.find(object=>object.isMesh),wire=root.children.find(object=>object.isLineSegments)
	mesh.geometry.computeBoundingBox();assert.ok(Math.abs(mesh.geometry.boundingBox.min.x+6)<1e-6);assert.ok(Math.abs(mesh.geometry.boundingBox.max.x-6)<1e-6)
	assert.equal(wire.geometry.getAttribute('position').count,12,'both final-to-first loop edges are retained')
})
test('a straight beam lands in Asia and ambient motion continues while camera progress is held',()=>{
	const s=stage(),path=s.debug.lightRibbon.geometry.parameters.path
	assert.ok(path.isLineCurve3);assert.ok(path.getPoint(1).distanceTo(s.debug.asiaLanding)<1e-8)
	const start=path.getPoint(0),end=path.getPoint(1),direction=end.clone().sub(start).normalize()
	for(const t of[.1,.25,.5,.75,.9])assert.ok(path.getPoint(t).sub(start).cross(direction).length()<1e-8,'the entire flight stays on one straight optical axis')
	assert.match(cosmicBeamPath,/^M[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+$/,'the WebGL fallback also draws a straight beam')
	const local=s.debug.asiaLanding.clone().sub(s.debug.earth.position).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(.18,-1.8,-.15)).invert()).normalize()
	assert.ok(Math.abs(Math.asin(local.y)*180/Math.PI-35)<1e-6);assert.ok(Math.abs(Math.atan2(local.x,local.z)*180/Math.PI-105)<1e-6)
	s.update(.25,1570,0);const angle=s.debug.station.rotation.y;s.update(.25,1570,3);assert.notEqual(s.debug.station.rotation.y,angle)
	assert.equal(s.debug.solarSurface.material.uniforms.solarTime.value,3);assert.equal(s.debug.solarSurface.material.uniforms.solarAccent.value.getHexString(),'000000')
	const blue=[];s.debug.hardware.traverse(object=>{if(object.material?.color?.getHexString()==='0047fd')blue.push(object)})
	assert.deepEqual(blue,[s.debug.screenFace])
	s.update(.59,1570,0);const a=s.debug.beams.incident.pulses[0].geometry.getAttribute('position').getX(0)
	s.update(.59,1570,1);assert.notEqual(s.debug.beams.incident.pulses[0].geometry.getAttribute('position').getX(0),a)
	s.dispose()
})
