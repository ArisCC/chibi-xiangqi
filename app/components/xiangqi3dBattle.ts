import * as THREE from "three";
import type { BoardAnimation, BoardPiece } from "./XiangqiBoardRenderer";
import { sampleBattleMotion } from "../domain/xiangqi3dMotion.js";
import { boardPointToWorld } from "../domain/xiangqi3dCoordinates.js";

type Motion = ReturnType<typeof sampleBattleMotion>;

export function resetPiecePose(model: THREE.Group) {
  const parts = model.userData.parts as Record<string, THREE.Group>;
  for(const part of Object.values(parts)) {
    part.position.fromArray(part.userData.restPosition);part.rotation.set(0,0,0);part.scale.setScalar(1);
  }
}

export function animatePiecePose(model: THREE.Group, piece: BoardPiece, motion: Motion) {
  const parts = model.userData.parts as Record<string, THREE.Group>;
  const body=parts.body;
  body.position.y += motion.lift;body.rotation.x=motion.pitch;body.rotation.z=motion.roll;
  const rotate=(name:string,angle:number)=>{if(parts[name])parts[name].rotation.x=angle;};
  if(piece.type === "horse" || piece.type === "elephant") {
    const scale=piece.type === "horse"?.65:.24;
    rotate("frontLeftLeg",motion.stride*scale);rotate("rearRightLeg",motion.stride*scale);
    rotate("frontRightLeg",-motion.stride*scale);rotate("rearLeftLeg",-motion.stride*scale);
    if(parts.tail)parts.tail.rotation.z=motion.stride*.35;
    if(parts.trunk)parts.trunk.rotation.x=-motion.strike*1.05;
  } else if(piece.type === "rook" || piece.type === "cannon") {
    for(let i=0;i<4;i++)rotate(`wheel${i}`,motion.wheelAngle);
    if(parts.barrel)parts.barrel.position.z-=motion.recoil;
  } else {
    rotate("leftLeg",motion.stride*.52);rotate("rightLeg",-motion.stride*.52);
    rotate("leftArm",-motion.stride*.42-motion.strike*.8);rotate("rightArm",motion.stride*.42-motion.strike*1.1);
    if(parts.weapon) {
      parts.weapon.rotation.x=-motion.strike*(piece.type === "advisor"?.4:1.3);
      parts.weapon.rotation.z=piece.type === "general"?-motion.strike*.85:motion.stride*.1;
      parts.weapon.position.z+=motion.strike*.22;
    }
  }
}

/** A reusable FX pool: no per-frame geometry allocations or unbounded particles. */
export function createBattleEffects() {
  const group=new THREE.Group();group.name="battle-effects";
  const glow=(color:number)=>new THREE.MeshBasicMaterial({color,transparent:true,opacity:1,depthWrite:false});
  const ball=new THREE.Mesh(new THREE.SphereGeometry(.16,12,8),new THREE.MeshStandardMaterial({color:0x272a23,emissive:0xc66727,emissiveIntensity:1.6,roughness:.65}));
  const trail=Array.from({length:5},()=>{const spark=new THREE.Mesh(new THREE.SphereGeometry(.045,8,6),glow(0xffc57c));group.add(spark);return spark;});
  const flash=new THREE.Mesh(new THREE.SphereGeometry(.22,12,8),glow(0xffd786));
  const impact=new THREE.Mesh(new THREE.RingGeometry(.24,.36,32),glow(0xffd88d));impact.rotation.x=-Math.PI/2;
  const slash=new THREE.Mesh(new THREE.RingGeometry(.3,.39,32,1,0,Math.PI*1.3),glow(0xffe3a3));
  const sparks=Array.from({length:10},(_,i)=>{
    const spark=new THREE.Mesh(new THREE.IcosahedronGeometry(i%2?.045:.065,0),glow(i%2?0xffca78:0xdcc99d));group.add(spark);return spark;
  });
  const dust=Array.from({length:6},()=>{const puff=new THREE.Mesh(new THREE.SphereGeometry(.13,8,6),glow(0xbeb58d));group.add(puff);return puff;});
  group.add(ball,flash,impact,slash);group.visible=false;
  const update=(animation:BoardAnimation|null|undefined, actor:BoardPiece|undefined, motion:Motion|null, reduced:boolean)=>{
    group.visible=!!animation&&!!actor&&!!motion&&!reduced;
    for(const child of group.children)child.visible=false;
    if(!group.visible||!animation||!actor||!motion)return;
    const from=boardPointToWorld(animation.from),to=boardPointToWorld(animation.to);
    const dx=to.x-from.x,dz=to.z-from.z,distance=Math.max(.001,Math.hypot(dx,dz));
    if(motion.projectile.visible) {
      const q=motion.projectile.progress;
      ball.visible=true;ball.position.set(THREE.MathUtils.lerp(from.x+dx/distance*.48,to.x,q),.59+motion.projectile.height,THREE.MathUtils.lerp(from.z+dz/distance*.48,to.z,q));
      ball.rotation.x=q*12;
      for(let i=0;i<trail.length;i++) {
        const t=Math.max(0,q-(i+1)*.027),spark=trail[i];spark.visible=q>(i+1)*.027;
        spark.position.set(THREE.MathUtils.lerp(from.x+dx/distance*.48,to.x,t),.59+Math.sin(t*Math.PI)*Math.min(1.65,distance*.3),THREE.MathUtils.lerp(from.z+dz/distance*.48,to.z,t));
        spark.scale.setScalar(1-i*.13);(spark.material as THREE.MeshBasicMaterial).opacity=1-i*.15;
      }
    }
    if(motion.flash>0) {
      flash.visible=true;flash.position.set(from.x+dx/distance*.47,.54,from.z+dz/distance*.47);
      flash.scale.setScalar(motion.flash*1.7);(flash.material as THREE.MeshBasicMaterial).opacity=motion.flash;
    }
    if(motion.strike>.05 && actor.type!="cannon") {
      slash.visible=true;slash.position.set(to.x,.65,to.z);slash.rotation.set(-.45,motion.facing,-motion.strike*1.5);slash.scale.setScalar(.8+motion.strike*.5);
      (slash.material as THREE.MeshBasicMaterial).opacity=motion.strike*.8;
    }
    if(motion.impact.visible) {
      const q=motion.impact.progress;
      impact.visible=true;impact.position.set(to.x,.09,to.z);impact.scale.setScalar(1+q*2.5);(impact.material as THREE.MeshBasicMaterial).opacity=1-q;
      for(let i=0;i<sparks.length;i++) {
        const spark=sparks[i],angle=i/sparks.length*Math.PI*2;
        spark.visible=true;spark.position.set(to.x+Math.cos(angle)*q*.8,.2+Math.sin(q*Math.PI)*(.35+i%3*.12),to.z+Math.sin(angle)*q*.8);
        spark.scale.setScalar(1-q*.6);(spark.material as THREE.MeshBasicMaterial).opacity=1-q;
      }
    }
    if(motion.travel>.01 && motion.travel<.99 && Math.abs(motion.stride)>.1) {
      for(let i=0;i<dust.length;i++) {
        const puff=dust[i];puff.visible=true;
        const q=(motion.travel*4+i/dust.length)%1;
        puff.position.set(motion.x-4-dx/distance*q*.5+Math.sin(i*3)*.12,.08+q*.1,motion.y-4.5-dz/distance*q*.5+Math.cos(i*3)*.12);
        puff.scale.setScalar(.5+q);(puff.material as THREE.MeshBasicMaterial).opacity=(1-q)*.2;
      }
    }
  };
  return {group,update};
}
