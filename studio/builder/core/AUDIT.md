# Effect / Requirement schema-runtime audit

Audit baseline:
- Canonical schema: `main` at tree/commit snapshot `2f117108f0ade3b7e99f0c0a9090f8eac51d693f`
- Builder Core: branch `studio/builder-core`
- Sources inspected: `engine/schema/scenario.schema.json`, `engine/schema/scenario.js`, `engine/modules/Effect.js`, `engine/modules/effect/Strategies.js`, `engine/modules/SetEffects.js`, `engine/modules/Logic.js`, `engine/modules/Item.js`, `engine/modules/Character.js`, `engine/modules/Cms.js`, `engine/modules/Management.js`, `engine/modules/Sprite.js`, and Builder Core contracts/validators.

This is a first-pass audit, not a declaration of complete coverage. Findings below distinguish schema acceptance, runtime dispatch/behavior, and Builder validation.

## Dispatch inventory

### Runnable wrapper types (schema + EffectSystem)
`effect`, `item`, `set`, `goto`, `characters`, `cms`, `notify`, `vfx`, `manage_effect`, `timer`, `skip_all`.

### Inline effect_details types
`manage_effect`, `cms`, `characters`, `notify`, `vfx`, `item`, `set`, `goto`, `timer`, `skip_all`.

### Effect contract branches currently declared
- item: stats, add, remove, hand_off, hand_on, usage
- set: state, scene, router, automation, action, character, action_count, sprite
- goto: scene, router, chat, end, in_faker, out_faker
- characters: edit_stats, mng_stats, mng_items, moving
- cms: characters, routers
- notify: default, toast, modal
- vfx: delegated wildcard
- timer: router, cooldown
- manage_effect: separate configuration contract

### Requirement check types (schema + LogicSystem)
`item`, `state`, `stats`, `set`, `relationship`, `action_count`, `sprite`, `impact`.

## Confirmed findings

| ID | Area | Finding | Consequence | Required action |
|---|---|---|---|---|
| RQ-01 | Requirement / set.sprite | `LogicSystem.checkSingle` includes `sprite` in `set` subtype support, but `ObjectRetrievers` has no sprite retriever. Builder currently accepts the shape and emits a warning. | A check may look valid but always evaluate false. | Decide whether to implement a real retriever or remove `sprite` from engine/schema capability. Keep it non-passable until resolved. |
| RQ-02 | Requirement / sprite.position | Runtime supports position fields `x,y,z,r,s`. Schema's shared `field` enum includes `x,y,z`, while a conditional enum includes `x,y,z,r,s`; the intersection can reject `r,s`. | Runtime capability is not authorable through canonical schema for these fields. | Correct the schema's shared field enum and add schema/runtime regression tests. |
| RQ-03 | Requirement / item.hand | Schema's `hand` branch for `op=has|!has` requires `field=active` but also constrains `op` to `==|!=` in the same conditional branch. Runtime `ItemStrategies.hand` ignores `field`, handles equality specially, and otherwise delegates to array operations. | Schema and runtime disagree; the conditional schema branch is internally contradictory for has/!has. | Decide canonical hand semantics, then align schema, runtime, and Builder contract. |
| RQ-04 | Requirement / item.hand | Builder contract advertises numeric comparison operators for `hand`, but hand compares an array of item IDs; numeric comparisons are not meaningful and normally return false. | UI may offer operators that cannot express a useful hand check. | Restrict UI operators to the intended supported operations after resolving RQ-03. |
| EF-01 | Effect / wrapper common fields | Schema declares `hide` on the common `runnable_wrapper` properties. `EFFECT_WRAPPER_FIELDS` omits it for several wrapper types (including `effect`, `goto`, `cms`, `notify`, `vfx`, `timer`, `manage_effect`, `skip_all`). | Builder validator can reject a schema-valid wrapper carrying `hide`. Runtime only gives `hide` meaning in selected handlers, so acceptance and meaningfulness should be distinguished. | Permit schema-valid common field consistently; emit a warning where a handler ignores it rather than treating it as an unknown field. |
| EF-02 | Effect / set.sprite | Builder contract advertises `property=transform`, and validator has a transform payload validator. The canonical schema's set/sprite property enum must be reconciled with the runtime's accepted property list; do not assume all runtime properties are schema-authorable. | Builder may accept payloads rejected by scenario schema, or omit runtime-supported fields. | Align the schema enum, contract enum, and `setSpriteProperty` tests. |
| EF-03 | Effect / vfx | Runtime forwards `subtype` to `api.presentation.vfx.exec`; the local engine does not define the complete subtype set. | A static Builder enum would be incomplete or misleading. | Keep adapter capability discovery/dynamic subtype metadata; validate common payload shape separately. |
| EF-04 | Effect / manage_effect | Schema has a distinct `manage_effect_details` contract with conditional `index`, `content`, hook and `moveEntryId` requirements. Builder has a dedicated validator, but full branch-by-branch equivalence still needs tests. | A generic contract alone cannot guarantee all management modes. | Add tests for every space × subtype conditional combination and hook rules. |
| EF-05 | Effect / schema wrapper vs handler | `goto` is a runnable wrapper type and has six runtime strategies. It is correctly represented in the capability registry, but the generic effect_details type list and wrapper dispatch are separate layers. | Mixing wrapper type with inline payload type risks incorrect field validation. | Preserve separate wrapper and payload validation paths and test both forms. |

## Requirement runtime behavior notes

- `LogicSystem` evaluates nested expression nodes and template references; invalid references/cycles fail closed.
- `NOT` must not convert invalid child nodes into a passing requirement.
- `stats` runtime requires `field=current|max` in `checkSingle`, although the strategy itself has a fallback. Builder correctly treats it as required for runtime validity.
- `action_count` resolves the expected value and then requires a non-negative safe integer.
- `impact` reads the most recent recorded Sprite impact; it is temporal runtime state, not a static property of the Sprite.
- `set.sprite` is the known missing-retriever case described in RQ-01.

## Effect runtime behavior notes

- `EffectSystem.processRunnable` applies `skip` and `req` gates before dispatch. `skip_all` stops the runnable list; a failed wrapper `req` skips only that runnable.
- `effect` wrapper may execute a referenced template first, then inline content.
- `manage_effect` is a management configuration, not a normal subtype payload.
- CMS value shapes depend on table, column, and method. Relationship pairs, met entries, and router Action ID collections must remain separate branches.
- `set/action_count` rejects `mode` and requires a non-negative safe integer.
- Sprite motion override keys are only meaningful for `set/sprite` with `property=position`.
- `notify` supports default/toast/modal; `timer` supports router/cooldown with pause/resume; `vfx` delegates to the presentation adapter.

## Coverage status

- Dispatch inventories: extracted from schema and runtime.
- Per-subtype field-level comparison: in progress.
- Requirement conditional equivalence: known mismatches RQ-01 through RQ-04.
- Effect conditional equivalence: known mismatches EF-01 through EF-05; additional CMS/characters/set branch checks remain.
- Scenario fixture replay: not yet performed. The repository tree currently exposes no obvious checked-in scenario fixture JSON files.
- Automated parity tests against the canonical schema: not yet implemented.

Do not mark Effect/Requirement complete until all conditional branches are accounted for and parity tests cover schema acceptance, Builder diagnostics, and runtime behavior.
