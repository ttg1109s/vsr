import assert from 'node:assert/strict';
import { buildSweptBroadphasePairs, createIncrementalBroadphase } from '../engine/modules/sprite/Broadphase3D.js';
import { canRejectSweptSpherePair3D, findCCDImpact3D } from '../engine/modules/sprite/CCD3D.js';

function bruteForceReference(bodies, dt) {
  const entries=[...bodies.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(body=>{
    const collider=body.collider,offset=collider?.offset||[0,0,0],offsetRadius=Math.hypot(...offset);
    let radius=null,plane=false;
    if(collider?.type==='sphere'&&Number.isFinite(collider.radius)&&collider.radius>0)radius=collider.radius+offsetRadius;
    else if(collider?.type==='ellipsoid'&&Array.isArray(collider.radii)&&collider.radii.every(x=>Number.isFinite(x)&&x>0))radius=Math.hypot(...collider.radii)+offsetRadius;
    else if(collider?.type==='box'&&Array.isArray(collider.halfExtents)&&collider.halfExtents.every(x=>Number.isFinite(x)&&x>0))radius=Math.hypot(...collider.halfExtents)+offsetRadius;
    else if(collider?.type==='plane'&&Array.isArray(collider.normal)&&collider.normal.every(Number.isFinite)&&Number.isFinite(collider.offset))plane=true;
    const fallback=(radius===null&&!plane)||!!body.physicalStateSampler;
    const moving=(body.type==='dynamic'&&body.awake)||body.type==='kinematic';
    const end=moving?body.position.map((x,i)=>x+body.velocity[i]*dt):body.position;
    const bounds=radius!==null?{min:body.position.map((x,i)=>Math.min(x,end[i])-radius),max:body.position.map((x,i)=>Math.max(x,end[i])+radius)}:null;
    return{body,plane,fallback,bounds};
  });
  const pairs=[];
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
    const A=entries[i],B=entries[j],a=A.body,b=B.body;
    if(!a.collisionEnabled||!b.collisionEnabled||(a.type==='static'&&b.type==='static'))continue;
    let conservative=A.fallback||B.fallback||A.plane||B.plane;
    if(!conservative&&A.bounds&&B.bounds)conservative=A.bounds.min.every((x,k)=>x<=B.bounds.max[k]&&A.bounds.max[k]>=B.bounds.min[k]);
    if(conservative)pairs.push([a.id,b.id]);
  }
  return pairs;
}


const pairSet = pairs => pairs.map(([a,b]) => `${a}\0${b}`).sort();
const expectParity = (index, bodies, dt, label) => {
  const actual = index.getPairs();
  const reference = buildSweptBroadphasePairs(bodies, { dt, orderedBodyIds:[...bodies.keys()].sort() });
  const brute=bruteForceReference(bodies,dt);
  assert.deepEqual(pairSet(actual), pairSet(reference), label+': incremental vs full rebuild');
  assert.deepEqual(pairSet(reference), pairSet(brute), label+': full rebuild vs brute force');
};

function body(id, x, {
  type='dynamic', velocity=[0,0,0], awake=true, collisionEnabled=true,
  collider={type:'sphere',radius:1,offset:[0,0,0]}, ccd=false, physicalStateSampler=null
}={}) {
  return {id,type,position:[x,0,0],velocity,orientation:[1,0,0,0],angularVelocity:[0,0,0],
    awake,collisionEnabled,collider,ccd,physicalStateSampler};
}

const bodies = new Map([
  ['a',body('a',0,{velocity:[1,0,0]})],
  ['b',body('b',1.5,{velocity:[-1,0,0]})],
  ['c',body('c',10,{type:'static',awake:false})],
  ['d',body('d',20,{type:'kinematic',velocity:[0.25,0,0]})],
  ['e',body('e',40,{collider:{type:'box',halfExtents:[2,1,1],offset:[0,0,0]}})],
  ['f',body('f',50,{collider:{type:'plane',normal:[0,1,0],offset:0}})],
  ['g',body('g',60,{physicalStateSampler:()=>({position:[60,0,0]})})],
  ['h',body('h',70,{collider:{type:'sphere',radius:100,offset:[0,0,0]}})]
]);

// Exact swept-sphere relative-motion rejection must only reject pairs
// whose relative trajectories provably have no contact root in the interval.
const sphereBody=(id,position,velocity,radius=1)=>({
 id,type:'dynamic',position,velocity,orientation:[1,0,0,0],angularVelocity:[0,0,0],
 collider:{type:'sphere',radius,offset:[0,0,0]},awake:true,collisionEnabled:true
});
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('left',[0,0,0],[1,0,0]),sphereBody('right',[10,0,0],[1,0,0]),1
),true,'equal-velocity separated spheres cannot collide');
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('left',[0,0,0],[10,0,0]),sphereBody('right',[10,0,0],[-10,0,0]),1
),false,'head-on spheres must remain CCD candidates');
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('left',[0,0,0],[0,0,0]),sphereBody('right',[1.5,0,0],[0,0,0]),1
),false,'initially overlapping spheres must not be pruned');
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('left',[0,0,0],[10,0,0]),sphereBody('right',[10,3,0],[-10,0,0]),1
),true,'separated trajectories with a negative discriminant can be pruned');
assert.equal(canRejectSweptSpherePair3D(
 {...sphereBody('left',[0,0,0],[10,0,0]),collider:{type:'box',halfExtents:[1,1,1]}},
 sphereBody('right',[10,0,0],[-10,0,0]),1
),false,'unsupported shape pairs must fall back to CCD');

// Deterministic property coverage: if the helper prunes, sampled relative
// trajectories must remain outside the combined sphere radius for [0, dt].
let pruneSeed=0xD04CC;
const pruneRandom=()=>{pruneSeed=(pruneSeed*1664525+1013904223)>>>0;return pruneSeed/0x100000000;};
for(let i=0;i<1000;i++){
 const p=[(pruneRandom()-.5)*30,(pruneRandom()-.5)*30,(pruneRandom()-.5)*30];
 const v=[(pruneRandom()-.5)*30,(pruneRandom()-.5)*30,(pruneRandom()-.5)*30];
 const radiusA=.1+pruneRandom()*2,radiusB=.1+pruneRandom()*2,interval=pruneRandom()*2;
 const a=sphereBody('pa',[0,0,0],[0,0,0],radiusA),b=sphereBody('pb',p,v,radiusB);
 if(canRejectSweptSpherePair3D(a,b,interval)){
  for(let k=0;k<=256;k++){
   const t=interval*k/256,position=p.map((x,j)=>x+v[j]*t);
   assert(Math.hypot(...position)>radiusA+radiusB-1e-9,
    'pruned relative trajectory must not intersect combined sphere');
  }
 }
}
// Near-tangent trajectories are conservatively retained.
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('ta',[0,0,0],[0,0,0]),sphereBody('tb',[5,2,0],[-5,0,0]),1
),false,'tangent/near-tangent candidate must not be pruned');
assert.equal(canRejectSweptSpherePair3D(
 sphereBody('long-a',[0,0,0],[0,0,0]),sphereBody('long-b',[10,0,0],[-1e-8,0,0]),1e10
),false,'tiny relative velocity over a long interval may still collide');

const dt=1;
const index=createIncrementalBroadphase(bodies,{dt,cellSize:4,maxCellsPerBody:128});
expectParity(index,bodies,dt,'initial parity');

for(let step=0;step<25;step++){
  const id=['a','b','d','e'][step%4];
  const b=bodies.get(id);
  b.position[0]+=(step%2?2.75:-3.5);
  b.velocity[0]+=(step%3===0?0.2:-0.1);
  index.invalidate([id]);
  expectParity(index,bodies,dt,`movement/velocity invalidation ${step}`);
}

bodies.get('a').collisionEnabled=false;
index.invalidate(['a']);
expectParity(index,bodies,dt,'collisionEnabled change');
bodies.get('a').collisionEnabled=true;
bodies.get('c').type='dynamic';
bodies.get('c').awake=true;
index.invalidate(['a','c']);
expectParity(index,bodies,dt,'collision type/filter changes');

const added=body('new-body',2.25,{velocity:[0.5,0,0]});
index.addBody(added);
expectParity(index,bodies,dt,'addBody lifecycle');
index.removeBody('new-body');
expectParity(index,bodies,dt,'removeBody lifecycle');

const changedDt=0.35;
const horizonPairs=index.update({dt:changedDt});
assert.deepEqual(pairSet(horizonPairs),pairSet(buildSweptBroadphasePairs(bodies,{dt:changedDt,orderedBodyIds:[...bodies.keys()].sort()})),'changed dt rebuild parity');
expectParity(index,bodies,changedDt,'dt rebuild state parity');

index.invalidate(['a','b']);
expectParity(index,bodies,changedDt,'local update after dt rebuild');


let seed=0x12345678;
const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/0x100000000;};
const randomBodies=new Map();
for(let i=0;i<120;i++){
 const id='r'+String(i).padStart(3,'0');
 randomBodies.set(id,body(id,(random()-0.5)*160,{velocity:[(random()-0.5)*12,0,(random()-0.5)*6],collider:{type:'sphere',radius:0.3+random()*2,offset:[0,0,0]}}));
}
const randomIndex=createIncrementalBroadphase(randomBodies,{dt:0.75,cellSize:5,maxCellsPerBody:256});
expectParity(randomIndex,randomBodies,0.75,'seeded random initial scene');
for(let step=0;step<80;step++){
 const id='r'+String(Math.floor(random()*120)).padStart(3,'0'),b=randomBodies.get(id);
 b.position[0]+=(random()-0.5)*5;b.position[2]+=(random()-0.5)*4;
 b.velocity[0]+=(random()-0.5)*2;b.velocity[2]+=(random()-0.5)*2;
 randomIndex.invalidate([id]);
 expectParity(randomIndex,randomBodies,0.75,`seeded random update ${step}`);
}


const benchmarkBodies=new Map();
for(let i=0;i<240;i++){
 const id='bench'+String(i).padStart(3,'0');
 benchmarkBodies.set(id,body(id,(i%20)*6+Math.floor(i/20)*0.2,{velocity:[0.1,0,0],collider:{type:'sphere',radius:0.8,offset:[0,0,0]}}));
}
const benchmarkIndex=createIncrementalBroadphase(benchmarkBodies,{dt:1,cellSize:4,maxCellsPerBody:256});
const benchmarkRounds=40,benchmarkTarget=benchmarkBodies.get('bench000');
let fullMs=0,incrementalMs=0;
for(let i=0;i<benchmarkRounds;i++){
 benchmarkTarget.position[0]+=0.05;
 let start=performance.now();
 buildSweptBroadphasePairs(benchmarkBodies,{dt:1,cellSize:4,maxCellsPerBody:256,orderedBodyIds:[...benchmarkBodies.keys()].sort()});
 fullMs+=performance.now()-start;
 start=performance.now();
 benchmarkIndex.invalidate(['bench000']);
 incrementalMs+=performance.now()-start;
}
expectParity(benchmarkIndex,benchmarkBodies,1,'benchmark scene final parity');
console.log(`Broadphase microbenchmark (${benchmarkBodies.size} bodies, ${benchmarkRounds} updates): full rebuild ${fullMs.toFixed(2)}ms; incremental single-body invalidation ${incrementalMs.toFixed(2)}ms; ratio ${(fullMs/Math.max(incrementalMs,0.001)).toFixed(2)}x. No performance threshold is asserted.`);



// Phase D CCD candidate benchmark: compare full solver scan with conservative
// pruning on a deterministic synthetic sphere-pair workload. This is diagnostic;
// CI reports timings but does not enforce a speed threshold.
const ccdBenchmarkPairs=[];
for(let i=0;i<500;i++){
 const x=i*12;
 const a=sphereBody('ca'+i,[x,0,0],[0,0,0],1);
 // 20% are actual swept collision candidates; the rest have no possible hit.
 const hit=i%5===0;
 const b=sphereBody('cb'+i,[x+(hit?5:8),hit?0:3,0],[hit?-5:-2,0,0],1);
 ccdBenchmarkPairs.push([a,b,1]);
}
let baselineImpactCalls=0,prunedImpactCalls=0,prunedPairs=0;
const ccdRounds=5;
let ccdBaselineMs=0,ccdPrunedMs=0;
for(let round=0;round<ccdRounds;round++){
 let start=performance.now();
 for(const [a,b,dt] of ccdBenchmarkPairs){findCCDImpact3D(a,b,dt);baselineImpactCalls++;}
 ccdBaselineMs+=performance.now()-start;
 start=performance.now();
 for(const [a,b,dt] of ccdBenchmarkPairs){
  if(canRejectSweptSpherePair3D(a,b,dt)){prunedPairs++;continue;}
  findCCDImpact3D(a,b,dt);prunedImpactCalls++;
 }
 ccdPrunedMs+=performance.now()-start;
}
assert.equal(baselineImpactCalls,ccdBenchmarkPairs.length*ccdRounds,'baseline benchmark scans every pair');
assert.equal(prunedImpactCalls,baselineImpactCalls-prunedPairs,'pruned benchmark calls CCD only for retained pairs');
console.log(`Phase D CCD benchmark (${ccdBenchmarkPairs.length} pairs x ${ccdRounds} rounds): baseline solver calls ${baselineImpactCalls}; pruned solver calls ${prunedImpactCalls}; rejected ${prunedPairs} (${(100*prunedPairs/baselineImpactCalls).toFixed(1)}%); baseline ${ccdBaselineMs.toFixed(2)}ms; prune+solver ${ccdPrunedMs.toFixed(2)}ms; ratio ${(ccdBaselineMs/Math.max(ccdPrunedMs,0.001)).toFixed(2)}x. Diagnostic only; no performance threshold.`);

// CCD integration regressions: ensure incremental invalidation does not permit tunneling.
const { RigidBodyWorld3D } = await import('../engine/modules/sprite/RigidBodyWorld3D.js');
const fastWorld=new RigidBodyWorld3D({fixedDt:1,gravity:[0,0,0],velocityIterations:12,positionIterations:0});
fastWorld.addBody({id:'fast',type:'dynamic',position:[0,0,0],velocity:[10,0,0],radius:0.5,ccd:true,restitution:1});
fastWorld.addBody({id:'wall',type:'static',position:[5,0,0],radius:0.5,restitution:1});
fastWorld.step(1);
const fastBody=fastWorld.getBody('fast');
assert(fastWorld.events.some(event=>event.type==='collision'&&event.ccd),'high-speed sphere should report CCD collision');
assert(fastBody.position[0]<0.25,'high-speed sphere should rebound instead of tunneling through the wall');

const chainWorld=new RigidBodyWorld3D({fixedDt:1,gravity:[0,0,0],velocityIterations:12,positionIterations:0});
chainWorld.addBody({id:'chain-a',type:'dynamic',position:[0,0,0],velocity:[12,0,0],radius:0.5,ccd:true,restitution:1});
chainWorld.addBody({id:'chain-b',type:'dynamic',position:[4,0,0],velocity:[0,0,0],radius:0.5,ccd:true,restitution:1});
chainWorld.addBody({id:'chain-wall',type:'static',position:[8,0,0],radius:0.5,restitution:1});
chainWorld.step(1);
assert(chainWorld.events.filter(event=>event.type==='collision').length>=1,'impact chain should produce collision events');
assert(chainWorld.getBody('chain-a').position[0]<4,'impact chain should not allow the first body to tunnel');

console.log('Phase C broadphase parity tests passed.');
