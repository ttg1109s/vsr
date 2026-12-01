import { parentPort } from 'node:worker_threads';
import { handleSpriteSimulationWorkerMessage } from '../engine/modules/sprite/SpriteSimulationWorker.js';
parentPort.on('message',message=>{try{parentPort.postMessage(handleSpriteSimulationWorkerMessage(message));}catch(error){parentPort.postMessage({protocolVersion:message?.protocolVersion,type:'error',requestId:message?.requestId,frameId:message?.frameId,simulationVersion:message?.simulationVersion,error:{message:error?.message||String(error)}});}});
