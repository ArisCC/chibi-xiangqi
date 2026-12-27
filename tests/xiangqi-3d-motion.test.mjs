import test from "node:test";
import assert from "node:assert/strict";
import {sampleBattleMotion} from "../app/domain/xiangqi3dMotion.js";
const roles=["general","advisor","elephant","horse","rook","cannon","soldier"];
const input={from:{x:1,y:5},to:{x:6,y:5},progress:0,capture:true};
test("cannon projectile impacts before casualty removal and before occupancy advances",()=>{
 const aim=sampleBattleMotion({...input,type:"cannon",progress:.1});
 assert.equal(aim.travel,0);assert.equal(aim.victimScale,1);
 const flight=sampleBattleMotion({...input,type:"cannon",progress:.3});
 assert.equal(flight.projectile.visible,true);assert.equal(flight.travel,0);assert.equal(flight.victimScale,1);
 const hit=sampleBattleMotion({...input,type:"cannon",progress:.5});
 assert.equal(hit.projectile.visible,false);assert.equal(hit.impact.visible,true);assert.equal(hit.travel,0);assert.ok(hit.victimScale<1);
 const advance=sampleBattleMotion({...input,type:"cannon",progress:.8});
 assert.ok(advance.travel>0);assert.equal(advance.phase,"advance");
});
test("every role, side direction and capture path lands exactly on its engine destination",()=>{
 for(const type of roles) for(const capture of [true,false])for(const to of [{x:6,y:5},{x:1,y:0},{x:0,y:9}]){
  const start=sampleBattleMotion({...input,type,capture,to,progress:0});
  const end=sampleBattleMotion({...input,type,capture,to,progress:1});
  assert.equal(start.x,input.from.x);assert.equal(start.y,input.from.y);
  assert.equal(end.x,to.x);assert.equal(end.y,to.y);assert.equal(end.lift,0);assert.equal(end.strike,0);assert.equal(end.phase,"settled");
 }
});
test("red and black attacks face their actual target, including lateral cannon captures",()=>{
 assert.equal(sampleBattleMotion({...input,type:"cannon",progress:.3}).facing,Math.PI/2);
 assert.equal(sampleBattleMotion({...input,type:"cannon",to:{x:0,y:5},progress:.3}).facing,-Math.PI/2);
 assert.equal(sampleBattleMotion({...input,type:"horse",to:{x:1,y:3},progress:.3}).facing,Math.PI);
});
test("casualties remain intact until melee contact and never reappear within the timeline",()=>{
 for(const type of roles.filter(r=>r!=="cannon")){
  assert.equal(sampleBattleMotion({...input,type,progress:.6}).victimScale,1);
  let scale=1;
  for(let p=.63;p<=1;p+=.01){const m=sampleBattleMotion({...input,type,progress:p});assert.ok(m.victimScale<=scale);scale=m.victimScale;}
 }
});
test("reduced-motion path suppresses limb cycles, recoil, flashing and impact particles",()=>{
 for(const type of roles)for(const progress of [.2,.4,.6,.8]){
  const m=sampleBattleMotion({...input,type,progress,reducedMotion:true});
  assert.equal(m.stride,0);assert.equal(m.lift,0);assert.equal(m.pitch,0);assert.equal(m.roll,0);assert.equal(m.strike,0);assert.equal(m.recoil,0);assert.equal(m.flash,0);assert.equal(m.projectile.visible,false);assert.equal(m.impact.visible,false);assert.equal(m.victimTilt,0);assert.equal(m.wheelAngle,0);
 }
});

test("short melee attacks stop outside the opponent before swinging",()=>{
 const from={x:4,y:4},to={x:5,y:4};
 for(const type of roles.filter(r=>r!=="cannon")){
  const m=sampleBattleMotion({type,from,to,progress:.6,capture:true});
  assert.ok(Math.hypot(m.x-to.x,m.y-to.y)>.6);assert.equal(m.stride,0);
 }
});
