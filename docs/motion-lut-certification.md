# Motion LUT accuracy and certification

## Two different guarantees

`generateAdaptiveMotionSamples` supports `certificationMode: 'estimate'` (default) and `'certified'`.

- Estimate mode uses seven interior probes (1/8 through 7/8). A passing result is labeled `unverified-estimate`: it is a practical error estimate, **not a proof**.
- Certified mode requires a `certifyInterval(a, b, context)` callback returning conservative upper bounds in the same units as each configured tolerance: `position`, `velocity`, `scale`, and `rotation` (rotation in radians). Every enabled channel must have a finite, non-negative bound. The sampler subdivides until every interval is certified or a resource limit prevents it.
- `accuracyPolicy: 'require-certified'` rejects estimate mode and any uncertified interval. Use it where an unverified LUT must not be accepted.

The engine validates the shape and values of certificates. It cannot verify that the callback's mathematical assumptions or bound derivation are correct. Certification is only as sound as the callback.

## Certificate helpers

- `certifyLinearMotionInterval()` returns zero error bounds for a source guaranteed to be linear in position/scale and constant-speed geodesic rotation over every interval. This is a model assertion; do not use it for arbitrary sampled motion.
- `certifyQuadraticHermiteMotionInterval()` returns zero bounds for a source guaranteed to be quadratic in position with exact endpoint velocities and Hermite interpolation, plus constant scale and constant/geodesic rotation. It is also a model assertion.
- `createDerivativeBoundCertificate()` computes a conservative position interpolation bound from a supplied source derivative bound: linear position interpolation uses `M2*h^2/8`; cubic Hermite uses `M4*h^4/384`. Other channels must have supplied conservative error bounds; missing bounds are deliberately uncertifiable.

## Hard limitation

A black-box `sample(t)` function with no smoothness, frequency, derivative, interval, or analytic model guarantees cannot be globally certified from finitely many samples. A function may contain a narrow spike between every probe. The current 3D fixed-step simulation coordinator therefore remains in estimate mode: its recorded discrete states do not establish a continuous-time bound for the underlying solver. To certify that pipeline, the authoritative physics integrator/source must expose validated interval bounds or an exact segment model for each interval, including collision discontinuities as mandatory boundaries.

## Recommended usage

For strict acceptance, request `certificationMode: 'certified'` and `accuracyPolicy: 'require-certified'`. For legacy sources, keep estimate mode but inspect `accuracyStatus` and `diagnostics`; treat `unverified-estimate` as a warning, never as certified accuracy.


## 3D physics source tracing (position certification)

The native 3D rigid-body world now exposes a per-step `motionTrace` containing positions at each internal advancement segment and at CCD impact/solver boundaries. The coordinator merges those traces across fixed steps and makes every trace timestamp mandatory in the adaptive LUT. Position interpolation is linear within each trace segment, matching the world integrator's constant-velocity advancement between impulses/impacts. Those intervals are certified for **position only** using a conservative endpoint position-correction magnitude as the reconstruction bound. The trace records that correction when the final contact-position solver adjusts a body; intervals that exceed the tolerance remain unresolved rather than being falsely certified. Velocity, scale, and rotation tolerances are explicitly disabled for this certification; they are not claimed as certified. Quaternion integration was also changed to exact constant-angular-velocity exponential integration within a segment.

This is a source-model certificate, not a certificate for arbitrary physical reality or numerical solver error. Position accuracy depends on the trace faithfully recording every velocity discontinuity, segment advancement, and solver position correction. CCD impact budget exhaustion, unresolved CCD, or solver/contact-position correction can still make the source motion itself approximate; the LUT diagnostics remain attached to the payload.
