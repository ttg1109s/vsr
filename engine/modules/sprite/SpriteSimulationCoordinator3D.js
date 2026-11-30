import { RigidBodyWorld3D } from './RigidBodyWorld3D.js';
import { serializeSpriteSimulation, serializeMotionLUT } from '../../protocol/JsonProtocol.js';
import { normalizeScenarioSpritePhysics } from './SpritePhysicsConfig.js';
import { generateAdaptiveMotionSamples, sampleMotionTrack } from './MotionLUT.js';
/** Runs an authoritative fixed-step 3D (or constrained 2D) Sprite simulation to natural completion or watchdog failure. */
export class SpriteSimulationCoordinator3D {
 constructor({world=null,worldConfig={},maxTicks=12000,sampleEveryTicks=1,simulationId='sprite-sim'}={}){if(!Number.isSafeInteger(maxTicks)||maxTicks<=0||!Number.isSafeInteger(sampleEveryTicks)||sampleEveryTicks<=0)throw new TypeError('maxTicks and sampleEveryTicks must be positive integers');this.world=world||new RigidBodyWorld3D(worldConfig);this.maxTicks=maxTicks;this.sampleEveryTicks=sampleEveryTicks;this.simulationId=String(simulationId);}
 static fromScenario(input,options={}){
  const scenarioLike=input&&typeof input==='object'&&input.sprite&&input.config;
  const spriteDefinitions=scenarioLike?input.sprite:input;
  const worldConfig=scenarioLike?(input.config.physicsWorld||{}):(options.worldConfig||{});
  const normalized=normalizeScenarioSpritePhysics(spriteDefinitions,worldConfig);
  return new SpriteSimulationCoordinator3D({...options,worldConfig:normalized.worldConfig}).run({bodies:normalized.bodies,scheduledImpulses:options.scheduledImpulses||[],initialTime:options.initialTime||0});
 }
 runScenario(input,{scheduledImpulses=[],initialTime=0,worldConfig:providedWorldConfig={}}={}){
  const scenarioLike=input&&typeof input==='object'&&input.sprite&&input.config;
  const spriteDefinitions=scenarioLike?input.sprite:input;
  const worldConfig=scenarioLike?(input.config.physicsWorld||{}):providedWorldConfig;
  const normalized=normalizeScenarioSpritePhysics(spriteDefinitions,worldConfig);
  if(this.world.bodies.size)throw new Error('Coordinator world must be empty before scenario run');
  this.world=new RigidBodyWorld3D(normalized.worldConfig);
  return this.run({bodies:normalized.bodies,scheduledImpulses,initialTime});
 }
 run({bodies=[],scheduledImpulses=[],initialTime=0}={}){if(!Array.isArray(bodies)||!Array.isArray(scheduledImpulses)||!Number.isFinite(initialTime))throw new TypeError('Invalid coordinator input');if(this.world.bodies.size)throw new Error('Coordinator world must be empty before run');for(const body of bodies)this.world.addBody(body);for(const op of scheduledImpulses)this.world.scheduleImpulse(op);this.world.t=initialTime;this.world.syncPhysicalState?.(initialTime);const dt=this.world.config.fixedDt,samples=new Map([...this.world.bodies.keys()].map(id=>[id,[]]));const events=[];const sample=()=>{for(const b of this.world.snapshot())samples.get(b.id)?.push({t:this.world.t,position:b.position,orientation:b.orientation,pose:b.pose,physicalState:b.physicalState,velocity:b.velocity,angularVelocity:b.angularVelocity,awake:b.awake});};sample();let completion=null;for(let i=0;i<this.maxTicks;i++){const r=this.world.step();events.push(...r.events);if((this.world.tick%this.sampleEveryTicks)===0)sample();if(this.world.isSettled({includeKinematic:true})){completion={status:'natural-rest',reason:'all-dynamic-bodies-settled-and-no-pending-operations'};break;}}if(!completion)completion={status:'failed',reason:'watchdog-exceeded',watchdogExceeded:true};if(!samples.values().next().value?.length||samples.values().next().value.at(-1)?.t!==this.world.t)sample();const bodiesOut=this.world.snapshot(),trajectories=[...samples].map(([id,points])=>({bodyId:id,samples:points}));const payload=serializeSpriteSimulation({simulationId:this.simulationId,physicsVersion:'3d-native-constrained-v2',dimension:this.world.config.dimension,time:{tStart:initialTime,tEnd:this.world.t,fixedDt:dt,ticks:this.world.tick},bodies:bodiesOut,events,trajectories,diagnostics:{...this.world.lastDiagnostics,dimensionProfile:this.world.getDimensionProfile(),watchdogTicks:this.maxTicks},completion});const rawTracks=trajectories.map(t=>({bodyId:t.bodyId,samples:t.samples.map(s=>({t:s.t,p:s.position,v:s.velocity,q:s.orientation,w:s.angularVelocity,s:s.pose?.scale||[1,1,1],state:s.awake?'awake':'sleeping'}))}));
 const eventTimes=events.map(e=>e.time??e.t).filter(t=>Number.isFinite(t)&&t>=initialTime&&t<=this.world.t);
 const adaptiveTracks=rawTracks.map(track=>{const mandatory=[initialTime,this.world.t,...eventTimes];for(let i=1;i<track.samples.length;i++)if(track.samples[i].state!==track.samples[i-1].state)mandatory.push(track.samples[i].t);const exactSample=t=>sampleMotionTrack(track,t,{interpolation:'hermite'});return{bodyId:track.bodyId,samples:generateAdaptiveMotionSamples({sample:exactSample,velocity:t=>exactSample(t).v,startTime:initialTime,endTime:this.world.t,boundaries:mandatory,interpolation:'hermite',positionTolerance:1e-3,velocityTolerance:1e-2,scaleTolerance:1e-3,rotationTolerance:1e-3,maxSamples:4096})};});
 const motionLUT=serializeMotionLUT({simulationId:this.simulationId,startTime:initialTime,endTime:this.world.t,sampling:{mode:'adaptive',interpolation:'hermite',positionTolerance:1e-3,velocityTolerance:1e-2,scaleTolerance:1e-3,rotationTolerance:1e-3,maxSamples:4096,sourceSampleInterval:dt*this.sampleEveryTicks,authoritative:true},tracks:adaptiveTracks,events,completion,coordinateSystem:{dimension:this.world.config.dimension}});payload.motionLUT=motionLUT;return{payload,world:this.world,completion,events,trajectories,motionLUT};}
}
