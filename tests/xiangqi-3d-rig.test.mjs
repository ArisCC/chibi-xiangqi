import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
import {pathToFileURL} from 'node:url';
import {sampleBattleMotion} from '../app/domain/xiangqi3dMotion.js';
// Exercise the real Three.js model builder without a browser or label canvas.
const scratch=await fs.mkdtemp(new URL('../.3d-rig-test-',import.meta.url));
for(const [name,source] of [['scene','xiangqi3dScene.ts'],['battle','xiangqi3dBattle.ts']]){
 const input=await fs.readFile(new URL('../app/components/'+source,import.meta.url),'utf8');
 let output=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 output=output.replaceAll('../domain/xiangqi3dMotion.js','../app/domain/xiangqi3dMotion.js').replaceAll('../domain/xiangqi3dCoordinates.js','../app/domain/xiangqi3dCoordinates.js');
 await fs.writeFile(scratch+'/'+name+'.mjs',output);
}
const {createPieceModel,disposeObject}=await import(pathToFileURL(scratch+'/scene.mjs'));
const {animatePiecePose,resetPiecePose,createBattleEffects}=await import(pathToFileURL(scratch+'/battle.mjs'));
const motionInput={from:{x:1,y:5},to:{x:6,y:5},progress:.3,capture:false};
test('all seven real models retain articulated parts for both teams',()=>{
 for(const side of ['red','black'])for(const type of ['general','advisor','soldier','horse','elephant','rook','cannon']){
  const piece={id:side+type,side,type,position:{x:1,y:5}},model=createPieceModel(piece,false),parts=model.userData.parts;
  assert.ok(parts.body);
  const required=type==='horse'||type==='elephant'?['frontLeftLeg','frontRightLeg','rearLeftLeg','rearRightLeg']:type==='rook'||type==='cannon'?['wheel0','wheel1','wheel2','wheel3']:['leftLeg','rightLeg','leftArm','rightArm','weapon'];
  for(const name of required)assert.ok(parts[name],type+' '+name);
  const motion=sampleBattleMotion({...motionInput,type});animatePiecePose(model,piece,motion);
  assert.ok(required.some(name=>parts[name].rotation.x!==0));
  resetPiecePose(model);
  for(const part of Object.values(parts)){assert.equal(part.rotation.x,0);assert.equal(part.rotation.z,0);assert.deepEqual(part.position.toArray(),part.userData.restPosition);}
  disposeObject(model);
 }
});
test('cannon recoils along its barrel and restores its original joint position',()=>{
 const piece={id:'cannon',side:'red',type:'cannon',position:{x:1,y:5}},model=createPieceModel(piece,false);
 const before=model.userData.parts.barrel.position.z;
 animatePiecePose(model,piece,sampleBattleMotion({...motionInput,type:'cannon',progress:.2,capture:true}));
 assert.ok(model.userData.parts.barrel.position.z<before);resetPiecePose(model);assert.equal(model.userData.parts.barrel.position.z,before);disposeObject(model);
});
test('effect pool clears projectiles and particles when an action is reset',()=>{
 const fx=createBattleEffects(),piece={id:'cannon',side:'red',type:'cannon',position:{x:1,y:5}};
 const action={actorId:'cannon',from:motionInput.from,to:motionInput.to,capture:{targetId:'victim'}};
 fx.update(action,piece,sampleBattleMotion({...motionInput,type:'cannon',capture:true}),false);
 assert.equal(fx.group.visible,true);assert.ok(fx.group.children.some(c=>c.visible));
 fx.update(null,undefined,null,false);assert.equal(fx.group.visible,false);assert.ok(fx.group.children.every(c=>!c.visible));disposeObject(fx.group);
});
test.after(async()=>fs.rm(scratch,{recursive:true,force:true}));
