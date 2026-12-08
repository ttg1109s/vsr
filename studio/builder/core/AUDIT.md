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

| ID | Area | Finding | Consequence | Action / status |
|---|---|---|---|---|
| RQ-01 | Requirement / set.sprite | `LogicSystem.checkSingle` accepts `set.sprite` in its shape guard, but `ObjectRetrievers` has no sprite retriever; canonical schema also excludes `sprite` from `set.subtype`. | A check may look valid but always evaluate false, and is not schema-authorable. | **Fixed in Core:** removed `set.sprite` from Builder capability, contract, validator and Requirement static-reference validation. Runtime's unused shape allowance remains a cleanup candidate. |
| RQ-02 | Requirement / sprite.position | Runtime supports fields `x,y,z,r,s`; the global schema field enum originally omitted `r,s`, so its intersection with the Sprite-specific enum rejected both. | Runtime-supported checks could not pass schema validation. | **Fixed in branch schema:** added `r,s` to the shared field enum and added schema/Core regression tests. |
| RQ-03 | Requirement / item.hand | The original `has|!has` conditional required `field=active` while constraining `op` to `==|!=`; the base field enum also excluded `active`. Runtime ignores `field`, supports membership and ordered-list equality. | The membership branch was unsatisfiable in JSON Schema. | **Fixed in branch schema:** membership now accepts `has|!has` with string value and no required field. Core warns if an ignored field is supplied. |
| RQ-04 | Requirement / item.hand | Numeric comparison operators were advertised for an array of item IDs. | UI could offer comparisons with no meaningful array semantics. | **Fixed in Core:** only `has`, `!has`, and ordered-list `==` are exposed. |
| RQ-05 | Requirement / operator semantics | Generic global operators include membership operations for numeric stats, Sprite position/layer and impact values. Those handlers accept the operation dispatch but it cannot express a meaningful comparison for those value types. | Builder could author checks that silently evaluate false or rely on JavaScript coercion. | **Fixed in Core metadata/validation:** numeric checks use relational/equality operators; Sprite state and impact use equality/inequality only. |
| EF-01 | Effect / common hide field | Schema declares `hide` on wrapper and inline payloads. Runtime consumes it for all `item` subtypes, not just `item.add`. | Core originally rejected some wrapper/inline cases and misreported non-add item effects as unused. | **Fixed in Core:** accept/type-check `hide` in both contexts; all item subtypes are meaningful, non-item handlers receive a warning. |
| EF-02 | Effect / set.sprite.transform | Runtime implements transform updates and Core validates `scale`/`rotate`, but both schema property enums omitted `transform` while retaining an unreachable transform conditional. | Builder-valid transform payloads were rejected by canonical schema. | **Fixed in branch schema:** added `transform` to wrapper and inline property enums; added parity and payload tests. |
| EF-03 | Effect / vfx | Runtime forwards subtype to `api.presentation.vfx.exec`; the local engine does not define the complete subtype set. | A static Builder enum would be incomplete or misleading. | **Open by design:** keep subtype metadata dynamic; full validation requires the presentation adapter's capability contract. |
| EF-04 | Effect / manage_effect | Management config has conditional index/content/hook/moveEntryId rules across spaces and subtypes. | A generic contract cannot guarantee every branch. | **Expanded, still partial:** Core validates required fields, enum/hook/index and nested Runnable content. Builder regression matrix covers missing/scalar index, router/item/character_move hooks, moveEntryId pattern, add_effect content and unused content. Direct unit tests now exercise the actual runtime Management module across all six scope resolvers (router, character, action, chat, item, character_move), including router lock/unlock, indexed insertion/removal, chat choice resolution and character_move entry resolution. Exhaustive space × subtype × hook combinations and edge-case parity still need inspection. |
| EF-05 | Effect / wrapper vs inline dispatch | `goto` is a wrapper type with six runtime strategies, while inline payload dispatch is a separate layer. | Conflating wrapper and payload contracts would reject valid wrappers or accept invalid inline payloads. | **Handled in architecture:** wrapper and inline validation remain separate. More scenario replay is still needed. |
| EF-06 | Effect / characters.edit_stats inline | Wrapper schema supported `field=unknown` with `mode=enable|disable` and no value; inline schema originally required `property,value` and excluded `unknown`. | Runtime-supported inline payloads were schema-invalid. | **Fixed in branch schema:** inline conditional branch now matches wrapper; regression test compares both branches. |
| EF-07 | Effect / vfx.control | Wrapper schema accepts `resume` through the shared enum, while inline `effect_details` applies a vfx-specific conditional that excludes it. | One shared contract incorrectly either rejected a wrapper-valid value or accepted an inline-invalid value. | **Fixed in Core:** preserve `resume` for Runnable wrappers and reject it only in inline payload context; regression tests cover both. Adapter behavior remains externally defined. |
| EF-08 | Effect / inline hide | Inline `effect_details` declares `hide`; runtime sends inline payload directly to `applyEffect`, and ItemStrategies consumes it for every item subtype. | Core originally rejected schema-valid inline item payloads. | **Fixed in Core:** allow/type-check `hide` on inline payloads and warn only when the handler does not consume it. |
| EF-09 | Effect / manage_effect chat hook | Chat hook is parsed as `blockId:choiceId`; a string containing a colon but with an empty side resolves to an unusable hook. | Builder previously accepted a malformed hook. | **Fixed in Core:** require non-empty block and choice IDs; regression tests cover both empty-side cases. |
| EF-10 | Effect / set.sprite.falling | Schema constrains nested environment collider and world fields (Vec3, radius, offsets, enabled, iteration counts). Core had partial nested validation. | Invalid nested values could pass Builder validation and fail later at scenario schema validation/runtime. | **Improved in Core:** added ID, offset, enabled, world offset and iteration validation plus nested regression tests. Canonical Ajv is now imported and invoked in CI; smoke tests verify module loading, root rejection and a schema const constraint. Exhaustive falling-config parity against every schema conditional is still outstanding. |
| EF-11 | Effect / manage_effect references | Runtime management resolves chat hooks through chat block + choice IDs, and character_move hooks through a stable Move Entry ID. Core originally checked only the outer chat/character target. | Nonexistent nested IDs silently resolve to an empty list and the management operation has no effect. | **Fixed in Core:** static reference validation checks chat block/choice and character_move entry IDs; it now also reports a missing `moveList` instead of silently skipping validation and parses chat hooks at the first colon, matching runtime's `indexOf`/`slice` behavior. Regression tests cover both edge cases. |
| EF-12 | Effect / CMS met count | Runtime parses met count with `parseInt(String(count), 10)`. Core previously accepted booleans via `Number(true)`, which runtime cannot parse. | Builder could accept a value that runtime silently ignores. | **Fixed in Core:** count validation now follows the runtime parser; regression tests cover boolean rejection and numeric-string acceptance. |
| EF-13 | Effect / set.sprite.position value | The `set.sprite` base `value` union allowed only flat numeric arrays, while the property-specific `position` conditional required a nested `[location, motion]` tuple. Inline `effect_details` also had a duplicate Sprite conditional retaining the restrictive union. | Valid runtime-supported position payloads were rejected by canonical Ajv in wrapper and inline contexts. | **Fixed in branch schema:** broadened only the Sprite value envelope to string/number/array/object and retained the property-specific conditional as the actual shape constraint. Canonical Ajv tests cover valid/invalid falling configs and nested position values in both contexts. |

## Requirement runtime behavior notes

- `LogicSystem` evaluates nested expression nodes and template references; invalid references/cycles fail closed.
- `NOT` must not convert invalid child nodes into a passing requirement.
- `stats` runtime requires `field=current|max` in `checkSingle`, although the strategy itself has a fallback. Builder correctly treats it as required for runtime validity.
- `action_count` resolves the expected value and then requires a non-negative safe integer.
- `impact` reads the most recent recorded Sprite impact; it is temporal runtime state, not a static property of the Sprite.
- Direct runtime `LogicSystem.checkSingle` tests now cover item.hand membership and ordered equality, inventory/usage, character/item stats, Sprite state/layer/position x/y/z/r/s, impact string/boolean typing, action_count safe integers, native global-state comparisons, and set-property retrieval.
- `set.sprite` is intentionally not exposed by Builder Requirement contracts until the runtime retriever exists.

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
- Requirement conditional equivalence: RQ-01 and RQ-04/RQ-05 corrected in Core; RQ-02 and RQ-03 corrected in the branch schema.
- Effect conditional equivalence: EF-01, EF-07, EF-08, EF-09, EF-11 and EF-12 corrected in Core; EF-02, EF-06 and EF-13 corrected in the branch schema; EF-10 has deeper Core checks plus canonical Ajv tests for nested falling fields. EF-03 remains adapter-dependent and EF-04 still needs exhaustive space × subtype × hook combinations.
- Canonical scenario fixture validation: a minimal valid scenario is now tested through both `validateScenario` and `normalizeScenario`, including schema defaults and static entry-scene validation. No checked-in production scenario fixtures were found. Actual runtime execution/replay of effects and requirements against an Engine instance remains unperformed.
- Automated structural parity tests cover Requirement fields, item.hand conditionals, set.sprite.transform, set.sprite.position wrapper/inline value shape, characters.edit_stats wrapper/inline parity, unavailable set.sprite Requirement subtype, vfx.control, and top-level capability registry enums. The latest CI run passed **63/63 tests**: [run 48089254152](https://github.com/ttg1109s/vsr/actions/runs/48089254152). Coverage includes canonical Ajv validation/normalization of a minimal scenario, canonical `manage_effect` conditionals, Builder-side branch validation, reference-resolution edge cases, direct runtime Management tests across all six scopes, direct `LogicSystem.checkSingle` tests across the main check families, and canonical Sprite position/falling schema checks in wrapper and inline contexts. Relationship identity/faker behavior, every nested set retriever, full Engine-instance scenario replay and exhaustive schema/runtime parity remain open.

Schema changes are currently isolated on `studio/builder-core`; they have not been merged into `main`. Do not mark Effect/Requirement complete until the full canonical Ajv validation, every conditional branch, and runtime scenario replay have passed.
