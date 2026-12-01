// Compatibility facade: existing imports from JsonProtocol.js remain stable.
export { cloneJsonValue } from './ProtocolUtils.js';
export { createProtocolSnapshot } from './SnapshotProjection.js';
export { JsonProtocol } from './JsonProtocolCore.js';
export { SPRITE_PROTOCOL, normalizeSpriteProtocol, validateSpriteProtocol, serializeSpriteSimulation, adaptMotionPlayback } from './SpriteProtocol.js';
export { serializeMotionLUT, validateMotionLUTProtocol } from './MotionLUTProtocol.js';
export { serializeMotionPlayback, validateMotionPlaybackProtocol } from './MotionPlaybackProtocol.js';
export { serializeMotionLifecycle, validateMotionLifecycleProtocol } from './MotionLifecycleProtocol.js';
export { deterministicFingerprint, SPRITE_REPLAY_FORMAT, createSpriteReplay, validateSpriteReplay, compareSpriteReplayResults } from './SpriteReplayProtocol.js';
export { serializeMotionLUTEnvelope, RIGID_BODY_CHECKPOINT_FORMAT, RIGID_BODY_CHECKPOINT_VERSION, RIGID_BODY_CHECKPOINT_PHYSICS_VERSION, serializeRigidBodyCheckpoint, validateRigidBodyCheckpoint, serializeSpriteFailureSnapshot, serializeDurableOperationRecord, validateDurableOperationRecord } from './PersistenceProtocol.js';
