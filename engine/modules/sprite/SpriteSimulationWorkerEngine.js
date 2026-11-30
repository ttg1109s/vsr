import { AuthoritativeSpriteSimulation } from './AuthoritativeSimulation.js';
import { createBezierTrajectory, createLinearPhysicsSegment } from './trajectory.js';
export const SPRITE_SIMULATION_DTO_VERSION=1;
function serializeSegment(s){
 if(s?.type==='bezier'){
  if(!Array.isArray(s.points)||s.points.length!==4)throw new TypeError('Bezier DTO requires four control points');
  return {type:'bezier',segmentId:s.segmentId,startTime:s.startTime,endTime:s.endTime,duration:s.duration,points:s.points.map((p,i)=>{if(!Array.isArray(p)||p.length!==3||p.some(v=>!Number.isFinite(v)))throw new TypeError(`Invalid Bezier control point ${i}`);return [...p];}),easingName:typeof s.easingName==='string'?s.easingName:'linear'};
 }
 if(s?.type==='physics'){
  for(const k of ['initialPosition','initialVelocity','acceleration'])if(!Array.isArray(s[k])||s[k].length!==3||s[k].some(v=>!Number.isFinite(v)))throw new TypeError(`Invalid physics field ${k}`);
  const vec=(v,k)=>{if(v==null)return null;if(!Array.isArray(v)||v.length!==3||v.some(n=>!Number.isFinite(n)))throw new TypeError(`Invalid ${k}`);return [...v];};
  return {type:'physics',segmentId:s.segmentId,startTime:s.startTime,endTime:s.endTime,duration:s.duration,initialPosition:[...s.initialPosition],initialVelocity:[...s.initialVelocity],acceleration:[...s.acceleration],linearDamping:s.linearDamping??0,finalPosition:vec(s.finalPosition,'finalPosition'),finalVelocity:vec(s.finalVelocity,'finalVelocity'),completion:s.completion??null};
 }
 throw new TypeError(`Unsupported Sprite trajectory ${String(s?.type)}`);
}
export function serializeSpriteSimulationInput({bodies,initialTrajectories,physicsByBody={},startTime=0}){
 if(!(initialTrajectories instanceof Map)||!Number.isFinite(startTime))throw new TypeError('Invalid Sprite simulation input');
 const trajectories=[...initialTrajectories].map(([id,t])=>[String(id),(t.type==='bezier-chain'?t.segments:(t.segments||[t])).map(serializeSegment)]);
 return {version:SPRITE_SIMULATION_DTO_VERSION,startTime,bodies:structuredClone(bodies),physicsByBody:structuredClone(physicsByBody),trajectories};
}
const easings={linear:t=>t,'ease-in':t=>t*t,ease_in:t=>t*t,'ease-out':t=>1-(1-t)*(1-t),ease_out:t=>1-(1-t)*(1-t),'ease-in-out':t=>t<.5?2*t*t:1-2*(1-t)*(1-t),ease_in_out:t=>t<.5?2*t*t:1-2*(1-t)*(1-t),sin_in:t=>1-Math.cos(t*Math.PI/2),sin_out:t=>Math.sin(t*Math.PI/2),sin_in_out:t=>-(Math.cos(Math.PI*t)-1)/2,step:t=>t>=1?1:0};
function reviveSegment(s){
 if(s.type==='physics'){
  const base=createLinearPhysicsSegment({segmentId:s.segmentId,startTime:s.startTime,duration:s.duration,position:s.initialPosition,velocity:s.initialVelocity,acceleration:s.acceleration});
  return {...base,...s,sample(time){const dt=Math.max(0,Math.min(s.duration,time-s.startTime));if(s.linearDamping>0&&s.acceleration.every(v=>Math.abs(v)<1e-12)){const f=(1-Math.exp(-s.linearDamping*dt))/s.linearDamping;return s.initialPosition.map((v,i)=>v+s.initialVelocity[i]*f);}return s.initialPosition.map((v,i)=>v+s.initialVelocity[i]*dt+.5*s.acceleration[i]*dt*dt);},velocity(time){const dt=Math.max(0,Math.min(s.duration,time-s.startTime));if(s.linearDamping>0&&s.acceleration.every(v=>Math.abs(v)<1e-12))return s.initialVelocity.map(v=>v*Math.exp(-s.linearDamping*dt));return s.initialVelocity.map((v,i)=>v+s.acceleration[i]*dt);}};
 }
 if(s.type==='bezier')return createBezierTrajectory({points:s.points,duration:s.duration,startTime:s.startTime,segmentId:s.segmentId,easing:easings[s.easingName]||easings.linear});
 throw new TypeError(`Unsupported Sprite simulation trajectory segment: ${String(s.type)}`);
}
function reviveTrajectory(list){
 const items=list.map(reviveSegment);if(items.length===1)return items[0];
 const startTime=Math.min(...items.map(s=>s.startTime)),endTime=Math.max(...items.map(s=>s.endTime));
 const at=t=>{let lo=0,hi=items.length;while(lo<hi){const m=(lo+hi)>>1;if(items[m].endTime+1e-12<t)lo=m+1;else hi=m;}return items[Math.min(lo,items.length-1)];};
 return {type:'bezier-chain',segments:items,startTime,endTime,duration:endTime-startTime,sample:t=>at(t).sample(t),velocity:t=>at(t).velocity(t)};
}
export function deserializeSpriteSimulationInput(dto){
 if(!dto||dto.version!==SPRITE_SIMULATION_DTO_VERSION||!Array.isArray(dto.trajectories)||!dto.bodies)throw new TypeError('Invalid Sprite simulation DTO');
 return {bodies:structuredClone(dto.bodies),physicsByBody:structuredClone(dto.physicsByBody||{}),startTime:dto.startTime,initialTrajectories:new Map(dto.trajectories.map(([id,list])=>[id,reviveTrajectory(list)]))};
}
export function serializeSpriteSimulationResult(r){return {...r,segments:[...r.segments].map(([id,list])=>[id,list.map(serializeSegment)]),finalPositions:[...r.finalPositions],positionsAtImpact:[...r.positionsAtImpact],velocitiesAtImpact:[...r.velocitiesAtImpact]};}
export function reviveSpriteSimulationResult(dto){
 if(!dto||!Array.isArray(dto.segments)||!Array.isArray(dto.finalPositions)||!Array.isArray(dto.positionsAtImpact)||!Array.isArray(dto.velocitiesAtImpact))throw new TypeError('Malformed Sprite simulation result DTO');
 return {...dto,segments:new Map(dto.segments.map(([id,list])=>[id,list.map(reviveSegment)])),finalPositions:new Map(dto.finalPositions),positionsAtImpact:new Map(dto.positionsAtImpact),velocitiesAtImpact:new Map(dto.velocitiesAtImpact)};
}
export {AuthoritativeSpriteSimulation};
