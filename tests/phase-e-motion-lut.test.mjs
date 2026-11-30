import assert from 'node:assert/strict';
import { generateAdaptiveMotionSamples, sampleMotionTrack } from '../engine/modules/sprite/MotionLUT.js';
import { SpriteSimulationCoordinator3D } from '../engine/modules/sprite/SpriteSimulationCoordinator3D.js';
assert.equal(typeof SpriteSimulationCoordinator3D, 'function', 'adaptive LUT coordinator integration module loads');

const sample=t=>({p:[t*t,Math.sin(t),0],v:[2*t,Math.cos(t),0],q:[Math.cos(t/2),0,0,Math.sin(t/2)],w:[0,0,1],s:[1+t*.1,1,1]});
const boundaries=[0.25,0.5,0.75];
const samples=generateAdaptiveMotionSamples({sample,startTime:0,endTime:1,boundaries,positionTolerance:1e-4,velocityTolerance:1e-3,scaleTolerance:1e-5,rotationTolerance:1e-3,maxSamples:1000});
assert.deepEqual(boundaries.every(t=>samples.some(s=>s.t===t)),true,'mandatory boundaries retained exactly');
assert.equal(samples[0].t,0);assert.equal(samples.at(-1).t,1);
assert(samples.length>5,'curved trajectory should refine beyond mandatory points');
for(let i=1;i<samples.length;i++)assert(samples[i].t>samples[i-1].t,'timestamps strictly increase');

// Mandatory points take priority over the optional refinement budget.
const manyBoundaries=Array.from({length:12},(_,i)=>i/13);
const budgeted=generateAdaptiveMotionSamples({sample,startTime:0,endTime:1,boundaries:manyBoundaries,maxSamples:4});
assert(manyBoundaries.every(t=>budgeted.some(s=>s.t===t)),'budget cannot discard required boundaries');
assert(budgeted.length<=manyBoundaries.length+2,'optional refinement remains budget bounded');

// Adaptive output is consumable by the canonical track sampler.
const track={samples};
for(const t of [0.125,0.375,0.625,0.875]){
 const value=sampleMotionTrack(track,t,{interpolation:'linear'});
 assert(value.p.every(Number.isFinite));assert(value.q.every(Number.isFinite));
}
assert.throws(()=>generateAdaptiveMotionSamples({sample,startTime:1,endTime:0}),/Invalid adaptive sampling configuration/);
assert.throws(()=>generateAdaptiveMotionSamples({sample,startTime:0,endTime:1,maxSamples:1}),/Invalid adaptive sampling configuration/);
// Verify refinement, mandatory event boundaries, and bounded output on curved motion.
const curved=t=>({p:[t*t,Math.sin(t*3),0],v:[2*t,3*Math.cos(t*3),0],q:[Math.cos(t/2),0,0,Math.sin(t/2)],w:[0,0,1],s:[1,1,1]});
const adaptive=generateAdaptiveMotionSamples({sample:curved,startTime:0,endTime:1,boundaries:[.5],positionTolerance:.002,velocityTolerance:.02,scaleTolerance:.002,rotationTolerance:.02,maxSamples:32,interpolation:'hermite'});
assert(adaptive.length<=34,'optional refinement budget enforced');
assert(adaptive.some(s=>s.t===.5),'mandatory event boundary preserved');
console.log('Phase E Motion LUT adaptive sampling tests passed.');

// Collision events remain in the event stream, but do not force one LUT knot per contact.
const collisionCoordinator=new SpriteSimulationCoordinator3D({maxTicks:120,sampleEveryTicks:4,simulationId:'collision-compression-test',worldConfig:{fixedDt:1/120,gravity:[0,0,0],sleepDwell:0.25}});
const collisionResult=collisionCoordinator.run({bodies:[
 {id:'left',type:'dynamic',position:[-1.2,0,0],velocity:[2,0,0],radius:.5,restitution:1},
 {id:'right',type:'dynamic',position:[1.2,0,0],velocity:[-2,0,0],radius:.5,restitution:1}
]});
const collisionEvents=collisionResult.events.filter(e=>e.type==='collision');
assert(collisionEvents.length>0,'fixture should produce collision events');
assert(collisionResult.motionLUT.events.some(e=>e.type==='collision'),'collision events remain preserved in LUT metadata');
for(const track of collisionResult.motionLUT.tracks){
 const mandatoryCollisionTimes=collisionEvents.map(e=>e.time??e.t).filter(t=>track.samples.some(s=>s.t===t));
 assert(mandatoryCollisionTimes.length<collisionEvents.length,'collision times are no longer all mandatory LUT knots');
}
