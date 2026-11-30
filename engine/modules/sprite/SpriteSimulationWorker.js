import { AuthoritativeSpriteSimulation, deserializeSpriteSimulationInput, serializeSpriteSimulationResult } from './SpriteSimulationWorkerEngine.js';
export const SPRITE_SIMULATION_PROTOCOL_VERSION=1;
export function handleSpriteSimulationWorkerMessage(message) {
 if(!message||message.protocolVersion!==SPRITE_SIMULATION_PROTOCOL_VERSION||message.type!=='simulate')throw new TypeError('Invalid Sprite simulation Worker message');
 const simulation=new AuthoritativeSpriteSimulation(message.options);
 const result=simulation.run(deserializeSpriteSimulationInput(message.input));
 return {protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'result',requestId:message.requestId,frameId:message.frameId,simulationVersion:message.simulationVersion,result:serializeSpriteSimulationResult(result)};
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function'&&typeof document==='undefined')self.addEventListener('message',event=>{const m=event.data;try{self.postMessage(handleSpriteSimulationWorkerMessage(m));}catch(error){self.postMessage({protocolVersion:SPRITE_SIMULATION_PROTOCOL_VERSION,type:'error',requestId:m?.requestId,frameId:m?.frameId,simulationVersion:m?.simulationVersion,error:{name:error?.name||'Error',message:error?.message||String(error)}});}});
