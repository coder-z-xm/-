// Static wireframe assemblies share a handful of draw calls. Articulated groups
// remain independent so their existing rotations and motion are preserved.
export function batchJourneyGeometry(THREE,parent,moving=new Set()){
	parent.updateMatrixWorld(true)
	const inverse=parent.matrixWorld.clone().invert(),matrix=new THREE.Matrix4(),point=new THREE.Vector3(),buckets=new Map()
	function collect(object){
		if(moving.has(object))return
		const material=object.material,position=object.geometry?.getAttribute('position')
		const mesh=object.isMesh&&material?.isMeshBasicMaterial&&!material.map&&!material.envMap&&!material.vertexColors
		if(position&&material&&!Array.isArray(material)&&(mesh||object.isLine)){
			const key=[mesh?'mesh':'line',material.color.getHex(),material.opacity,material.transparent,material.depthWrite,material.side].join(':')
			if(!buckets.has(key))buckets.set(key,{mesh,material,objects:[]})
			buckets.get(key).objects.push(object)
		}
		for(const child of object.children)collect(child)
	}
	for(const child of parent.children)collect(child)
	const batched=new Set([...buckets.values()].filter(bucket=>bucket.objects.length>1).flatMap(bucket=>bucket.objects))
	const geometries=new Set(),materials=new Set()
	for(const bucket of buckets.values()){
		if(bucket.objects.length<2)continue
		const vertices=[]
		for(const object of bucket.objects){
			const geometry=object.geometry,position=geometry.getAttribute('position'),index=geometry.index,count=index?index.count:position.count
			matrix.multiplyMatrices(inverse,object.matrixWorld)
			const append=i=>{point.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(matrix);vertices.push(point.x,point.y,point.z)}
			if(bucket.mesh||object.isLineSegments)for(let i=0;i<count;i++)append(i)
			else{for(let i=1;i<count;i++){append(i-1);append(i)}if(object.isLineLoop){append(count-1);append(0)}}
			geometries.add(geometry);materials.add(object.material)
		}
		const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
		geometry.computeBoundingSphere()
		const material=bucket.material.clone()
		parent.add(bucket.mesh?new THREE.Mesh(geometry,material):new THREE.LineSegments(geometry,material))
		for(const object of bucket.objects){
			for(const child of [...object.children])if(!batched.has(child))parent.attach(child)
			object.removeFromParent()
		}
	}
	const liveGeometry=new Set(),liveMaterial=new Set()
	parent.traverse(object=>{if(object.geometry)liveGeometry.add(object.geometry);for(const material of(Array.isArray(object.material)?object.material:[object.material]))if(material)liveMaterial.add(material)})
	for(const geometry of geometries)if(!liveGeometry.has(geometry))geometry.dispose()
	for(const material of materials)if(!liveMaterial.has(material))material.dispose()
}
