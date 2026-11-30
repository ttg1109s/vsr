import test from 'node:test';
import assert from 'node:assert/strict';
import { SpritePerformanceRecorder, enableSpritePerformanceInstrumentation, getSpritePerformanceSnapshot, disableSpritePerformanceInstrumentation } from '../engine/modules/sprite/performance.js';
import { AuthoritativeSpriteSimulation } from '../engine/modules/sprite/AuthoritativeSimulation.js';
import { createLinearPhysicsSegment } from '../engine/modules/sprite/trajectory.js';
function sampleInput(){
 const segment=(id,p,v)=>createLinearPhysicsSegment({segmentId:id,startTime:0,duration:2,position:p,velocity:v,acceleration:[0,0,0]});
 return {bodies:{a:{id:'a',layer:0,radius:.5,collisionEnabled:true,isMotionOwner:true},b:{id:'b',layer:0,radius:.5,collisionEnabled:true,bodyType:'static'}},initialTrajectories:new Map([['a',segment('a',[0,0,0],[2,0,0])],['b',segment('b',[2,0,0],[0,0,0])]]),physicsByBody:{},startTime:0};
}
test('performance recorder aggregates bounded timing samples and counters',()=>{
 const recorder=new SpritePerformanceRecorder({enabled:true,maxSamples:2});recorder.record('stage',1);recorder.record('stage',3);recorder.record('stage',5);recorder.count('calls',2);const snap=recorder.snapshot();assert.equal(snap.timings.stage.count,2);assert.equal(snap.timings.stage.median,4);assert.equal(snap.timings.stage.p95,5);assert.equal(snap.counters.calls,2);recorder.snapshot({reset:true});assert.deepEqual(recorder.snapshot().timings,{});
});
test('instrumentation enable/disable is opt-in and engine scoped',()=>{const engine={};const recorder=enableSpritePerformanceInstrumentation(engine,{maxSamples:10});assert.strictEqual(getSpritePerformanceSnapshot(engine).enabled,true);disableSpritePerformanceInstrumentation(engine);assert.equal(getSpritePerformanceSnapshot(engine).enabled,false);assert.equal(recorder.enabled,false);});
test('authoritative simulation exposes stage timing and workload counters',()=>{
 const result=new AuthoritativeSpriteSimulation({subdivisions:16,maxCollisionEvents:4}).run(sampleInput());
 for(const key of ['broadphaseMs','ccdMs','resolveMs','finalSamplingMs','broadphaseRebuildCount','narrowphaseChecks','ccdIntervals','finalSamplingCount','trajectorySegmentCount'])assert.ok(key in result.profiler,key);
 assert.ok(result.profiler.broadphaseMs>=0);assert.ok(result.profiler.ccdMs>=0);assert.ok(result.profiler.finalSamplingMs>=0);assert.ok(result.profiler.broadphaseRebuildCount>=1);assert.ok(result.profiler.finalSamplingCount>=1);
});
