import assert from 'node:assert/strict';
import { serializeSpriteSimulationInput, deserializeSpriteSimulationInput, serializeSpriteSimulationResult } from '../engine/modules/sprite/SpriteSimulationWorkerEngine.js';
import { AuthoritativeSpriteSimulation } from '../engine/modules/sprite/AuthoritativeSimulation.js';
import { handleSpriteSimulationWorkerMessage, SPRITE_SIMULATION_PROTOCOL_VERSION } from '../engine/modules/sprite/SpriteSimulationWorker.js';
import { createLinearPhysicsSegment } from '../engine/modules/sprite/trajectory.js';

const input={bodies:[{id:'body-1',type:'dynamic',mass:1}],initialTrajectories:new Map([['body-1',createLinearPhysicsSegment({segmentId:'s1',startTime:0,duration:2,position:[0,1,2],velocity:[3,0,0],acceleration:[0,-9.8,0]})]]),physicsByBody:{'body-1':{gravity:[0,-9.8,0]}},startTime:0};
const dto=serializeSpriteSimulationInput(input);
const revived=deserializeSpriteSimulationInput(dto);
assert.equal(revived.startTime,0);
assert.equal(revived.initialTrajectories.size,1);
const trajectory=revived.initialTrajectories.get('body-1');
assert.deepEqual(trajectory.sample(1).map(v=>Math.round(v*1e10)/1e10),[3,-3.9,2]);
assert.deepEqual(trajectory.velocity(1).map(v=>Math.round(v*1e10)/1e10),[3,-9.8,0]);
assert.deepEqual(dto,serializeSpriteSimulationInput(revived));
// Synchronous and Worker handler must return equivalent authoritative result DTOs.
const bodies={'body-1':{radius:1,layer:0,collisionEnabled:false}};
const syncResult=new AuthoritativeSpriteSimulation().run({bodies,initialTrajectories:revived.initialTrajectories,physicsByBody:revived.physicsByBody,startTime:revived.startTime});
const workerResponse=handleSpriteSimulationWorkerMessage({protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'simulate',requestId:1,frameId:1,simulationVersion:1,options:{},input:dto});
assert.equal(workerResponse.type,'result');
const syncDto=serializeSpriteSimulationResult(syncResult);\nassert.deepEqual(workerResponse.result.finalPositions,syncDto.finalPositions);\nassert.deepEqual(workerResponse.result.segments,syncDto.segments);\nassert.deepEqual(workerResponse.result.collisions,syncDto.collisions);\nassert.equal(workerResponse.result.simulationStatus,syncDto.simulationStatus);\nassert.equal(workerResponse.result.collisionLimitReached,syncDto.collisionLimitReached);
console.log('Phase F DTO serialization/revival parity test passed.');
