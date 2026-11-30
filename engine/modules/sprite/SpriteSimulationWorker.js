import {AuthoritativeSpriteSimulation,deserializeSpriteSimulationInput,serializeSpriteSimulationResult} from './SpriteSimulationWorkerEngine.js';
export const SPRITE_SIMULATION_PROTOCOL_VERSION=1;
export function handleSpriteSimulationWorkerMessage(m){
 if(!m||m.protocolVersion!==SPRITE_SIMULATION_PROTOCOL_VERSION||m.type!=='simulate'||!Number.isSafeInteger(m.requestId)||!Number.isSafeInteger(m.frameId)||!Number.isSafeInteger(m.simulationVersion))throw new TypeError('Invalid Sprite simulation Worker message');
 const result=new AuthoritativeSpriteSimulation(m.options).run(deserializeSpriteSimulationInput(m.input));
 return {protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'result',requestId:m.requestId,frameId:m.frameId,simulationVersion:m.simulationVersion,result:serializeSpriteSimulationResult(result)};
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function'&&typeof document==='undefined')self.addEventListener('message',e=>{const m=e.data;try{self.postMessage(handleSpriteSimulationWorkerMessage(m));}catch(error){self.postMessage({protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'error',requestId:m?.requestId,frameId:m?.frameId,simulationVersion:m?.simulationVersion,error:{name:error?.name||'Error',message:error?.message||String(error)}});}});
