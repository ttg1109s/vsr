import { cloneJsonValue } from './ProtocolUtils.js';

export function serializeMotionLUTEnvelope({simulationId='motion',startTime,endTime,sampling={mode:'fixed',interpolation:'linear'},tracks=[],events=[],completion={status:'completed'},coordinateSystem={space:'world',dimension:3,lengthUnit:'engine-unit',timeUnit:'second',rotationFormat:'quaternion-wxyz'},protocolVersion=3}={}) {
 if(!Number.isFinite(startTime)||!Number.isFinite(endTime)||endTime<startTime)throw new TypeError('Invalid LUT time range');
 return {protocol:'vsr.sprite',protocolVersion,kind:'motion-lut',simulation:{simulationId:String(simulationId),startTime,endTime,completion:{...completion}},coordinateSystem:{...coordinateSystem},sampling:{mode:sampling.mode||'fixed',interpolation:sampling.interpolation||'linear',...sampling},tracks,events:events.map(e=>({...e})),integrity:{authoritative:true,complete:true}};
}

export const RIGID_BODY_CHECKPOINT_FORMAT='vsr.rigidbody-world.checkpoint';
export const RIGID_BODY_CHECKPOINT_VERSION=2;
export const RIGID_BODY_CHECKPOINT_PHYSICS_VERSION='3d-native-constrained-v2';
export function serializeRigidBodyCheckpoint(data={}) {
 return structuredClone({...data,format:RIGID_BODY_CHECKPOINT_FORMAT,version:RIGID_BODY_CHECKPOINT_VERSION,physicsVersion:RIGID_BODY_CHECKPOINT_PHYSICS_VERSION});
}
export function validateRigidBodyCheckpoint(cp) {
 if(!cp||typeof cp!=='object'||cp.version!==RIGID_BODY_CHECKPOINT_VERSION||!Array.isArray(cp.bodies)||!Number.isFinite(cp.t)||!Number.isSafeInteger(cp.tick)||cp.tick<0||!Array.isArray(cp.pending||[])||!Number.isSafeInteger(cp.sequence??0)||(cp.sequence??0)<0)throw new TypeError('Invalid checkpoint');
 if(cp.format&&cp.format!==RIGID_BODY_CHECKPOINT_FORMAT)throw new TypeError('Unsupported checkpoint format');
 if(cp.physicsVersion&&cp.physicsVersion!==RIGID_BODY_CHECKPOINT_PHYSICS_VERSION)throw new TypeError('Incompatible physics checkpoint version');
 return true;
}
export function serializeSpriteFailureSnapshot(data={}) {
 return {format:'vsr.sprite.failure-snapshot.v1',...cloneJsonValue(data)};
}

export function serializeDurableOperationRecord({key,status,result,completedAt}={}) {
 if(typeof key!=='string'||!key||status!=='completed'||!Number.isFinite(completedAt))throw new TypeError('Invalid durable operation record.');
 return {key,status,result,completedAt};
}
export function validateDurableOperationRecord(record) {
 return !!record&&record.status==='completed'&&typeof record.key==='string'&&record.key.length>0&&Number.isFinite(record.completedAt);
}

