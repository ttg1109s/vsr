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
| RQ-01 | Requirement / set.sprite | `LogicSystem.checkSingle` accepts `set.sprite` in its shape guard, but `ObjectRetrievers` has no sprite retriever; canonical schema also excludes `sprite` from `set.subtype`. | A check may look valid but always evaluate false, and is not schema-authorable. | **Fixed in Core:** removed `set.sprite` from Builder capability/contract and static reference validation. Runtime shape guard remains dead/unreachable for schema-valid scenarios; a runtime cleanup can follow separately.
| RQ-02 | Requirement / sprite.position | Runtime supports position fields `x,y,z,r,s`. The shared `requirement_check.properties.field.enum` contains only `current,max,x,y,z`, while the sprite conditional narrows it to `x,y,z,r,s`; JSON Schema intersects these enums, so the effective set is only `x,y,z`. | Runtime capability `r,s` is rejected by canonical schema. | Split field enums by requirement type or remove the inappropriate shared enum restriction; add schema/runtime regression tests.
| RQ-03 | Requirement / item.hand | Schema's `hand` branch for `op=has|!has` requires `field=active` but also constrains `op` to `==|!=` in the same conditional branch. Runtime `ItemStrategies.hand` ignores `field`, handles equality specially, and otherwise delegates to array operations. | Schema and runtime disagree; the conditional schema branch is internally contradictory for has/!has. | Decide canonical hand semantics, then align schema, runtime, and Builder contract. |
| RQ-04 | Requirement / item.hand | Builder contract advertised numeric comparison operators for `hand`, but hand compares an array of item IDs. Runtime has meaningful membership operators `has`/`!has` and ordered-list equality `==`; numeric comparisons are not meaningful. | UI could offer operators that cannot express a useful hand check. | **Fixed in Core:** expose only `has`, `!has`, `==` and validate their corresponding string/array value shapes.
| EF-01 | Effect / common hide field | Schema declares `hide` on both wrapper and inline effect payloads. Runtime consumes it for all `item` subtypes (stats/add/remove/hand_off/hand_on/usage), not only `item.add`. | Core originally omitted `hide` from some wrappers and rejected it in inline payloads; its first warning rule also incorrectly treated non-add item effects as unused. | **Fixed in Core:** `hide` is accepted on wrappers and inline payloads, type-checked as boolean, accepted for every `item` subtype, and warned on non-item handlers. Regression tests cover wrapper and inline forms.
| EF-02 | Effect / set.sprite | Builder contract advertises `property=transform`, and validator has a transform payload validator. Both wrapper and inline schema branches enumerate `state, layer, position, scale, rotate` but omit `transform`; each also contains a later conditional for `property=transform`, making that conditional unreachable under the enum. Runtime `setSpriteProperty` explicitly implements `scale`, `rotate`, and partial `transform`. | Builder accepts `transform` while canonical schema rejects it; schema contains a dead conditional. Runtime and schema disagree. | Add `transform` to both schema property enums (or intentionally remove runtime support), then add schema/Builder/runtime parity tests.
| EF-03 | Effect / vfx | Runtime forwards `subtype` to `api.presentation.vfx.exec`; the local engine does not define the complete subtype set. | A static Builder enum would be incomplete or misleading. | Keep adapter capability discovery/dynamic subtype metadata; validate common payload shape separately. |
| EF-04 | Effect / manage_effect | Schema has a distinct `manage_effect_details` contract with conditional `index`, `content`, hook and `moveEntryId` requirements. Builder has a dedicated validator, but full branch-by-branch equivalence still needs tests. | A generic contract alone cannot guarantee all management modes. | Add tests for every space × subtype conditional combination and hook rules. |
| EF-05 | Effect / schema wrapper vs handler | `goto` is a runnable wrapper type and has six runtime strategies. It is correctly represented in the capability registry, but the generic effect_details type list and wrapper dispatch are separate layers. | Mixing wrapper type with inline payload type risks incorrect field validation. | Preserve separate wrapper and payload validation paths and test both forms. |
| EF-06 | Effect / characters.edit_stats inline | Wrapper schema allows `field=unknown` and requires `mode=enable|disable` without `value`. The inline `effect_details` schema instead requires `property,value` unconditionally and its `field` enum only contains `current,max`. Runtime CharacterStrategies handles `field=unknown` for either dispatch path; Builder contract/validator also permits it. | Builder-valid inline payload can fail canonical schema validation even though the runtime handler supports it. | Make inline and wrapper conditional schemas equivalent, then add tests for all three fields and both payload forms.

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
- Requirement conditional equivalence: known mismatches RQ-02 and RQ-03; RQ-01 and RQ-04 corrected in Core.
- Effect conditional equivalence: known mismatches EF-02 through EF-07; EF-01 and EF-08 corrected in Core. Additional CMS/characters/set branch checks remain.
- Scenario fixture replay: not yet performed. The repository tree currently exposes no obvious checked-in scenario fixture JSON files.
- Automated parity tests against the canonical schema: not yet implemented.

Do not mark Effect/Requirement complete until all conditional branches are accounted for and parity tests cover schema acceptance, Builder diagnostics, and runtime behavior.
