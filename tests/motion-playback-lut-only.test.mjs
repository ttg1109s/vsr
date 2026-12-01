import assert from 'node:assert/strict';
import { serializeMotionLUT } from '../engine/protocol/MotionLUTProtocol.js';
import { serializeMotionPlayback, validateMotionPlaybackProtocol } from '../engine/protocol/MotionPlaybackProtocol.js';
import { normalizeSpriteProtocol } from '../engine/protocol/SpriteProtocol.js';
import { serializeMotionLifecycle, validateMotionLifecycleProtocol } from '../engine/protocol/MotionLifecycleProtocol.js';
import { finalizeMotionLifecycle } from '../engine/modules/sprite/motion/lifecycle/MotionLifecycleFinalizer.js';
import { createSpriteMotionPlaybackPlayer, getSpriteMotionPlaybackAck } from '../engine/client/adapters/JsonClientMotion.js';

const lut=serializeMotionLUT({simulationId:'sim-1',startTime:0,endTime:1,sampling:{mode:'adaptive',interpolation:'hermite'},tracks:[{bodyId:'sprite-1',samples:[{t:0,p:[0,0,0],v:[1,0,0],q:[1,0,0,0],w:[0,0,0],s:[1,1,1]},{t:1,p:[1,0,0],v:[1,0,0],q:[1,0,0,0],w:[0,0,0],s:[1,1,1]}]}],events:[],completion:{status:'completed'}});
const playback=serializeMotionPlayback({spriteId:'sprite-1',motionId:'m-1',trajectoryId:'t-1',motionLUT:lut,motionLifecycle:{lifecycleId:'m-1',status:'terminal',terminalReason:'authored_policy',interval:{startTime:0,endTime:1}},finalStates:{'sprite-1':{simulationTime:1,position:[1,0,0],velocity:[1,0,0],orientation:[1,0,0,0],angularVelocity:[0,0,0],scale:[1,1,1]}},startTime:0,endTime:1});
assert.equal(validateMotionPlaybackProtocol(playback),true);
assert.equal(Object.hasOwn(playback,'trajectories'),false,'client playback envelope excludes source trajectories');
assert.equal(Object.hasOwn(playback,'finalPositions'),false,'final position is not duplicated outside finalStates');
assert.equal(Object.hasOwn(playback,'impacts'),false,'collision events live in the Motion LUT only');
const player=createSpriteMotionPlaybackPlayer(playback);
assert.deepEqual(player.seek(.5)['sprite-1'].p,[.5,0,0]);
const ack=getSpriteMotionPlaybackAck(playback,1,['sprite-1']);
assert.equal(ack.command,undefined);assert.equal(ack.status,'completed');assert.deepEqual(ack.presentedTrackIds,['sprite-1']);
assert.throws(()=>getSpriteMotionPlaybackAck(playback,.99,['sprite-1']),/terminal presentation time/);
assert.throws(()=>getSpriteMotionPlaybackAck(playback,1,[]),/all required tracks/);
assert.throws(()=>normalizeSpriteProtocol({protocol:'vsr.sprite',protocolVersion:2,kind:'trajectory',trajectoryId:'old',trajectories:{},presentation:{}}),/Unsupported Sprite protocol/,'legacy trajectory protocol is rejected');
assert.throws(()=>validateMotionPlaybackProtocol({...playback,trajectories:{'sprite-1':[]}}),/forbidden legacy fields/);

const state={simulationTime:0,state:{position:[0,0,0],velocity:[1,0,0],orientation:[1,0,0,0],angularVelocity:[0,0,0],scale:[1,1,1]},body:{},collider:{},world:{},contactState:{supported:false,contacts:[]},context:{bodyId:'sprite-1'}};
const lifecycle=serializeMotionLifecycle({lifecycleId:'life-1',status:'terminal',terminalReason:'authored_policy',interval:{startTime:0,endTime:1},stateAtStart:state,stateAtEnd:{...state,simulationTime:1,state:{...state.state,position:[1,0,0]}},phases:[{phaseId:'phase-1',phaseType:'authored',status:'completed',interval:{startTime:0,endTime:1},stateAtStart:state,stateAtEnd:{...state,simulationTime:1,state:{...state.state,position:[1,0,0]}},events:[],terminal:{reason:'authored_policy'},continuation:{required:false}}]});
assert.equal(lifecycle.protocolVersion,5);
assert.equal(validateMotionLifecycleProtocol(lifecycle),true);
assert.throws(()=>validateMotionLifecycleProtocol({...lifecycle,canonicalMotionLUT:lut}),/must not embed Motion LUT/);
assert.throws(()=>validateMotionLifecycleProtocol({...lifecycle,phases:[{...lifecycle.phases[0],trajectory:{samples:[]}}]}),/must not carry source trajectory/);

const rawLifecycle={...lifecycle,phases:[{...lifecycle.phases[0],trajectory:{samples:[{bodyId:'sprite-1',t:0,p:[0,0,0],v:[1,0,0],q:[1,0,0,0],w:[0,0,0],s:[1,1,1],state:'awake'},{bodyId:'sprite-1',t:1,p:[1,0,0],v:[1,0,0],q:[1,0,0,0],w:[0,0,0],s:[1,1,1],state:'awake'}]}}]};
const finalized=finalizeMotionLifecycle(rawLifecycle);
assert.equal(Object.hasOwn(finalized.lifecycle.phases[0],'trajectory'),false,'lifecycle transport strips source trajectory samples');
assert.equal(finalized.motionLUT.tracks.some(track=>track.bodyId==='sprite-1'),true,'Motion LUT retains the client playback samples');


console.log('Motion-LUT-only playback protocol tests passed.');
