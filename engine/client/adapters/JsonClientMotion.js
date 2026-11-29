import { validateMotionLUTProtocol, validateMotionLifecycleProtocol } from '../../protocol/JsonProtocol.js';

const finiteMotion=n=>Number.isFinite(n);
const motionVec=(v,n,label)=>{if(!Array.isArray(v)||v.length!==n||!v.every(finiteMotion))throw new TypeError(label+' must be a finite vector');return v.slice();};
const motionNormQ=q=>{const a=motionVec(q,4,'quaternion'),m=Math.hypot(...a);if(m<1e-12)throw new TypeError('Quaternion must be non-zero');return a.map(x=>x/m);};
const motionLerp=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
function motionHermite(p0,v0,p1,v1,dt,u){const u2=u*u,u3=u2*u,h00=2*u3-3*u2+1,h10=u3-2*u2+u,h01=-2*u3+3*u2,h11=u3-u2;return p0.map((x,i)=>h00*x+h10*dt*v0[i]+h01*p1[i]+h11*dt*v1[i]);}
function motionHermiteDerivative(p0,v0,p1,v1,dt,u){const u2=u*u,h00=(6*u2-6*u)/dt,h10=3*u2-4*u+1,h01=(-6*u2+6*u)/dt,h11=3*u2-2*u;return p0.map((x,i)=>h00*x+h10*v0[i]+h01*p1[i]+h11*v1[i]);}
function sampleClientMotionTrack(track,time,{interpolation='linear'}={}){if(!track?.samples?.length||!finiteMotion(time))throw new TypeError('Track and finite time required');const a=track.samples;if(time<=a[0].t)return structuredClone(a[0]);if(time>=a.at(-1).t)return structuredClone(a.at(-1));let lo=0,hi=a.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(a[m].t<=time)lo=m;else hi=m;}const A=a[lo],B=a[hi],dt=B.t-A.t,u=(time-A.t)/dt;const p=interpolation==='hermite'&&A.v&&B.v?motionHermite(A.p,A.v,B.p,B.v,dt,u):motionLerp(A.p,B.p,u);const v=interpolation==='hermite'&&A.v&&B.v?motionHermiteDerivative(A.p,A.v,B.p,B.v,dt,u):A.v&&B.v?motionLerp(A.v,B.v,u):undefined;let q=B.q.slice(),qa=A.q.slice();if(qa.reduce((sum,x,i)=>sum+x*q[i],0)<0)q=q.map(x=>-x);const dot=qa.reduce((sum,x,i)=>sum+x*q[i],0);let rot;if(dot>.9995)rot=motionNormQ(motionLerp(qa,q,u));else{const theta=Math.acos(Math.max(-1,Math.min(1,dot))),sin=Math.sin(theta);rot=motionNormQ(qa.map((x,i)=>x*Math.sin((1-u)*theta)/sin+q[i]*Math.sin(u*theta)/sin));}return{t:time,p,v,q:rot,w:motionLerp(A.w,B.w,u),s:motionLerp(A.s,B.s,u),...(A.origin===B.origin&&A.origin!==undefined?{origin:A.origin}:{}),...(u<1?A.state!==undefined?{state:A.state}:{}:B.state!==undefined?{state:B.state}:{})};}
class ClientMotionLUTPlayer{constructor(lut){if(lut?.kind!=='motion-lut'||!Array.isArray(lut.tracks))throw new TypeError('Client motion player requires a motion-lut payload');this.lut=lut;this.time=lut.simulation.startTime;this.paused=false;}seek(t){const {startTime,endTime}=this.lut.simulation;if(!finiteMotion(t))throw new TypeError('Seek time must be finite');this.time=Math.max(startTime,Math.min(endTime,t));return this.sample(this.time);}sample(t=this.time){return Object.fromEntries(this.lut.tracks.map(track=>[track.bodyId,sampleClientMotionTrack(track,t,{interpolation:this.lut.sampling.interpolation})]));}pause(){this.paused=true;}resume(){this.paused=false;}reset(){this.time=this.lut.simulation.startTime;this.paused=false;return this.sample(this.time);}advance(delta){if(!finiteMotion(delta)||delta<0)throw new TypeError('advance delta must be non-negative');if(!this.paused)this.time=Math.min(this.lut.simulation.endTime,this.time+delta);return this.sample(this.time);}eventsAt(t,{epsilon=1e-6}={}){return this.lut.events.filter(e=>Math.abs((e.time??e.t)-t)<=epsilon);}}
\nexport function evaluateSpriteEasing(easing, progress) {
  const t = Math.max(0, Math.min(1, Number(progress) || 0));
  switch (easing) {
    case 'linear': return t;
    case 'ease_in': return t * t;
    case 'ease_out': return 1 - (1 - t) * (1 - t);
    case 'ease_in_out': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'sin_in': return 1 - Math.cos((t * Math.PI) / 2);
    case 'sin_out': return Math.sin((t * Math.PI) / 2);
    case 'sin_in_out': return -(Math.cos(Math.PI * t) - 1) / 2;
    case 'step': return t >= 1 ? 1 : 0;
    default: throw new TypeError(`Unsupported Sprite easing: ${String(easing)}`);
  }
}

export function sampleSpriteTransformTrajectoryV2(trajectory, simulationTime, fallback={rotate:0,scale:1,origin:'center'}) {
  const keys=trajectory?.transformTrajectory;
  const includeOrigin=Array.isArray(keys)&&keys.some(key=>Object.hasOwn(key,'origin'));
  const make=(rotate,scale,origin)=>includeOrigin?{rotate,scale,origin:origin||fallback.origin||'center'}:{rotate,scale};
  if(!Array.isArray(keys)||!keys.length)return make(Number(fallback.rotate||0),Number(fallback.scale||1),fallback.origin);
  const time=Math.max(0,Math.min(Number(simulationTime),trajectory.endTime));
  const right=keys.findIndex(key=>key.time>=time);
  if(right<=0)return make(keys[0].rotate,keys[0].scale,keys[0].origin);
  if(right<0)return make(keys.at(-1).rotate,keys.at(-1).scale,keys.at(-1).origin);
  const a=keys[right-1],b=keys[right],span=Math.max(1e-9,b.time-a.time),t=Math.max(0,Math.min(1,(time-a.time)/span));
  return make(a.rotate+(b.rotate-a.rotate)*t,a.scale+(b.scale-a.scale)*t,b.origin||a.origin);
}
export function sampleSpriteTrajectoryV2(trajectory, spriteId, simulationTime) {
  if (trajectory?.protocolVersion !== 2 || typeof trajectory.trajectoryId !== 'string' || !Array.isArray(trajectory.trajectories?.[spriteId])) throw new TypeError('Invalid authoritative Sprite trajectory v2.');
  const segments = trajectory.trajectories[spriteId];
  const time = Math.max(trajectory.startTime, Math.min(trajectory.endTime, Number(simulationTime)));
  const segment = [...segments].reverse().find(item => time >= item.startTime - 1e-9) || segments[0];
  if (!segment) throw new TypeError(`Trajectory ${spriteId} has no segments.`);
  const duration = Math.max(1e-9, segment.endTime - segment.startTime);
  const t = Math.max(0, Math.min(1, (time - segment.startTime) / duration));
  if (segment.type === 'bezier') {
    const u = evaluateSpriteEasing(segment.easing || 'linear', t), v=1-u;
    const p=segment.controlPoints;
    return [0,1,2].map(axis=>v*v*v*p[0][axis]+3*v*v*u*p[1][axis]+3*v*u*u*p[2][axis]+u*u*u*p[3][axis]);
  }
  if (segment.type === 'physics') {
    const dt=Math.max(0,Math.min(duration,time-segment.startTime));
    if(Number(segment.linearDamping)>0&&segment.acceleration.every(value=>Math.abs(value)<1e-12)){if(time>=segment.endTime-1e-9&&Array.isArray(segment.finalPosition))return [...segment.finalPosition];const k=Number(segment.linearDamping),factor=(1-Math.exp(-k*dt))/k;return segment.initialPosition.map((value,axis)=>value+segment.initialVelocity[axis]*factor);}
    if(time>=segment.endTime-1e-9&&Array.isArray(segment.finalPosition))return [...segment.finalPosition];
    return segment.initialPosition.map((value,axis)=>value+segment.initialVelocity[axis]*dt+0.5*segment.acceleration[axis]*dt*dt);
  }
  throw new TypeError(`Unsupported authoritative trajectory segment type: ${String(segment.type)}`);
}
export function getSpriteTrajectoryAck(trajectory, spriteId, presentedThroughTime, presentedSegmentIds) {
  if (trajectory?.protocolVersion !== 2 || !Array.isArray(trajectory.trajectories?.[spriteId])) throw new TypeError('Invalid authoritative Sprite trajectory v2.');
  const required=trajectory.presentation.requiredSegments;
  if(!Array.isArray(required)||required.some(id=>typeof id!=='string')||!Array.isArray(presentedSegmentIds)||presentedSegmentIds.some(id=>typeof id!=='string'))throw new TypeError('Trajectory segment presentation identities are invalid.');
  const lastSegmentId=trajectory.trajectories[spriteId].at(-1)?.segmentId;
  if(!lastSegmentId)throw new TypeError('Sprite trajectory has no terminal segment.');
  if(!required.every(id=>presentedSegmentIds.includes(id))||!presentedSegmentIds.includes(lastSegmentId))throw new TypeError('Cannot ACK a trajectory before all required segments are actually presented.');
  if(!Number.isFinite(presentedThroughTime)||presentedThroughTime<trajectory.endTime)throw new TypeError('Cannot ACK before terminal presentation time.');
  return {spriteId,motionId:trajectory.motionId,trajectoryId:trajectory.trajectoryId,status:'completed',lastSegmentId,presentedThroughTime,presentedSegmentIds:[...presentedSegmentIds]};
}

/** Host-side playback helper for canonical authoritative motion LUTs. */
export function createSpriteMotionLUTPlayer(payload){validateMotionLUTProtocol(payload);return new ClientMotionLUTPlayer(payload);}
export function sampleSpriteMotionLUT(payload,time){return createSpriteMotionLUTPlayer(payload).seek(time);}
export function validateSpriteMotionLifecycle(payload){validateMotionLifecycleProtocol(payload);return true;}
export function createSpriteMotionLifecyclePlayer(payload){validateMotionLifecycleProtocol(payload);if(payload.status!=='terminal'||!payload.canonicalMotionLUT)throw new TypeError('Motion lifecycle has no terminal canonical LUT yet.');return new ClientMotionLUTPlayer(payload.canonicalMotionLUT);}
export function sampleSpriteMotionLifecycle(payload,time){return createSpriteMotionLifecyclePlayer(payload).seek(time);}
