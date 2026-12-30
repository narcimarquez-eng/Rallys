// Público, fauna y flores del tramo: lee los modelos de Rocketbox, animaJS y WeedsJS (los tres MIT) y los deja en un formato propio,
// con las animaciones horneadas como matrices de hueso en una textura, para dibujar cientos sin esqueletos.
//   node herramientas/vida/hornear.mjs CARPETA_REPOS recursos/vida      (repos: rb/low, rb/animations, rb/clips, animaJS, WeedsJS)
// En la carpeta desde la que se resuelven los módulos: npm i three @gltf-transform/core @gltf-transform/extensions meshoptimizer
import fs from 'node:fs'; import path from 'node:path'; import {createRequire} from 'node:module'; import {pathToFileURL} from 'node:url'; import zlib from 'node:zlib'
const [REPOS,SAL]=process.argv.slice(2).map(x=>path.resolve(x)); const req=createRequire(process.cwd()+'/x.js'), imp=async m=>import(pathToFileURL(req.resolve(m)))
const T=await import(pathToFileURL(process.cwd()+'/node_modules/three/build/three.module.js')); const {NodeIO}=await import(pathToFileURL(process.cwd()+'/node_modules/@gltf-transform/core/dist/index.modern.js')).catch(()=>imp('@gltf-transform/core')); const {ALL_EXTENSIONS}=await imp('@gltf-transform/extensions'); const {MeshoptDecoder,MeshoptSimplifier}=await imp('meshoptimizer')
await MeshoptDecoder.ready; await MeshoptSimplifier.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const modelos=[], trozos=[], filas=[]; let bytes=0, ancho=0; const FPS=12
const mete=a=>{const b=Buffer.from(a.buffer,a.byteOffset,a.byteLength),o=bytes; trozos.push(b); bytes+=b.length; return [o,b.length]}
// malla: {p,n,uv,h(2 huesos),w(peso del 1.º),c(color empaquetado),i}
function guarda(m){return {p:mete(new Float32Array(m.p)),n:mete(new Float32Array(m.n)),uv:mete(new Float32Array(m.uv)),c0:mete(new Float32Array(m.c0)),i:mete(new Uint32Array(m.i.map((_,k)=>m.i[k%3==1?k+1:k%3==2?k-1:k]))),tris:m.i.length/3}}
function simplifica(m,razon,error){const p=new Float32Array(m.p); let [i]=MeshoptSimplifier.simplify(new Uint32Array(m.i),p,3,Math.floor(m.i.length*razon/3)*3,error); return compacta({...m,i:[...i]})}
function compacta(m){const mapa=new Map(),r={p:[],n:[],uv:[],c0:[],i:[]}; for(const v of m.i){let k=mapa.get(v); if(k===undefined){k=mapa.size; mapa.set(v,k); r.p.push(...m.p.slice(v*3,v*3+3)); r.n.push(...m.n.slice(v*3,v*3+3)); r.uv.push(...m.uv.slice(v*2,v*2+2)); r.c0.push(...m.c0.slice(v*4,v*4+4))} r.i.push(k)} return r}
function junta(ms){const r={p:[],n:[],uv:[],c0:[],i:[]}; for(const m of ms){const b=r.p.length/3; for(const k of ['p','n','uv','c0'])for(const x of m[k])r[k].push(x); for(const x of m.i)r.i.push(x+b)} return r}
// cuadros: lista de listas de Matrix4 (una por hueso) → filas de la textura; funde el final con lo que viene antes del principio para que el bucle no salte
function clip(cuadros,extra){const n=cuadros.length-extra; const f0=filas.length; for(let i=0;i<n;i++){const a=cuadros[i+0],k=i<extra?1-(i+.5)/extra:0,b=k>0?cuadros[n+i]:null,f=[]; a.forEach((m,h)=>{for(let r=0;r<3;r++)for(let c=0;c<4;c++){const x=m.elements[c*4+r]; f.push(b?x*(1-k)+b[h].elements[c*4+r]*k:x)}}); ancho=Math.max(ancho,a.length*3); filas.push(f)} filas.push(filas[f0]); return [f0,n]} // (repite la primera al final: así se interpola sin mirar dónde acaba)

// ------------------------------------------------------------------ personas
const GENTE=['Male_Adult_01','Male_Adult_06','Male_Adult_09','Male_Adult_12','Male_Adult_17','Male_Adult_04','Delivery_Male_01','Female_Adult_01','Female_Adult_05','Female_Adult_12','Female_Adult_17','Male_Child_01','Female_Child_01','Construction_Male_07','Construction_Female_01','Medical_Male_02']
const leeClips=async f=>{const d=await io.read(f),r={}; for(const a of d.getRoot().listAnimations())r[a.getName()]=a; r._d=d; return r}
const sexo=async(s,l)=>({comunes:await leeClips(`${REPOS}/rb/animations/rocketbox-anims-${s}.glb`),propios:Object.fromEntries(await Promise.all(['cheer_01','cheer_03','claphands_01','wave_01'].map(async n=>{const c=await leeClips(`${REPOS}/rb/clips/${l}_${n}.glb`);return [n,Object.values(c)[0]]})))})
const CL={m:await sexo('male','m'),f:await sexo('female','f')}
function pistas(a){return a.listChannels().map(c=>{const s=c.getSampler(),q=c.getTargetPath()=='rotation'; return {nodo:c.getTargetNode().getName(),que:c.getTargetPath(),t:s.getInput().getArray(),v:s.getOutput(),inter:s.getInterpolation()}}).filter(x=>x.que!='scale'&&x.que!='weights')}
const q1=new T.Quaternion,q2=new T.Quaternion; const el=[]
function muestra(p,t){let n=p.t.length,k=0; const cub=p.inter=='CUBICSPLINE'?3:1; while(k<n-2&&p.t[k+1]<=t)k++; const j=Math.min(k+1,n-1),d=p.t[j]-p.t[k],u=d>0?Math.min(1,Math.max(0,(t-p.t[k])/d)):0; const lee=i=>{p.v.getElement(i*cub+(cub==3?1:0),el);return el.slice()}; const a=lee(k),b=lee(j); if(p.que=='rotation'){q1.fromArray(a);q2.fromArray(b);return q1.clone().slerp(q2,p.inter=='STEP'?0:u)} return new T.Vector3(...a).lerp(new T.Vector3(...b),p.inter=='STEP'?0:u)}
fs.mkdirSync(SAL+'/tmp',{recursive:true})
for(const [num,nom] of GENTE.entries()){
  const d=await io.read(`${REPOS}/rb/low/${nom}.low.glb`),root=d.getRoot(),nodos=new Map(),raiz=new T.Object3D
  const crea=(n,pa)=>{const o=new T.Object3D; o.name=n.getName(); o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); pa.add(o); nodos.set(n,o); n.listChildren().forEach(h=>crea(h,o))}
  root.listScenes()[0].listChildren().forEach(n=>crea(n,raiz)); raiz.updateMatrixWorld(true); const porNombre=new Map([...nodos.values()].map(o=>[o.name,o]))
  const huesos=[],indice=new Map(),ibm=[]
  const principal=o=>{while(/Finger|Toe/.test(o.name)||(o.name!='Bip01 Head'&&(()=>{let a=o.parent;while(a){if(a.name=='Bip01 Head')return true;a=a.parent}return false})()))o=o.parent; return o}
  const partes=[],lejos=[]
  for(const nd of root.listNodes().filter(x=>x.getMesh()&&x.getSkin())){
    const sk=nd.getSkin(),js=sk.listJoints(),ib=sk.getInverseBindMatrices(); js.forEach((j,k)=>{const o=nodos.get(j); if(!indice.has(o)&&principal(o)===o){indice.set(o,huesos.length); huesos.push(o); ib.getElement(k,el); ibm.push(new T.Matrix4().fromArray(el))}})
    // cada piel viene cuantizada en su propio espacio: se pasan todas al de la primera
    const k0=js.findIndex(j=>indice.has(nodos.get(j))); ib.getElement(k0,el); const comun=ibm[indice.get(nodos.get(js[k0]))].clone().invert().multiply(new T.Matrix4().fromArray(el)),vv=new T.Vector3
    for(const p of nd.getMesh().listPrimitives()){
      const tipo=/head/.test(p.getMaterial().getName())?1:/body/.test(p.getMaterial().getName())?0:2, tex=p.getMaterial().getBaseColorTexture(); fs.writeFileSync(`${SAL}/tmp/${num}_${tipo}.webp`,tex.getImage())
      const [x0,w]=[[0,512],[512,320],[832,192]][tipo],m={p:[],n:[],uv:[],c0:[],i:[...p.getIndices().getArray()]},N=p.getAttribute('POSITION').getCount(),A=s=>p.getAttribute(s)
      for(let v=0;v<N;v++){A('POSITION').getElement(v,el);vv.fromArray(el).applyMatrix4(comun);m.p.push(vv.x,vv.y,vv.z);A('NORMAL').getElement(v,el);m.n.push(...el.slice(0,3));A('TEXCOORD_0').getElement(v,el); const u=Math.min(.997,Math.max(.003,el[0])),t=Math.min(.997,Math.max(.003,el[1])); m.uv.push(((num%2)*1024+x0+u*w)/2048,((num>>1)*512+t*512)/4096)
        const js_=A('JOINTS_0').getElement(v,[]),ws=A('WEIGHTS_0').getElement(v,[]),s=new Map(); js_.forEach((j,k)=>{if(ws[k]>0){const h=indice.get(principal(nodos.get(js[j]))); s.set(h,(s.get(h)??0)+ws[k])}}); const o=[...s].sort((a,b)=>b[1]-a[1]); const a=o[0],b=o[1]??[a[0],0]; m.c0.push(a[0],b[0],a[1]/(a[1]+b[1]),0)}
      partes.push(simplifica(m,[.85,.34,.9][tipo],[.01,.02,.02][tipo])); lejos.push(simplifica(m,[.3,.10,.4][tipo],[.05,.08,.1][tipo])) } }
  const g=/Female/.test(nom)?'f':'m',c=CL[g],reposo=porNombre.get('Bip01 Pelvis').position.clone(),base=new Map([...porNombre].map(([k,o])=>[k,[o.position.clone(),o.quaternion.clone()]]))
  const alto0=g=='f'?.9233:.8952, alto=new T.Vector3().setFromMatrixPosition(porNombre.get('Bip01 Pelvis').matrixWorld).y
  function cuadro(ps,t){for(const [k,[a,b]] of base){porNombre.get(k).position.copy(a);porNombre.get(k).quaternion.copy(b)} for(const p of ps){const o=porNombre.get(p.nodo); if(!o)continue; const v=muestra(p,t); if(p.que=='rotation')o.quaternion.copy(v); else if(p.nodo=='Bip01 Pelvis')o.position.copy(v.multiplyScalar(alto/alto0))} raiz.updateMatrixWorld(true); return huesos.map((h,i)=>new T.Matrix4().multiplyMatrices(h.matrixWorld,ibm[i]))}
  const toma=(a,seg,desde)=>{const ps=pistas(a),dur=Math.max(...ps.map(p=>p.t.at(-1))),n=Math.min(Math.round(seg*FPS),Math.floor(dur*FPS)-6),ex=5; let t0=0; if(desde<0){let mej=-1; const mano=['Bip01 L Hand','Bip01 R Hand'].map(x=>porNombre.get(x)); for(let s=0;s+(n+ex)/FPS<=dur;s+=.5){let q=0;for(let k=0;k<n;k+=4){cuadro(ps,s+k/FPS);q+=mano.reduce((a,o)=>a+o.matrixWorld.elements[13],0)} if(q>mej){mej=q;t0=s}}}else t0=Math.min(desde,Math.max(0,dur-(n+ex)/FPS)); return clip(Array.from({length:n+ex},(_,k)=>cuadro(ps,Math.min(dur,t0+k/FPS))),ex)}
  const clips={quieto:toma(c.comunes.idle_look_around??c.comunes.idle,4.2,0),anima:toma(c.propios[num%2?'cheer_01':'cheer_03'],4,-1),aplaude:toma(c.propios.claphands_01,3,1),saluda:toma(c.propios.wave_01,3,0)}
  const r={nombre:nom,tipo:'persona',clase:num<11?'adulto':num<13?'niño':num<15?'comisario':'medico',huesos:huesos.length,clips,cerca:guarda(junta(partes)),lejos:guarda(junta(lejos))}; modelos.push(r); console.log(nom,huesos.length,'huesos',r.cerca.tris,r.lejos.tris,JSON.stringify(clips))
}

// ------------------------------------------------------------------ animales
const A=pathToFileURL(REPOS+'/animaJS/src/').href; const an=await import(A+'index.js'); const {GLTFLoader}=await import(pathToFileURL(process.cwd()+'/node_modules/three/examples/jsm/loaders/GLTFLoader.js'))
const FAUNA=[['highlands','alpine-ibex',['graze','alert','gallop']],['highlands','mouflon',['graze','alert','gallop']],['deer','red-deer',['graze','alert','gallop']],['deer','red-hind',['graze','alert','gallop']],['deer','fallow-doe',['graze','alert','gallop']],['boars','wild-boar',['graze','alert','gallop']],['pasture','merino',['graze','alert','gallop']],['flock','goat',['graze','alert','gallop']],['dairy','limousin',['graze','alert','gallop']],['raptors','buzzard',['flight']],['raptors','red-kite',['flight']],['gamebirds','grey-partridge',['flight']]]
const packs={}
for(const [pack,key,acts] of FAUNA){
  if(!packs[pack]){const f=n=>{const b=fs.readFileSync(`${REPOS}/animaJS/assets/animals-${pack}${n}.glb`);return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')}; packs[pack]=an.animalLibrary(await f('-far'))}
  const model=packs[pack].get(key),ground=an.makeSurface(),padre=new T.Group,grupo=an.makeAnimalGroup(padre,model,1); let malla=null,nh=0; const clips={}
  const giro=new T.Matrix4().makeRotationY(-Math.PI/2) // animaJS mira a +X; aquí se mira a +Z
  const leer=pose=>{grupo.reset(); grupo.place(pose); grupo.finish?.(); padre.updateMatrixWorld(true); const quita=new T.Matrix4().makeTranslation(-pose.position.x,key.match(/buzzard|kite/)?-pose.position.y:0,-pose.position.z).premultiply(giro),ms=[],geos=[]
    padre.traverse(o=>{if(!o.isMesh)return; if(o.isInstancedMesh){if(!o.count)return; for(let k=0;k<o.count;k++){const m=new T.Matrix4;o.getMatrixAt(k,m);geos.push([o.geometry,ms.length,false]);ms.push(m.premultiply(o.matrixWorld).premultiply(quita))}}
      else if(o.isSkinnedMesh){if(!o.visible)return; geos.push([o.geometry,ms.length,true]); o.skeleton.bones.forEach((b,k)=>ms.push(new T.Matrix4().multiplyMatrices(b.matrixWorld,o.skeleton.boneInverses[k]).premultiply(o.matrixWorld).multiply(o.bindMatrix??new T.Matrix4).premultiply(quita)))}
      else if(o.visible){geos.push([o.geometry,ms.length,false]);ms.push(o.matrixWorld.clone().premultiply(quita))}})
    return [ms,geos]}
  for(const act of acts){
    const vel=act=='gallop'?9:act=='flight'?11:0; let mot; try{mot=an.makeAnimalMotion({model,ground,activity:act,...(vel?{path:(s,o)=>o.set(vel*s,0)}:{})})}catch(e){console.log('  sin',key,act,e.message);continue}
    const F=act=='gallop'?24:act=='flight'?20:FPS,mats=[]; for(let k=0;k<F*(act=='gallop'?3:6);k++){const ps=mot({seconds:2+k/F}); if(!ps)break; const [ms,geos]=leer(ps); if(!malla){malla={p:[],n:[],uv:[],c0:[],i:[]}; nh=ms.length; for(const [g,b,skin] of geos){const base=malla.p.length/3,P=g.attributes.position,N=g.attributes.normal,C=g.attributes.color; for(let v=0;v<P.count;v++){malla.p.push(P.getX(v),P.getY(v),P.getZ(v)); malla.n.push(N.getX(v),N.getY(v),N.getZ(v)); malla.uv.push(0,0); const s=x=>Math.round(255*Math.pow(Math.min(1,Math.max(0,x)),1/2.2)),col=C?s(C.getX(v))*65536+s(C.getY(v))*256+s(C.getZ(v)):0x807060; let a=b,q=b,w=1; if(skin){const j=[0,1,2,3].map(k=>[g.attributes.skinIndex.getComponent(v,k),g.attributes.skinWeight.getComponent(v,k)]).sort((x,y)=>y[1]-x[1]); a=b+j[0][0]; q=b+j[1][0]; w=j[0][1]/(j[0][1]+j[1][1])} malla.c0.push(a,q,w,col)} const I=g.index; for(let k=0;k<(I?I.count:P.count);k++)malla.i.push(base+(I?I.getX(k):k))}} if(ms.length!=nh)throw Error(key+' cambia de piezas '+nh+'→'+ms.length); mats.push(ms)}
    // duración del bucle: la que mejor encaja el final con el principio
    const min=Math.round(F*(/buzzard|kite/.test(key)?2:vel?.3:2.5)),dif=(a,b)=>a.reduce((s,m,i)=>s+m.elements.reduce((q,x,j)=>q+(x-b[i].elements[j])**2,0),0); let mej=1e9,L=min; for(let l=min;l<mats.length-6;l++){const q=dif(mats[0],mats[l])+dif(mats[3],mats[l+3]); if(q<mej*(vel?.9:1)){mej=q;L=l}} const ex=Math.min(3,L>>1); clips[act=='forage'?'graze':act]=[...clip(mats.slice(0,L+ex),ex),F]
  }
  const caja=[1/0,-1/0]; for(let v=1;v<malla.p.length;v+=3){caja[0]=Math.min(caja[0],malla.p[v]);caja[1]=Math.max(caja[1],malla.p[v])}
  modelos.push({nombre:key,tipo:'animal',huesos:nh,clips,cerca:guarda(malla)}); console.log(key,nh,'huesos',malla.i.length/3,'tris',JSON.stringify(clips),caja.map(x=>x.toFixed(2)))
}

// ------------------------------------------------------------------ flores
const W=await import(pathToFileURL(REPOS+'/WeedsJS/src/geometry.js').href)
// desde el coche, una flor de 5 cm no se ve: corolas más grandes y con el color de recién abiertas
const PETALO={poppy:[.80,.045,.02],oxeyeDaisy:[.88,.86,.78],cornflower:[.10,.17,.80],lavender:[.40,.24,.80],chamomile:[.90,.87,.76]},CRECE={poppy:3.2,oxeyeDaisy:2.7,cornflower:3.4,lavender:2.3,chamomile:3.6}
for(const sp of ['poppy','oxeyeDaisy','lavender','chamomile','cornflower']) for(const v of [0,1]){
  const cat=W.plantCatalog[sp]; if(v>=(cat.variants??1))continue; const saca=lod=>{const g=W.createPlantGeometry(sp,{variant:v,lod,maturity:.96,growth:1}); const P=g.attributes.position,N=g.attributes.normal,C=g.attributes.color,O=g.attributes.organ,J=g.attributes.joint,m={p:[],n:[],uv:[],c0:[],i:[]}
  let media=0,nm=0; for(let k=0;k<P.count;k++)if(O.getX(k)==3){media+=Math.max(C.getX(k),C.getY(k),C.getZ(k));nm++} media/=nm||1
  for(let k=0;k<P.count;k++){const o=O.getX(k),flor=o==3||o==4,e=flor?(o==4&&sp=='poppy'?1.4:CRECE[sp]):1,ex=sp=='lavender'&&flor?5:e; m.p.push(J.getX(k)+(P.getX(k)-J.getX(k))*ex,J.getY(k)+(P.getY(k)-J.getY(k))*e,J.getZ(k)+(P.getZ(k)-J.getZ(k))*ex);m.n.push(N.getX(k),N.getY(k),N.getZ(k));m.uv.push(0,0)
    let c=[C.getX(k),C.getY(k),C.getZ(k)]; const L=Math.max(...c); if(o==3){const boton=/Daisy/.test(sp)&&c[2]/L<.42; c=(boton?[.85,.52,.04]:PETALO[sp]).map(x=>x*Math.min(1.12,Math.max(.45,L/media)))}else if(o==4)c=/poppy/.test(sp)?[.05,.05,.04]:/chamomile/.test(sp)?[.85,.52,.04]:[.2,.1,.4]; else c=[L*.55,L*.85,L*.28]
    const s=x=>Math.round(255*Math.pow(Math.min(1,Math.max(0,x)),1/2.2)); m.c0.push(0,0,1,s(c[0])*65536+s(c[1])*256+s(c[2]))} const n=g.index?g.index.count:P.count; for(let k=0;k<n;k++)m.i.push(g.index?g.index.getX(k):k); return m}
  // en macollas, no de una en una
  const copia=(m,n,semilla)=>junta(Array.from({length:n},(_,k)=>{const h=x=>{const y=Math.sin((k+1)*x+semilla*7.7)*43758.5;return y-Math.floor(y)},a=h(12.9)*6.283,r=n>1?.05+.17*h(78.2):0,g=h(37.7)*6.283,e=.7+.45*h(9.1),cs=Math.cos(g),sn=Math.sin(g),q={...m,p:[...m.p],n:[...m.n]}; for(let v=0;v<m.p.length;v+=3){const [x,y,z]=m.p.slice(v,v+3),[i,j,w]=m.n.slice(v,v+3); q.p[v]=(cs*x+sn*z)*e+Math.cos(a)*r*(1+y); q.p[v+1]=y*e; q.p[v+2]=(cs*z-sn*x)*e+Math.sin(a)*r*(1+y); q.n[v]=cs*i+sn*w; q.n[v+2]=cs*w-sn*i} return q}))
  const lav=sp=='lavender',b=simplifica(saca('far'),lav?.75:.6,.05),c=lav?b:copia(b,8,v),l=lav?simplifica(b,.8,.05):copia(simplifica(b,.5,.2),6,v); modelos.push({nombre:sp+v,tipo:'flor',clips:{},cerca:guarda(c),lejos:guarda(l)}); console.log(sp,v,c.i.length/3,l.i.length/3,'tris')
}
const alto=filas.length,tex=new Float32Array(ancho*alto*4); filas.forEach((f,y)=>tex.set(f,y*ancho*4)); const h=new Uint16Array(tex.length); tex.forEach((x,i)=>h[i]=T.DataUtils.toHalfFloat(x))
const t=mete(h); fs.writeFileSync(SAL+'/vida.bin',zlib.gzipSync(Buffer.concat(trozos),{level:9})); fs.writeFileSync(SAL+'/vida.json',JSON.stringify({huesos:{ancho,alto,datos:t},bytes,fps:FPS,modelos})); console.log('huesos',ancho,'×',alto,'·',(fs.statSync(SAL+'/vida.bin').size/1e6).toFixed(2),'MB')
