import { batchJourneyGeometry } from './journeyBatching.js'
import { journeyKeyword, journeyKeywordLayout } from './journeyMotion.js'

export function createJourneyProducts(THREE,scene){
	const root=new THREE.Group(),models=[],articulated=[];scene.add(root)
	const vector=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
	function wire(parent,points,color=0xffffff){const object=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p=>vector(...p))),new THREE.LineBasicMaterial({color,transparent:true}));parent.add(object);return object}
	function solid(parent,geometry,color=0x000000){const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,transparent:true,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1}));parent.add(mesh);mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry,24),new THREE.LineBasicMaterial({color:0xffffff,transparent:true})));return mesh}
	function box(parent,w,h,d,x=0,y=0,z=0,color=0x000000){const mesh=solid(parent,new THREE.BoxGeometry(w,h,d),color);mesh.position.set(x,y,z);return mesh}
	function notebook(parent,scale=1){
		const book=new THREE.Group();parent.add(book);book.scale.setScalar(scale)
		box(book,1.42,1.85,.16,0,0,0)
		for(let i=0;i<6;i++)wire(book,[[-.66,-.87+i*.018,.10],[.65,-.87+i*.018,.10],[.65,.87,.10]])
		box(book,.09,1.86,.23,-.69,0,.02,0x0047fd)
		const hinge=new THREE.Group();book.add(hinge);hinge.position.set(-.68,0,.14);box(hinge,1.36,1.82,.045,.68,0,0)
		for(let i=0;i<4;i++)wire(hinge,[[.23,.46-i*.19,.03],[1.06-(i%2)*.23,.46-i*.19,.03]])
		box(hinge,.27,.08,.01,.36,.68,.031,0x0047fd)
		articulated.push(hinge);return book
	}
	for(let index=0;index<4;index++){const model=new THREE.Group();root.add(model);models.push(model)}
	const nodes=[[0,0,.36],[-.95,.66,-.32],[.98,.73,-.30],[-.94,-.70,.10],[.92,-.62,-.48],[.12,1.18,.55],[.02,-1.18,.49]]
	for(let i=0;i<nodes.length;i++){
		const [x,y,z]=nodes[i],node=solid(models[0],new THREE.IcosahedronGeometry(i? .13:.24,0),i?0x000000:0x0047fd);node.position.set(x,y,z)
		if(i)wire(models[0],[nodes[0],nodes[i]])
		if(i>1)wire(models[0],[nodes[i-1],nodes[i]],0x0047fd)
	}
	for(let section=0;section<3;section++){
		const code=new THREE.Group();models[1].add(code);code.position.set((section-1)*.16,(1-section)*.78,(section-1)*.28)
		box(code,1.72,.62,.07)
		wire(code,[[-.66,.18,.05],[-.73,.18,.05],[-.73,-.18,.05],[-.66,-.18,.05]],0x0047fd)
		wire(code,[[.66,.18,.05],[.73,.18,.05],[.73,-.18,.05],[.66,-.18,.05]],0x0047fd)
		for(let row=0;row<3;row++)wire(code,[[-.48+(row===1?.14:0),.15-row*.15,.05],[.42-(row%2)*.12,.15-row*.15,.05]],row===0?0x0047fd:0xffffff)
	}
	for(let i=-3;i<=3;i++){wire(models[2],[[-1.1,-.7,i*.27],[1.1,-.7,i*.27]],0x666666);wire(models[2],[[i*.33,-.7,-.84],[i*.33,-.7,.84]],0x666666)}
	wire(models[2],[[-1.15,-.7,0],[1.25,-.7,0]]);wire(models[2],[[0,-.7,0],[0,1.15,0]]);wire(models[2],[[0,-.7,-1.0],[0,-.7,1.0]])
	for(let lane=0;lane<4;lane++)wire(models[2],Array.from({length:65},(_,i)=>{const x=-1+i/32;return[x,.15+Math.sin(x*3.8+lane*.6)*.55,(lane-1.5)*.32]}),lane===1?0x0047fd:0xffffff)
	const main=notebook(models[3],.72);main.position.set(-.35,0,.18)
	for(const [i,position]of[[0,[1.12,.66,-.38]],[1,[1.16,-.64,-.16]],[2,[-1.15,-.6,-.50]]]){
		const card=box(models[3],.68,.86,.07,...position,i===0?0x0047fd:0x000000);card.rotation.set(-.1,i===2?-.25:.25,.08)
		wire(models[3],[[0,0,0],position]);wire(models[3],[[position[0]-.2,position[1]+.1,position[2]+.05],[position[0]+.2,position[1]+.1,position[2]+.05]])
	}
	for(const model of models)batchJourneyGeometry(THREE,model,new Set(articulated))
	const forward=vector(),right=vector(),up=vector(),position=vector(),basis=new THREE.Matrix4(),followRotation=new THREE.Quaternion()
	function update(progress,seconds,camera,follow,width,height){
		const keyword=journeyKeyword(progress,seconds)
		root.visible=keyword.index>=0
		if(!root.visible)return{...keyword,x:width*.5,y:height*.2,scale:1}
		const layout=journeyKeywordLayout(keyword,width,height)
		position.fromArray(follow,0);forward.fromArray(follow,3).sub(position).normalize()
		up.set(Math.sin(follow[6]),Math.cos(follow[6]),0);right.crossVectors(forward,up).normalize();up.crossVectors(right,forward).normalize()
		const distance=progress<.34?3000:progress<.5?3400:700
		basis.makeBasis(right,up,forward.clone().negate());followRotation.setFromRotationMatrix(basis)
		root.quaternion.copy(camera.quaternion).slerp(followRotation,.10)
		forward.set(0,0,-1).applyQuaternion(root.quaternion);right.set(1,0,0).applyQuaternion(root.quaternion);up.set(0,1,0).applyQuaternion(root.quaternion)
		position.sub(camera.position).clampLength(0,distance*Math.min(.035,camera.aspect*.04)).add(camera.position)
		const halfHeight=Math.tan(camera.fov*Math.PI/360)*distance,halfWidth=halfHeight*camera.aspect
		root.position.copy(position).addScaledVector(forward,distance).addScaledVector(right,(layout.imageX/width-.5)*2*halfWidth).addScaledVector(up,(.5-layout.imageY/height)*2*halfHeight)
		root.scale.setScalar(distance*.065*Math.min(1,camera.aspect/.8))
		models.forEach((model,index)=>{
			model.visible=index===keyword.index;if(!model.visible)return
			model.rotation.set(.18+Math.sin(seconds*.8)*.055,-.36+Math.sin(seconds*.52)*.16,.06+Math.sin(seconds*.43)*.04)
			model.position.y=Math.sin(seconds*1.1)*.05
			model.traverse(object=>{if(object.material)object.material.opacity=keyword.opacity})
		})
		articulated.forEach((hinge,index)=>{hinge.rotation.y=-.22-Math.sin(seconds*.8+index)*.10})
		root.updateMatrixWorld(true)
		return{...keyword,...layout,scale:1}
	}
	return{root,models,update}
}
