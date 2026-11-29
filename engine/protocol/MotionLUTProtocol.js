import { SPRITE_PROTOCOL } from './SpriteProtocolConstants.js';
const finiteVector = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);

/** Protocol v3 canonical sampled motion payload. Legacy v2 trajectory/simulation envelopes remain unchanged. */
export function serializeMotionLUT({simulationId,startTime=0,endTime,sampling={},tracks=[],events=[],completion={status:'completed'},coordinateSystem={}}={}) {
 const payload={protocol:SPRITE_PROTOCOL,protocolVersion:3,kind:'motion-lut',simulation:{simulationId:String(simulationId||'motion'),startTime,endTime,completion:{...completion}},coordinateSystem:{space:'world',dimension:3,lengthUnit:'engine-unit',timeUnit:'second',rotationFormat:'quaternion-wxyz',...coordinateSystem},sampling:{mode:'fixed',interpolation:'linear',...sampling},tracks:tracks.map(t=>({bodyId:String(t.bodyId),samples:t.samples.map(s=>({...s,p:[...(s.p||s.position||[])],...(s.v||s.velocity?{v:[...(s.v||s.velocity)]}:{}),q:[...(s.q||s.orientation||[1,0,0,0])],w:[...(s.w||s.angularVelocity||[0,0,0])],s:[...(s.s||s.scale||[1,1,1])]}))})),events:events.map(e=>({...e})),integrity:{authoritative:true,complete:true}};
 validateMotionLUTProtocol(payload);return payload;
}
export function validateMotionLUTProtocol(payload){
 if(!payload||payload.protocol!==SPRITE_PROTOCOL||payload.protocolVersion!==3||payload.kind!=='motion-lut'||!payload.simulation||typeof payload.simulation.simulationId!=='string'||!Number.isFinite(payload.simulation.startTime)||!Number.isFinite(payload.simulation.endTime)||payload.simulation.endTime<payload.simulation.startTime||!Array.isArray(payload.tracks)||!Array.isArray(payload.events)||!payload.sampling||!payload.integrity)throw new TypeError('Invalid motion-LUT protocol payload.');
 for(const track of payload.tracks){if(!track.bodyId||!Array.isArray(track.samples)||!track.samples.length)throw new TypeError('Invalid motion-LUT track.');let prev=-Infinity;for(const s of track.samples){if(!Number.isFinite(s.t)||s.t<=prev||!finiteVector(s.p,3)||!finiteVector(s.q,4)||!finiteVector(s.w,3)||!finiteVector(s.s,3)||(s.v!==undefined&&!finiteVector(s.v,3)))throw new TypeError('Invalid motion-LUT sample.');prev=s.t;}}
 return true;
}

