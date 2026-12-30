import {NodeIO} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,flatten,join,prune,simplify,weld,dequantize,textureCompress,getBounds} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer'; import sharp from 'sharp'; import fs from 'fs';
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [S,OUT]=process.argv.slice(2);
const tris=d=>d.getRoot().listNodes().reduce((s,n)=>s+(n.getMesh()?n.getMesh().listPrimitives().reduce((a,p)=>a+((p.getIndices()||p.getAttribute('POSITION')).getCount()/3),0):0),0)|0;
const sinCompresion=d=>{for(const e of d.getRoot().listExtensionsUsed()) if(/meshopt|quantization/i.test(e.extensionName)) e.dispose();};
async function guarda(d,f,info=''){sinCompresion(d);await io.write(f,d);console.log(f.split('/').pop(),tris(d),'tris',d.getRoot().listMaterials().length,'mat',(fs.statSync(f).size/1e6).toFixed(2)+'MB',info);}
// --- árboles
for(const a of ['pinsapo','pino_pinonero','liquidambar']) for(const lod of ['medio']){
  const d=await io.read(`${S}/src/vendor/mundos/glb/arboles/${a}.glb`); const r=d.getRoot();
  for(const n of r.listNodes()) if(n.getMesh()&&(/_medio$/.test(n.getName())!=(lod=='medio'))) n.dispose();
  await d.transform(prune(),dequantize(),flatten(),join({keepNamed:false}),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:88}));
  await guarda(d,`${OUT}/arboles/${a}.glb`,JSON.stringify(getBounds(r.listScenes()[0])));
}
// --- Poly Haven
for(const [a,ratio,err,tam] of [['rock_moss_set_01',.12,.05,1024],['namaqualand_boulder_02',.03,.05,1024],['fern_02',1,0,1024],['shrub_03',1,0,1024],['grass_medium_01',1,0,1024]]){
  const p=`${S}/ph/${a}/${a}_1k.gltf`; if(!fs.existsSync(p)) continue;
  const d=await io.read(p); await d.transform(dequantize(),flatten(),weld(),...(ratio<1?[simplify({simplifier:MeshoptSimplifier,ratio,error:err})]:[]),prune({keepAttributes:true}),d=>{if(/fern|shrub|grass/.test(a)) for(const m of d.getRoot().listMaterials()) m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setAlphaMode('OPAQUE');} /* su color va aparte, con transparencia: texturas.py */,prune({keepAttributes:true}),textureCompress({encoder:sharp,targetFormat:'webp',resize:[tam,tam],quality:88}));
  await guarda(d,`${OUT}/naturaleza/${a}.glb`,d.getRoot().listNodes().filter(n=>n.getMesh()).map(n=>n.getName()+':'+n.getMesh().listPrimitives().reduce((s,p)=>s+p.getIndices().getCount()/3,0)).join(' '));
}
