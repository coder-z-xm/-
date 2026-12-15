import { journeyGate, lightJourneyState } from './lightJourney.js'
import { cacheSolarSurface, paintEarthSurface, solarFragmentShader, solarVertexShader } from './celestialSurfaces.js'
import { batchJourneyGeometry } from './journeyBatching.js'
import { createJourneyTrack } from './journeyMotion.js'
import { createJourneyProducts } from './journeyProducts3D.js'
import { createJourneyKeywordShards } from './journeyKeywordShards.js'

let library
export function loadJourneyThree() {
	if(window.THREE)return Promise.resolve(window.THREE)
	if(library)return library
	library=new Promise((resolve,reject)=>{
		const script=document.createElement('script'),timer=setTimeout(()=>done(new Error('Three.js load timeout')),12000)
		function done(error){clearTimeout(timer);script.onload=script.onerror=null;error?reject(error):resolve(window.THREE)}
		script.src=new URL('static/note-card-stack/three.global.js',document.baseURI).href
		script.onload=()=>done(window.THREE?null:new Error('Three.js unavailable'));script.onerror=()=>done(new Error('Three.js load failed'))
		document.head.appendChild(script)
	}).catch(error=>{library=null;throw error})
	return library
}
export function fringeCameraDistance(height,iconWidth,fov=44){return height*480/(2*Math.tan(fov*Math.PI/360)*iconWidth)}

/** Local procedural geometry. No remote models, lighting gradients, fog or postprocessing. */
export function createLightJourney3D(THREE,canvas,{width=1600,height=900,pixelRatio=1,landData=null,onContextLost=()=>{}}={}){
	const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(44,width/height,1,90000)
	scene.background=new THREE.Color('#000000')
	const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
	renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;renderer.setPixelRatio(Math.min(pixelRatio,1.5));renderer.setSize(width,height,false)
	const space=new THREE.Group(),lab=new THREE.Group(),hardware=new THREE.Group(),fringes=new THREE.Group()
	scene.add(space,lab);lab.position.z=-45000;lab.add(hardware,fringes)
	let disposed=false,lastProgress=0,lastIcon=1200,lastTime=0,solarBake=null
	const motionKnobs=[],motionPanels=[]
	const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
	function line(parent,points,{opacity=1,color=0xffffff,closed=false}={}){
		const geometry=new THREE.BufferGeometry().setFromPoints(points.map(p=>Array.isArray(p)?v(...p):p))
		const material=new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false})
		material.userData.baseOpacity=opacity
		const object=closed?new THREE.LineLoop(geometry,material):new THREE.Line(geometry,material);parent.add(object);return object
	}
	function solid(parent,geometry,color=0x0047fd,edges=true){
		color=color===0x0047fd?0x000000:color===0x000000?0x0047fd:color
		const material=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2})
		material.userData.baseOpacity=1
		const mesh=new THREE.Mesh(geometry,material);parent.add(mesh)
		if(edges){const outline=new THREE.LineSegments(new THREE.EdgesGeometry(geometry,18),new THREE.LineBasicMaterial({color:0xffffff}));outline.material.userData.baseOpacity=1;mesh.add(outline)}
		return mesh
	}
	function box(parent,w,h,d,x=0,y=0,z=0,color=0x0047fd){const mesh=solid(parent,new THREE.BoxGeometry(w,h,d),color);mesh.position.set(x,y,z);return mesh}
	function circle(parent,r,x=0,y=0,z=0,opacity=1){return line(parent,Array.from({length:128},(_,i)=>{const a=i/128*Math.PI*2;return[x+r*Math.cos(a),y+r*Math.sin(a),z]}),{opacity,closed:true})}
	function knob(parent,x,y,z,r=10,axis='z'){
		const group=new THREE.Group();parent.add(group);group.position.set(x,y,z)
		const body=solid(group,new THREE.CylinderGeometry(r,r,14,24),0x000000);body.rotation.x=Math.PI/2
		const ribs=[];for(let i=0;i<24;i++){const a=i/24*Math.PI*2;ribs.push(r*Math.cos(a),r*Math.sin(a),-7,r*Math.cos(a),r*Math.sin(a),7)}
		const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(ribs,3));const wire=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0xffffff}));wire.material.userData.baseOpacity=1;group.add(wire)
		if(axis==='x')group.rotation.y=Math.PI/2
		line(group,[[-r*.45,0,8],[r*.45,0,8]])
		motionKnobs.push(group)
		return group
	}
	function screw(parent,x,y,z,axis='z'){return knob(parent,x,y,z,3.1,axis)}
	function chamferedPanel(parent,w,h,depth,x,y,z){
		const c=10,shape=new THREE.Shape(),points=[[-w/2+c,-h/2],[w/2-c,-h/2],[w/2,-h/2+c],[w/2,h/2-c],[w/2-c,h/2],[-w/2+c,h/2],[-w/2,h/2-c],[-w/2,-h/2+c]]
		shape.moveTo(...points[0]);for(const p of points.slice(1))shape.lineTo(...p);shape.closePath()
		const mesh=solid(parent,new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelThickness:1.2,bevelSize:1.2,bevelSegments:1,steps:1}),0x000000);mesh.position.set(x,y,z);return mesh
	}
	function globe(parent,r,meridians=24,parallels=12){
		const surface=solid(parent,new THREE.SphereGeometry(r,96,64),0x0047fd,false)
		for(let i=0;i<meridians;i++){const lon=i/meridians*Math.PI*2;line(parent,Array.from({length:97},(_,k)=>{const lat=k/96*Math.PI-Math.PI/2;return[r*Math.cos(lat)*Math.cos(lon),r*Math.sin(lat),r*Math.cos(lat)*Math.sin(lon)]}),{opacity:.72})}
		for(let i=1;i<parallels;i++){const lat=i/parallels*Math.PI-Math.PI/2;line(parent,Array.from({length:128},(_,k)=>{const a=k/128*Math.PI*2;return[r*Math.cos(lat)*Math.cos(a),r*Math.sin(lat),r*Math.cos(lat)*Math.sin(a)]}),{opacity:.62,closed:true})}
		return surface
	}
	function opacity(group,value){if(group.userData.opacityValue===value)return;group.userData.opacityValue=value;group.visible=value>.001;group.traverse(object=>{if(!object.material)return;for(const material of(Array.isArray(object.material)?object.material:[object.material])){material.transparent=value<.999||(material.userData.baseOpacity??1)<1;material.opacity=(material.userData.baseOpacity??1)*value;material.depthWrite=!material.transparent}})}

	// Only the upper-right quarter of this near-field sphere is framed by the camera.
	const sun=new THREE.Group();space.add(sun);const solarSurface=globe(sun,2600,32,18)
	for(const child of sun.children)if(child.isLine){child.material.userData.baseOpacity*=.12;child.material.opacity*=.12}
	solarSurface.material.dispose();solarSurface.material=new THREE.ShaderMaterial({uniforms:{solarBase:{value:new THREE.Color(0x000000)},solarAccent:{value:new THREE.Color(0x000000)},flareOrange:{value:new THREE.Color(0xff8c24)},flareRed:{value:new THREE.Color(0xff3b30)},solarTime:{value:0}},vertexShader:solarVertexShader,fragmentShader:solarFragmentShader,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2})
	solarSurface.material.userData.baseOpacity=1
	const solarPositions=solarSurface.geometry.getAttribute('position');for(let i=0;i<solarPositions.count;i++){const point=v().fromBufferAttribute(solarPositions,i),scale=1+.0018*Math.sin(point.x/70)*Math.cos(point.y/61);point.multiplyScalar(scale);solarPositions.setXYZ(i,point.x,point.y,point.z)}solarSurface.geometry.computeVertexNormals()
	sun.position.set(-3900,-2400,-4200);sun.rotation.set(.12,-.28,.16)
	for(let i=0;i<6;i++){const arc=circle(sun,2630+i*24,0,0,0,.12+i*.045);arc.material.color.setHex(i%2?0xff8c24:0xff3b30);arc.rotation.set(i*.17,i*.13,0)}
	for(const point of [[.8,.3],[1.12,.18],[.76,.58]]){
		const spot=solid(sun,new THREE.SphereGeometry(100,12,10),0x000000,false)
		spot.material.color.setHex(0x000000)
		spot.position.set(2520*Math.cos(point[0])*Math.cos(point[1]),2520*Math.sin(point[1]),2520*Math.sin(point[0])*Math.cos(point[1]))
	}
	// Anchored, expanding magnetic arches and a braided CME shell at the visible limb.
	const cme=new THREE.Group();space.add(cme)
	const normal=v(.72,.59,.37).normalize(),tangent=v(-normal.z,0,normal.x).normalize(),binormal=new THREE.Vector3().crossVectors(normal,tangent).normalize()
	for(let layer=0;layer<16;layer++){
		const width=150+layer*19,height=170+layer*57,depth=(layer-8)*22
		const points=Array.from({length:81},(_,i)=>{const a=i/80*Math.PI;return normal.clone().multiplyScalar(2600+Math.sin(a)*height).addScaledVector(tangent,Math.cos(a)*width).addScaledVector(binormal,Math.sin(a)*depth)})
		line(cme,points,{opacity:.30+layer%4*.16,color:layer%2?0xff8c24:0xff3b30})
	}
	const cmeShell=new THREE.Group();cme.add(cmeShell)
	for(let band=0;band<9;band++){
		const points=Array.from({length:96},(_,i)=>{const a=i/96*Math.PI*2,r=180+band*32;return normal.clone().multiplyScalar(2700+band*65).addScaledVector(tangent,Math.cos(a)*r).addScaledVector(binormal,Math.sin(a)*r*.64)})
		line(cmeShell,points,{opacity:.55-band*.045,color:band%2?0xff3b30:0xff8c24,closed:true})
	}
	const station=new THREE.Group();space.add(station);station.position.set(750,-190,-12500);station.rotation.set(.22,-.42,.12)
	box(station,1550,22,28,0,0,0,0x000000)
	for(let i=-7;i<8;i++){line(station,[[i*100,20,-16],[(i+1)*100,-20,16],[i*100,-20,16],[(i+1)*100,20,-16]],{opacity:.7})}
	const core=solid(station,new THREE.CylinderGeometry(85,85,460,20),0x0047fd);core.rotation.z=Math.PI/2
	const cross=solid(station,new THREE.CylinderGeometry(57,57,350,16),0x000000);cross.rotation.x=Math.PI/2
	for(const x of[-650,-380,380,650])for(const z of[-230,230]){
		const panel=new THREE.Group();station.add(panel);panel.position.set(x,35,z);panel.rotation.set(z>0?.12:-.12,0,x>0?.045:-.045)
		panel.userData.basePitch=panel.rotation.x;motionPanels.push(panel)
		box(panel,220,6,285,0,0,0,0x000000)
		for(let row=-4;row<=4;row++)line(panel,[[-108,4,row*32],[108,4,row*32]],{opacity:.8})
		for(let column=-3;column<=3;column++)line(panel,[[column*31,4,-140],[column*31,4,140]],{opacity:.8})
		line(station,[[x,0,0],[x,35,z]],{opacity:.9})
	}
	for(const x of[-180,180]){const dock=solid(station,new THREE.TorusGeometry(88,3,6,48),0xffffff,false);dock.rotation.y=Math.PI/2;dock.position.x=x}
	line(station,[[0,85,0],[0,190,0],[90,235,0],[140,220,0]])
	for(const x of[-210,-140,-65,65,140,210]){
		const collar=solid(station,new THREE.TorusGeometry(87,2.2,5,40),0xffffff,false);collar.rotation.y=Math.PI/2;collar.position.x=x
	}
	for(const side of[-1,1]){
		const module=solid(station,new THREE.CylinderGeometry(50,62,215,20),0x0047fd);module.rotation.z=Math.PI/2;module.position.set(side*320,75,105)
		for(let i=0;i<6;i++)box(station,65,5,140,side*(240+i*56),110,-100,0x000000)
		for(let i=0;i<4;i++){box(station,36,48,50,side*(100+i*78),-45,76,0x000000);line(station,[[side*(100+i*78),-70,100],[side*(130+i*78),-95,130],[side*(175+i*78),-95,130]])}
		line(station,[[side*55,70,40],[side*95,130,80],[side*180,180,180],[side*255,250,225],[side*305,250,285]])
		for(const [x,y,z]of[[side*95,130,80],[side*180,180,180],[side*255,250,225]]){const joint=solid(station,new THREE.CylinderGeometry(15,15,22,12),0x000000);joint.rotation.x=Math.PI/2;joint.position.set(x,y,z)}
		for(let i=0;i<3;i++){const dish=solid(station,new THREE.ConeGeometry(38,22,20,1,true),0x0047fd);dish.position.set(side*(115+i*65),135+i*14,-65);dish.rotation.z=side*.5;line(station,[[side*(115+i*65),80,-65],[side*(115+i*65),135+i*14,-65]])}
	}
	for(const z of[-190,190]){const hatch=solid(station,new THREE.TorusGeometry(57,3,6,40),0xffffff,false);hatch.position.z=z;for(let i=0;i<8;i++){const a=i/8*Math.PI*2;line(station,[[Math.cos(a)*45,Math.sin(a)*45,z+2],[Math.cos(a)*56,Math.sin(a)*56,z+2]])}}

	const earth=new THREE.Group();space.add(earth);earth.position.set(1300,-1400,-36000);earth.rotation.set(.18,-.7,-.15);const earthSurface=globe(earth,2800)
	for(const child of earth.children)if(child.isLine){child.material.userData.baseOpacity*=.5;child.material.opacity*=.5}
	if(landData&&typeof document!=='undefined'){
		const mapCanvas=document.createElement('canvas');mapCanvas.width=4096;mapCanvas.height=2048;const context=mapCanvas.getContext('2d')
		if(context){paintEarthSurface(context,landData,mapCanvas.width,mapCanvas.height);const texture=new THREE.CanvasTexture(mapCanvas);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=THREE.RepeatWrapping;texture.offset.x=.25;texture.anisotropy=Math.min(renderer.capabilities?.getMaxAnisotropy?.()||1,4);earthSurface.material.map=texture;earthSurface.material.color.setHex(0xffffff);earthSurface.material.needsUpdate=true}
	}
	const asiaNormal=v(Math.cos(35*Math.PI/180)*Math.sin(105*Math.PI/180),Math.sin(35*Math.PI/180),Math.cos(35*Math.PI/180)*Math.cos(105*Math.PI/180)).applyEuler(new THREE.Euler(.18,-1.8,-.15)).normalize()
	const asiaLanding=earth.position.clone().addScaledVector(asiaNormal,2810)
	for(const tilt of[.22,-.4]){const orbit=circle(earth,3300,0,0,0,.25);orbit.rotation.x=tilt}
	const starPositions=[]
	for(let i=0;i<340;i++)starPositions.push((i*1973%16000)-8000,(i*733%10000)-5000,-(i*1549%44500)-500)
	const starGeometry=new THREE.BufferGeometry();starGeometry.setAttribute('position',new THREE.Float32BufferAttribute(starPositions,3))
	const stars=new THREE.Points(starGeometry,new THREE.PointsMaterial({color:0xffffff,size:1.3,sizeAttenuation:false,transparent:true,opacity:.65}));stars.material.userData.baseOpacity=.65;space.add(stars)
	const streaks=[];for(let i=0;i<85;i++){const x=(i*397%12000)-6000,y=(i*613%8000)-4000,z=-(i*1913%38000)-2000;streaks.push(x,y,z,x,y,z+190)}
	const streakGeometry=new THREE.BufferGeometry();streakGeometry.setAttribute('position',new THREE.Float32BufferAttribute(streaks,3));const speedLines=new THREE.LineSegments(streakGeometry,new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.25}));speedLines.material.userData.baseOpacity=.25;space.add(speedLines)
	const flightCurve=new THREE.LineCurve3(v(-1600,-800,-2400),asiaLanding.clone())
	const flightDirection=flightCurve.v2.clone().sub(flightCurve.v1),flightLengthSquared=flightDirection.lengthSq(),flightCameraOffset=v()
	const flightSamples=flightCurve.getSpacedPoints(420),ray=line(space,flightSamples);ray.geometry.setDrawRange(0,0)
	const lightRibbon=solid(space,new THREE.TubeGeometry(flightCurve,420,1.2,6,false),0xffffff,false);lightRibbon.material.side=THREE.FrontSide;lightRibbon.geometry.setDrawRange(0,0)

	// A physical Michelson layout on an optical bench in the X/Z plane.
	box(hardware,900,26,650,0,-105,0,0x000000)
	for(const x of[-400,400])for(const z of[-270,270])box(hardware,22,310,22,x,-272,z,0x000000)
	const grid=[];for(let x=-400;x<=400;x+=40)grid.push(x,-90,-300,x,-90,300);for(let z=-300;z<=300;z+=40)grid.push(-400,-90,z,400,-90,z)
	const gridGeometry=new THREE.BufferGeometry();gridGeometry.setAttribute('position',new THREE.Float32BufferAttribute(grid,3));const benchGrid=new THREE.LineSegments(gridGeometry,new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.32}));benchGrid.material.userData.baseOpacity=.32;hardware.add(benchGrid)
	line(hardware,[[-850,-350,-600],[-850,650,-600],[850,650,-600],[850,-350,-600],[850,-350,550],[-850,-350,550],[-850,-350,-600]])
	for(let x=-800;x<=800;x+=200)line(hardware,[[x,-350,-600],[x,-350,550]],{opacity:.25})
	for(let z=-600;z<=550;z+=150)line(hardware,[[-850,-350,z],[850,-350,z]],{opacity:.25})
	box(hardware,300,230,10,-650,210,-590,0x000000);line(hardware,[[-800,210,-580],[-500,210,-580]]);line(hardware,[[-650,95,-580],[-650,325,-580]])
	box(hardware,100,48,60,-350,40,0,0x000000)
	box(hardware,64,108,34,-350,-38,0,0x000000)
	const sourceBarrel=solid(hardware,new THREE.CylinderGeometry(28,28,116,24),0x000000);sourceBarrel.rotation.z=Math.PI/2;sourceBarrel.position.set(-350,40,0)
	for(const x of[-398,-382,-322,-302]){const ring=circle(hardware,29);ring.rotation.y=Math.PI/2;ring.position.set(x,40,0)}
	const lens=circle(hardware,30);lens.rotation.y=Math.PI/2;lens.position.set(-260,40,0)
	box(hardware,8,102,8,-260,-41,0,0x000000)
	const splitter=box(hardware,3,85,90,0,40,0);splitter.rotation.y=-Math.PI/4
	const rotary=solid(hardware,new THREE.CylinderGeometry(57,57,14,48),0x000000);rotary.position.set(0,-72,0)
	box(hardware,118,10,118,0,-86,0,0x000000)
	for(const x of[-49,49])for(const z of[-49,49]){box(hardware,4,105,4,x,0,z,0x000000);line(hardware,[[x,53,z],[-x,53,z]])}
	knob(hardware,68,-71,0,11,'x')
	box(hardware,5,100,90,300,40,0,0x000000);box(hardware,90,100,5,0,40,-230,0x000000)
	box(hardware,14,90,14,0,-47,0,0x000000)
	for(const [x,z]of[[300,0],[0,-230]])box(hardware,14,82,14,x,-51,z,0x000000)
	const detector=chamferedPanel(hardware,216,208,10,0,40,214)
	line(hardware,[[-94,-52,228],[94,-52,228],[94,132,228],[-94,132,228]],{closed:true})
	for(const x of[-96,96])for(const y of[-50,130])screw(hardware,x,y,228)
	for(let y=-15;y<=95;y+=18){line(hardware,[[109,y,216],[116,y,216],[116,y+7,216],[109,y+7,216]])}
	box(hardware,56,25,23,72,-58,211,0x000000);knob(hardware,73,-58,229,8)
	box(hardware,16,42,16,0,-71,225,0x000000)
	// Kinematic mirror stages, micrometer adjusters and engraved optical rails.
	for(const orientation of['x','z']){
		const mount=new THREE.Group();hardware.add(mount)
		if(orientation==='x'){mount.position.set(300,40,0);mount.rotation.y=Math.PI/2}else mount.position.set(0,40,-230)
		chamferedPanel(mount,124,132,12,0,0,-24)
		for(const x of[-49,49])for(const y of[-53,53])screw(mount,x,y,-8)
		for(const [x,y]of[[-34,38],[34,38],[0,-38]])knob(mount,x,y,-39,10)
		box(mount,100,12,85,0,-125,-10,0x000000);knob(mount,60,-125,-10,9,'x')
	}
	for(const z of[-57,57]){
		box(hardware,820,8,12,0,-80,z,0x000000)
		for(let x=-390;x<=390;x+=10)line(hardware,[[x,-75,z-4],[x,-75,z+(x%50===0?12:4)]],{opacity:.75})
	}
	const screenFace=solid(hardware,new THREE.PlaneGeometry(172,172),0x000000,false);screenFace.position.set(0,40,228)
	hardware.traverse(object=>{if(object!==screenFace&&object.material?.color?.getHex()===0x0047fd)object.material.color.setHex(0x000000)})
	const beamData={incident:[[-300,40,0],[0,40,0]],horizontal:[[0,40,0],[300,40,0]],vertical:[[0,40,0],[0,40,-230]],horizontalReturn:[[300,44,0],[0,44,0]],verticalReturn:[[0,44,-230],[0,44,0]],combined:[[0,40,0],[0,40,225]]}
	const beams={};for(const[id,points]of Object.entries(beamData)){const from=v(...points[0]),to=v(...points[1]);const object=line(hardware,[from,from.clone()],{opacity:.4});object.frustumCulled=false;const pulses=Array.from({length:3},()=>{const pulse=line(hardware,[from,from.clone()]);pulse.frustumCulled=false;return pulse});beams[id]={object,from,to,pulses}}
	for(let i=1;i<=9;i++)circle(fringes,78*Math.sqrt(i/9),0,40,230,i===9?1:.45+i*.045)
	const fringeDot=solid(fringes,new THREE.SphereGeometry(1.2,8,8),0x000000,false);fringeDot.material.color.setHex(0x000000);fringeDot.position.set(0,40,230)

	const cameraFrames=[
		[0,[0,0,0],[-400,-200,-6000],0],[.10,[-50,100,-5200],[500,100,-14000],-.035],
		[.25,[-150,180,-11200],[850,0,-12500],-.11],[.31,[-900,700,-15300],asiaLanding.toArray(),.08],
		[.36,asiaLanding.clone().addScaledVector(asiaNormal,11000).add(v(-2000,1700,3000)).toArray(),asiaLanding.toArray(),.12],
		[.43,asiaLanding.clone().addScaledVector(asiaNormal,4300).add(v(-1200,600,500)).toArray(),asiaLanding.toArray(),.035],
		[.49,asiaLanding.clone().addScaledVector(asiaNormal,1100).toArray(),asiaLanding.toArray(),0],
		[.55,[600,900,-43500],[0,40,-45000],0],[.605,[340,460,-44000],[0,40,-44850],0]
	]
	let cameraTrack,trackHeight=0,trackIcon=0
	function cameraFrame(progress,iconWidth){
		if(!cameraTrack||trackHeight!==height||trackIcon!==iconWidth){
			const end=[.72,[0,40,-44770+fringeCameraDistance(height,iconWidth)],[0,40,-44770],0]
			cameraTrack=createJourneyTrack([...cameraFrames,end].map(([time,position,target,roll])=>[time,[...position,...target,roll]]));trackHeight=height;trackIcon=iconWidth
		}
		const pose=cameraTrack.sample(progress)
		camera.position.fromArray(pose,0);camera.up.set(Math.sin(pose[6]),Math.cos(pose[6]),0);camera.lookAt(pose[3],pose[4],pose[5]);camera.updateMatrixWorld(true)
	}
	// Product illustrations have their own depth buffer, so the main celestial
	// bodies never cover the introduction; each illustration remains genuinely 3D.
	const productScene=new THREE.Scene(),products=createJourneyProducts(THREE,productScene),keywordShards=createJourneyKeywordShards(THREE,productScene)
	if(renderer.info)renderer.info.autoReset=false
	function update(progress,iconWidth=lastIcon,seconds=lastTime){
		if(disposed)return;lastProgress=progress;lastIcon=iconWidth;lastTime=seconds
		solarSurface.material.uniforms.solarTime.value=seconds
		earth.rotation.y=-.7-1.1*journeyGate(progress,.30,.46)+Math.sin(seconds*.14)*.028*(1-journeyGate(progress,.4,.49))
		const state=lightJourneyState(progress,{width,height,iconWidth});cameraFrame(Math.min(progress,.72),iconWidth)
		sun.position.x=-Math.max(1820,Math.tan(44*Math.PI/360)*4200*width/height*1.1);sun.position.y=-Math.tan(44*Math.PI/360)*4200*1.2
		cme.position.copy(sun.position);cme.scale.setScalar(1+journeyGate(progress,0,.145)*.65+Math.sin(seconds*.7)*.012);cmeShell.position.copy(normal).multiplyScalar(journeyGate(progress,.025,.16)*850+(Math.sin(seconds*.5)+1)*22)
		opacity(space,1-journeyGate(progress,.47,.535));opacity(earth,(1-journeyGate(progress,.47,.535))*journeyGate(progress,.275,.33));opacity(hardware,journeyGate(progress,.49,.55)*state.hardwareOpacity);opacity(fringes,state.fringeOpacity)
		lab.visible=progress>.48;station.rotation.y=-.42+progress*.24+Math.sin(seconds*.22)*.025;station.rotation.x=.22+Math.sin(seconds*.18)*.008
		motionPanels.forEach((panel,index)=>{panel.rotation.x=panel.userData.basePitch+Math.sin(seconds*.3+index)*.012})
		motionKnobs.forEach((knob,index)=>{knob.rotation.z=Math.sin(seconds*.4+index*.5)*.08})
		fringes.children.forEach((ring,index)=>{if(ring.isLine){const scale=1+Math.sin(seconds*1.1-index*.45)*.012*(1-journeyGate(progress,.69,.72));ring.scale.set(scale,scale,1);ring.position.y=40*(1-scale)}})
		const lightTravel=journeyGate(progress,0,.49),ahead=Math.min(1,lightTravel+.10)
		const nearest=Math.round(420*Math.max(0,Math.min(1,flightCameraOffset.copy(camera.position).sub(flightCurve.v1).dot(flightDirection)/flightLengthSquared)))
		let safeStart=nearest;while(safeStart<420&&flightSamples[safeStart].distanceToSquared(camera.position)<300*300)safeStart++
		const endSegment=Math.ceil(420*ahead)
		const packetStart=seconds>0?safeStart+Math.floor(Math.max(0,endSegment-safeStart)*((seconds*.18)%1)):safeStart,packetEnd=seconds>0?Math.min(endSegment,packetStart+Math.max(18,Math.ceil((endSegment-safeStart)*.32))):endSegment
		ray.geometry.setDrawRange(0,Math.round(421*ahead));lightRibbon.geometry.setDrawRange(packetStart*36,Math.max(0,packetEnd-packetStart)*36);lightRibbon.visible=progress<.535
		for(const[id,beam]of Object.entries(beams)){const value=id==='incident'?state.incident:id==='combined'?state.combined:id.endsWith('Return')?state.returns:state.arms;beam.object.visible=value>0;const points=beam.object.geometry.getAttribute('position');const end=beam.from.clone().lerp(beam.to,value);points.setXYZ(1,end.x,end.y,end.z);points.needsUpdate=true;beam.pulses.forEach((pulse,index)=>{const phase=(seconds*.65+index/3)%1;pulse.visible=phase<value&&value>0;const a=beam.from.clone().lerp(beam.to,phase),b=beam.from.clone().lerp(beam.to,Math.min(value,phase+.14)),positions=pulse.geometry.getAttribute('position');positions.setXYZ(0,a.x,a.y,a.z);positions.setXYZ(1,b.x,b.y,b.z);positions.needsUpdate=true})}
		const presentation=products.update(progress,seconds,camera,cameraTrack.sample(Math.max(0,progress-.006)),width,height)
		keywordShards.update(presentation,camera,width,height);presentation.gpuText=keywordShards.available
		renderer.info?.reset?.();renderer.render(scene,camera)
		if(products.root.visible){renderer.autoClear=false;renderer.clearDepth?.();renderer.render(productScene,camera);renderer.autoClear=true}
		return presentation
	}
	function resize(nextWidth,nextHeight){width=Math.max(1,nextWidth);height=Math.max(1,nextHeight);camera.aspect=width/height;camera.updateProjectionMatrix();renderer.setSize(width,height,false);update(lastProgress,lastIcon,lastTime)}
	const lost=event=>{event.preventDefault();onContextLost()};canvas.addEventListener?.('webglcontextlost',lost)
	for(const panel of motionPanels)batchJourneyGeometry(THREE,panel)
	batchJourneyGeometry(THREE,station,new Set(motionPanels))
	batchJourneyGeometry(THREE,sun)
	batchJourneyGeometry(THREE,cme,new Set([cmeShell]))
	batchJourneyGeometry(THREE,cmeShell)
	batchJourneyGeometry(THREE,earth,new Set([earthSurface]))
	solarBake=cacheSolarSurface(THREE,renderer,solarSurface.material)
	if(solarBake){const original=solarSurface.material;solarSurface.material=solarBake.material;original.dispose()}
	// Compile all local scene materials up front, before camera transitions expose them.
	if(earthSurface.material.map)renderer.initTexture?.(earthSurface.material.map)
	renderer.compile?.(scene,camera)
	renderer.compile?.(productScene,camera)
	return{scene,camera,space,lab,renderer,update,resize,debug:{sun,cme,solarSurface,solarBake,station,earth,earthSurface,asiaLanding,asiaNormal,hardware,fringes,beams,beamData,cameraFrames,lightRibbon,benchGrid,detector,screenFace,products,productScene,keywordShards},dispose(){if(disposed)return;disposed=true;canvas.removeEventListener?.('webglcontextlost',lost);const geometries=new Set(),materials=new Set(),textures=new Set();for(const layer of[scene,productScene])layer.traverse(object=>{if(object.geometry)geometries.add(object.geometry);if(object.material)for(const material of(Array.isArray(object.material)?object.material:[object.material])){materials.add(material);for(const value of Object.values(material))if(value?.isTexture)textures.add(value);for(const uniform of Object.values(material.uniforms||{}))if(uniform.value?.isTexture)textures.add(uniform.value)}});for(const geometry of geometries)geometry.dispose();for(const material of materials)material.dispose();if(solarBake)textures.delete(solarBake.target.texture);for(const texture of textures)texture.dispose();solarBake?.target.dispose();renderer.dispose();renderer.forceContextLoss?.()}}
}
