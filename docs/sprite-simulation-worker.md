# Persistent Sprite simulation Worker

The Sprite impact solver uses one persistent module Worker per engine instance when Workers are supported. Physics inputs are structured-clone-safe DTOs; simulation and collision resolution remain authoritative in the Worker. Rendering, DOM access, input, lifecycle composition and presentation publication remain on the main thread.

The message protocol includes request, frame and simulation-version identifiers. Calls are queued in submission order, and stale responses are rejected. Worker creation/runtime/message failures use the synchronous authoritative solver. Dispose the backend through `disposeSpriteSimulationWorker(engine)` when the owning engine is torn down.

Only built-in Bezier and physics trajectory segments are serialized. Custom trajectory callbacks must not be sent to the Worker; add a DTO encoding and parity test before adding another trajectory type. Structured clone is the initial transport; transferable buffers should be considered only after profiling.

This moves CPU work off the UI thread but does not reduce total simulation complexity or CPU work. Browser benchmark results are not included because no browser runtime is available in this repository connector session.
