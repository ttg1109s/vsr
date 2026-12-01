# Sprite Motion Playback Protocol v5 — breaking redesign

Legacy trajectory presentation is intentionally unsupported. No v2 trajectory envelope, segment-based presentation ACK, old trajectory event names, or lifecycle-embedded canonical LUT is accepted.

## Client transport

- `presentation.sprite.motion-playback` carries `vsr.sprite`, protocol version `5`, kind `motion-playback`.
- The client payload contains one authoritative `motionLUT`, compact lifecycle summary, final states, transform presentation keys, geometry metadata, and required track IDs.
- Source trajectories, duplicate final-position map, and duplicate impact arrays are engine-internal. Collision/impact events are represented in `motionLUT.events`.
- Full lifecycle metadata is emitted separately as `sprite.motion.lifecycle`, protocol version `5`; lifecycle phase transport strips source trajectory samples. It does not embed the LUT.

## ACK

The client dispatches `sprite.motion.playback.ack` with `spriteId`, `motionId`, `trajectoryId`, `status: "completed"`, `presentedThroughTime`, and `presentedTrackIds`. The engine validates all required tracks and terminal presentation time before committing final state.

## Engine ownership

Active engine motions retain `sourceTrajectories` internally for simulation/rebase and recovery, plus the client playback descriptor. On completion, active engine-owned trajectory data and playback descriptor are released. Completed-motion deduplication retains only bounded identity metadata.

## Persistence

Save format is version 6. Active motion saves include the v5 playback descriptor and internal source trajectory map. Old save versions are rejected rather than migrated.

## Tests

Run the repository tests with Node's ESM flag:

```sh
for f in tests/*.test.mjs; do node --experimental-default-type=module "$f"; done
```

`phase-g-worker-parity.test.mjs` runs actual Node worker_threads requests and compares worker DTO results to synchronous execution using the same canonicalized input representation.
