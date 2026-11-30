# Persistent Sprite simulation Worker

The Sprite impact path uses one reusable module Worker per engine instance. Both Worker execution and synchronous fallback invoke the same `AuthoritativeSpriteSimulation` implementation; the Worker module owns transport only. Rendering, DOM access, input, lifecycle composition, Sprite state mutation, and presentation publication stay on the main thread.

## Protocol and lifecycle

Protocol version 1 carries structured-clone-safe physics DTOs and request, frame, and simulation-version identifiers. Calls are serialized in submission order. A response is accepted only when all identifiers match the pending request. Engine reset invalidates the backend generation, terminates the current Worker, and rejects pending and queued requests from the old generation. Final disposal does the same and prevents reuse.

Worker construction and structured-clone preparation failures use synchronous execution. A synchronous `postMessage` failure and a Worker-reported simulation error fall back to the shared solver for that request. Runtime errors, `messageerror`, protocol mismatches, stale identifiers, and malformed results reject outstanding work instead of publishing potentially stale state. The Sprite integration checks the engine lifecycle generation again after awaiting the simulation and before applying the result.

## DTO boundary

Only built-in Bezier, Bezier-chain (expanded into Bezier segments), and physics trajectory segments are transported. Inputs contain body physics/collision properties and trajectories, never Sprite instances, DOM values, callbacks, or engine objects. Unsupported/custom trajectory types deliberately run through the synchronous shared solver.

## Validation and performance

The test suite covers DTO round trips, real moving-vs-static collision parity, physics-enabled collision resolution, Worker reuse/order, stale response rejection, reset/disposal, and failure paths. Run the tests with:

```sh
node --test tests/sprite-simulation-worker.test.js
```

A browser benchmark has not been run in this repository execution environment. No claim is made about frame-time or total-latency improvement without measured browser results. Moving the authoritative CPU work off the main thread reduces synchronous UI-thread blocking when the Worker path is active; it does not reduce total simulation complexity or total CPU work. Measure baseline and Worker variants at 2, 10, 25, and 50 Sprites under both normal and collision-heavy workloads in a browser, recording main-thread blocking, end-to-end latency, Worker execution, structured-clone/message overhead, frame time/dropped frames, and CPU utilization where available.
