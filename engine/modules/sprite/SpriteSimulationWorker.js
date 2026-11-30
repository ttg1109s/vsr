import {AuthoritativeSpriteSimulation,deserializeSpriteSimulationInput,serializeSpriteSimulationResult} from './SpriteSimulationWorkerEngine.js';
export const SPRITE_SIMULATION_PROTOCOL_VERSION=1;
const now=()=>globalThis.performance?.now?.()??Date.now();
const byteLength=text=>typeof TextEncoder!=='undefined'?new TextEncoder().encode(text).length:text.length;
export function handleSpriteSimulationWorkerMessage(m){
 if(!m||m.protocolVersion!==SPRITE_SIMULATION_PROTOCOL_VERSION||m.type!=='simulate'||!Number.isSafeInteger(m.requestId)||!Number.isSafeInteger(m.frameId)||!Number.isSafeInteger(m.simulationVersion))throw new TypeError('Invalid Sprite simulation Worker message');
 const workerStart=now();
 const deserializeStart=now(),input=deserializeSpriteSimulationInput(m.input),deserializeInputMs=now()-deserializeStart;
 const simulationStart=now(),result=new AuthoritativeSpriteSimulation(m.options).run(input),executionMs=now()-simulationStart;
 result.profiler.workerExecutionMs=executionMs;
 result.profiler.workerSimulationMs=executionMs;
 const serializeResultStart=now(),serializedResult=serializeSpriteSimulationResult(result),serializeResultMs=now()-serializeResultStart;
 result.profiler.workerTransport={deserializeInputMs,executionMs,serializeResultMs,resultDtoBytes:byteLength(JSON.stringify(serializedResult)),mode:'worker'};
 result.profiler.workerTotalMs=now()-workerStart;
 const finalResult=serializeSpriteSimulationResult(result);
 return {protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'result',requestId:m.requestId,frameId:m.frameId,simulationVersion:m.simulationVersion,result:finalResult};
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function'&&typeof document==='undefined')self.addEventListener('message',e=>{const m=e.data;try{self.postMessage(handleSpriteSimulationWorkerMessage(m));}catch(error){self.postMessage({protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'error',requestId:m?.requestId,frameId:m?.frameId,simulationVersion:m?.simulationVersion,error:{name:error?.name||'Error',message:error?.message||String(error)}});}});
