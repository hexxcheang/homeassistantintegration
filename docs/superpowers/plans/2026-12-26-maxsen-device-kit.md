# Maxsen Device Kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A kit in this repository that turns a Maxsen Zigbee device's Tuya datapoint (DP) export into a tested Zigbee2MQTT external converter, so the device and its screen labels show up in Home Assistant.

**Architecture:** Everything lives in `device-kit/` (the repository root already holds the Maxsen Home integration). A per-model **normalized DP spec** (`datapoints/<model>.json`) is the source of truth. `src/devices/<model>.mjs` turns the spec into a zigbee-herdsman-converters (ZHC) definition through shared helpers in `src/lib/`; a build step bundles it into one self-contained file in `converters/`. Tests load each shipped file the way Zigbee2MQTT does and check the Tuya frames it sends and the state it decodes. A project skill, `/add-maxsen-device`, walks the assistant through one device.

**Tech Stack:** Node 22, JavaScript ES modules (`.mjs`), npm, `zigbee-herdsman-converters` pinned exactly, `esbuild` for the single-file build, `node:test` for tests. No TypeScript, no other runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-01-maxsen-device-assistant-design.md` (approved 2026-11-01). Read it with this plan.

## Global Constraints

- **Location:** all kit files are under `device-kit/`, except `CLAUDE.md` (repository root) and `.claude/skills/add-maxsen-device/SKILL.md`. The spec's layout is otherwise kept as written, one level down (`device-kit/src/lib/`, `device-kit/converters/`, `device-kit/docs/devices/`, and so on). Do not touch `custom_components/`, `frontend/`, `tests/` or the root `README.md` except where a task names them.
- **Pinned library:** `zigbee-herdsman-converters` **26.139.0** exactly (no `^`), the version Zigbee2MQTT **2.14.4** depends on. Node **22** (ZHC 26 needs `^22.2.0`); `engines.node` says `>=22.2.0`.
- **Zigbee2MQTT 2.x external converter format:** each shipped file is ESM (`.mjs`) with `export default` of one definition or an array of definitions. Zigbee2MQTT loads every `.js`/`.cjs`/`.mjs` in its `external_converters` folder on its own and links its own `node_modules` into that folder, so a shipped file may import **only** from `zigbee-herdsman-converters` (and its `lib/*` paths) and Node built-ins. No repository-relative imports in `converters/`.
- **Version 1 covers all-DP devices** (Zigbee model `TS0601`-style, every feature a Tuya datapoint on cluster 0xEF00). A standard-cluster device that is already in ZHC takes the branded-reuse path; one that is not is reported to the developer, never guessed at.
- **Vendor:** every Maxsen definition has `vendor: "Maxsen"`.
- **Fictional examples only:** no real Maxsen DP list exists yet. Every example model's name starts with `example-`, its spec has `"fictional": true`, its manufacturer names start with `_TZE200_maxsenex`, and its docs page says in its first line that it is not a real product.
- **Unverified until a person says so:** every device docs page carries `Status: unverified` and a hardware checklist. Nothing in the kit, the skill or the assistant's workflow ever writes `verified`, merges, or pushes a real device's files (this repository is public; see Task 6).
- **Label text:** encoding and maximum length are per-model settings in the spec, never constants in code.
- **ZHC style:** property names, exposes and `meta.tuyaDatapoints` rows follow ZHC's own conventions (gangs as endpoints `l1`…`l4`, `state_l1`, `name_l1`), so a definition could be sent upstream later without a rewrite.
- **Messages** a developer reads (script output, errors) are plain sentences that name the model, the DP id and what to do next. No stack trace for a bad input file.
- **Commits:** small, each with the kit's tests passing (`cd device-kit && npm test`). Commit subjects start `feat(device-kit):`, `test(device-kit):`, `fix(device-kit):` or `docs(device-kit):`.

## Review Focus

1. **A label longer than the model allows, or cut inside a multi-byte character.** Expected: the write is refused with a message that states the limit; nothing is sent. Never a silently shortened label, never half a character. (Task 3)
2. **A shipped converter that only works inside this repository.** Expected: each file in `converters/` loads from an otherwise empty folder that has nothing but a link to `node_modules`. (Task 1 harness, used by every device test)
3. **A bad export:** a DP with an unknown type, two DPs with one id or one code, a missing id. Expected: the import stops, names every problem at once, and writes no spec file. (Task 2)
4. **A device reports a DP the spec does not list.** Expected: decoding ignores it and still returns the state of the DPs it knows; no throw. (Task 3)
5. **A placeholder fingerprint that looks real.** Expected: a spec without a known fingerprint says `"fingerprintPlaceholder": true`, the build prints a warning naming the model, the docs page says so, and the upstream check refuses to call the device "not upstream". (Tasks 2, 5)

---

### Task 1: The kit's skeleton and a test harness proven on an upstream device

**Files:**
- Create: `device-kit/package.json`, `device-kit/package-lock.json`, `device-kit/.gitignore`, `device-kit/tests/harness.mjs`, `device-kit/tests/harness.test.mjs`, `device-kit/tests/fixtures/upstream-m8pro.mjs`
- Modify: `.github/workflows/ci.yml` (add a `device-kit` job: Node 22, `npm ci`, `npm test` in `device-kit/`)

**Interfaces:**
- Produces (`tests/harness.mjs`):
  - `loadConverter(file: string): Promise<Definition[]>` — copies `file` into a fresh temporary folder that holds only a `node_modules` link to `device-kit/node_modules`, dynamic-imports it from there, and returns its default export as an array (Review Focus 2). The folder is removed afterwards.
  - `withDefinitions(defs: Definition[], fn: (zhc) => Promise<T>): Promise<T>` — registers them with ZHC's `addExternalDefinition`, runs `fn`, then `removeExternalDefinitions`.
  - `mockDevice({modelID: string, manufacturerName: string}): Device` — the smallest object ZHC's `findByDevice` and the Tuya converters accept, with one endpoint (id 1) whose `command`/`write`/`read` calls are recorded.
  - `resolve(device): Promise<Definition>` — `findByDevice`, throwing a plain error when nothing matches.
  - `set(definition, device, values: Record<string, unknown>): Promise<Frame[]>` — runs the definition's `toZigbee` converters for each key (keys may carry an endpoint suffix such as `state_l1`) and returns the Tuya frames sent, each `{dp: number, datatype: 'bool'|'value'|'string'|'enum'|'raw'|'bitmap', data: number[]}`.
  - `report(definition, device, dps: Array<{dp: number, datatype: string, data: number[]}>): Promise<Record<string, unknown>>` — builds the cluster message a device sends and returns the state the definition's `fromZigbee` converters decode.
  - `frame.bool(dp, on)`, `frame.value(dp, n)`, `frame.enum(dp, n)`, `frame.string(dp, text)`, `frame.raw(dp, bytes)` — builders for `report` input and expected `set` output.

- [ ] **Step 1: Scaffold.** `package.json`: `"name": "maxsen-device-kit"`, `"private": true`, `"type": "module"`, `"engines": {"node": ">=22.2.0"}`, devDependencies `zigbee-herdsman-converters` `26.139.0` and `esbuild` (exact version, current), scripts `"test": "node --test tests/"`. `.gitignore`: `node_modules/`. Run `npm install`; commit the lockfile.
- [ ] **Step 2: Write the failing harness tests** in `tests/harness.test.mjs`, against ZHC's **own** `M8Pro` definition (fingerprint `TS0601` / `_TZE284_atuj3i0w`), so the harness is proven on a known-good device before any Maxsen code exists. `tests/fixtures/upstream-m8pro.mjs` is a two-line converter file that re-exports that upstream definition under model `harness-fixture`, so `loadConverter` has a file to load:

```js
test('a file loads from an empty folder with only node_modules', async () => {
  const defs = await loadConverter(fixture('upstream-m8pro.mjs'));
  assert.equal(defs.length, 1);
  assert.equal(defs[0].model, 'harness-fixture');
});
test('set state_l1 ON sends DP 24 as bool true', async () => {
  const frames = await set(def, device, {state_l1: 'ON'});
  assert.deepEqual(frames, [frame.bool(24, true)]);
});
test('set name_l1 sends DP 103 in the upstream label encoding', async () => {
  const frames = await set(def, device, {name_l1: 'Hi'});
  assert.deepEqual(frames, [frame.string(103, '00480069')]);
});
test('a report of DP 25 true decodes to state_l2 ON', async () => {
  assert.deepEqual(await report(def, device, [frame.bool(25, true)]), {state_l2: 'ON'});
});
test('a report of DP 103 decodes the label', async () => {
  assert.deepEqual(await report(def, device, [frame.string(103, '00480069')]), {name_l1: 'Hi'});
});
test('a file that imports a repository path fails to load', async () => {
  await assert.rejects(loadConverter(fixture('imports-repo-file.mjs')), /Cannot find module|ERR_MODULE_NOT_FOUND/);
});
```

- [ ] **Step 3: Run** `cd device-kit && npm test`. Expected: FAIL (harness not written).
- [ ] **Step 4: Implement `tests/harness.mjs`.** Read how Zigbee2MQTT 2.14.4 loads a file (`dist/extension/externalJS.js` and `externalConverters.js` in the `zigbee2mqtt` npm package) and how ZHC's own tests drive Tuya converters; mirror them. If a frame's real shape differs from the expectation above (for example the label's hex case), correct the test to what ZHC produces and say so in the report.
- [ ] **Step 5: Run** `npm test`. Expected: PASS, 6 tests.
- [ ] **Step 6: Add the CI job, commit.**

---

### Task 2: The normalized DP spec, its checker, and the importers

**Files:**
- Create: `device-kit/src/lib/spec.mjs`, `device-kit/scripts/import.mjs`, `device-kit/templates/datapoints.csv`, `device-kit/tests/spec.test.mjs`, `device-kit/tests/import.test.mjs`, `device-kit/tests/fixtures/exports/*` (small invented export files, one per accepted shape and per failure)
- Modify: `device-kit/package.json` (script `"import": "node scripts/import.mjs"`)

**Interfaces:**
- Produces (`src/lib/spec.mjs`):
  - `validateSpec(spec: unknown): Spec` — returns the spec, or throws `SpecError` whose `problems: string[]` lists **every** problem found.
  - `SpecError extends Error`.
  - `ROLES`, `TYPES`, `ACCESS`, `LABEL_ENCODINGS` — the allowed values below, exported for the importers, the helpers and the docs.
- The spec file `datapoints/<model>.json`:

```json
{
  "schema": 1,
  "model": "example-sw4-lcd",
  "name": "Example 4-gang screen switch",
  "fictional": true,
  "tuyaProductId": null,
  "zigbeeModel": "TS0601",
  "manufacturerNames": ["_TZE200_maxsenex1"],
  "fingerprintPlaceholder": false,
  "datapoints": [
    {"id": 24, "code": "switch_1", "name": "Switch 1", "type": "bool", "access": "rw", "role": "switch", "gang": 1},
    {"id": 103, "code": "name_1", "name": "Name 1", "type": "string", "access": "rw", "role": "label", "gang": 1,
     "encoding": "utf8-hex4", "maxLength": 12, "maxUnit": "bytes"},
    {"id": 19, "code": "cur_power", "name": "Power", "type": "value", "access": "ro", "role": "power",
     "min": 0, "max": 50000, "scale": 1, "unit": "W"},
    {"id": 37, "code": "indicator", "name": "Indicator", "type": "enum", "access": "rw", "values": ["status", "position", "off"]}
  ]
}
```

  - `type`: `bool` | `value` | `enum` | `string` | `raw` | `bitmap`. `access`: `ro` | `wo` | `rw`.
  - `value` DPs carry `min`, `max`, `scale` (number of decimal places the device's integer is shifted by, as Tuya defines it: 1 means divide by 10) and `unit`; `enum` DPs carry `values` (index = Tuya enum number).
  - `role` (optional; without one the DP takes the generic path): `switch` (`gang` optional: a one-gang device has none), `label`, `scene_label`, `scene` (these three need `gang` ≥ 1), `backlight`, `power`, `current`, `voltage`, `energy`, `cover_control`, `cover_position`, `icon`. A role is used by one DP (per gang), except `cover_position`, which one writable DP and one read-only DP may share (the device takes the target on one and reports on the other).
  - A DP without a role may carry `gang` and must then carry `property` (for example `"property": "mode", "gang": 2` → `mode_l2`). Without `gang`, `property` is optional and defaults to `code`.
  - `label` and `scene_label` need `encoding` (`utf8-hex4`: each UTF-8 byte as four hex digits in a string DP, as upstream `M8Pro`; `utf8`: the text itself in a string DP; `utf8-raw`: UTF-8 bytes in a raw DP), `maxLength` (integer ≥ 1) and `maxUnit` (`bytes` | `chars`).
  - `fingerprintPlaceholder: true` when the Zigbee model or manufacturer names are not yet known; `manufacturerNames` may then be `["_TZE200_placeholder"]`.
- Produces (`scripts/import.mjs`): `npm run import -- <raw file> --model <model> [--name <text>] [--zigbee-model <id>] [--manufacturer <name> ...] [--force]` writes `datapoints/<model>.json` and copies the raw file to `datapoints/raw/<model>.<ext>`; exported `importExport(text: string, kind: 'json'|'csv'): {datapoints, questions: string[]}` for tests.
- Accepted raw shapes (anything else is refused with a message that lists these three):
  1. **Tuya things data model JSON**: `{services: [{properties: [{abilityId, code, name, accessMode, typeSpec: {type, min, max, scale, unit, range, maxlen}}]}]}`.
  2. **Tuya device specification JSON**: `{functions: [...], status: [...]}` (or the same under `result`), entries `{code, dp_id, type, values}` where `values` is a JSON string; a DP in `functions` is writable, one only in `status` is read-only.
  3. **The CSV template** `templates/datapoints.csv`, header `id,code,name,type,access,min,max,scale,unit,values,role,gang,encoding,maxLength,maxUnit` (`values` separated by `|`).

- [ ] **Step 1: Write failing tests.** `spec.test.mjs`: the example above validates; and each of these throws one `SpecError` whose `problems` holds the named text — two DPs with `id` 24 ("DP id 24 is used twice"), two with one `code`, `type: "boolean"` ("DP 24 has type 'boolean'; use one of bool, value, enum, string, raw, bitmap"), a `label` without `encoding`, a `label` without `gang`, a no-role DP with `gang` and no `property`, two DPs with role `backlight`, `maxLength: 0`, a model name with a space, a fictional spec whose manufacturer name does not start with `_TZE200_maxsenex`; one spec with three faults reports all three. `import.test.mjs`: each of the three shapes imports to the same four datapoints; type names map (`Boolean`/`bool` → `bool`, `Integer`/`value` → `value`, `Enum`/`enum` → `enum`, `String`/`string` → `string`, `Raw`/`raw` → `raw`, `Bitmap`/`bitmap` → `bitmap`); an export with a string DP whose code contains `name` yields the question "DP 103 (name_1) looks like a screen label: which encoding and maximum length does it use?" and is **not** given a role; an unknown shape, an unknown type and a duplicate id each stop the import with every problem named and **no file written** (Review Focus 3); importing with no `--zigbee-model` sets `fingerprintPlaceholder: true` and adds a question (Review Focus 5); an existing spec file is not overwritten without `--force`.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `validateSpec`, the importers and the CLI. The importer never invents a role, an encoding or a length: what it cannot read from the export becomes a question printed at the end ("Ask the developer: …"). Look up Tuya's documentation for shapes 1 and 2 if the network allows it; where a field name could not be confirmed, say which in the report.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

---

### Task 3: Shared helpers that turn a spec into a definition

**Files:**
- Create: `device-kit/src/lib/define.mjs`, `device-kit/src/lib/labels.mjs`, `device-kit/src/lib/roles.mjs`, `device-kit/tests/define.test.mjs`, `device-kit/tests/labels.test.mjs`, `device-kit/tests/build.test.mjs`, `device-kit/scripts/build.mjs`, `device-kit/tests/fixtures/specs/*.json`
- Modify: `device-kit/package.json` (script `"build": "node scripts/build.mjs"`)

**Interfaces:**
- Consumes: `validateSpec`, `ROLES`, `LABEL_ENCODINGS` (Task 2); the harness (Task 1).
- Produces:
  - `defineTuyaDevice(spec: Spec, options?: {description?: string, extend?: Definition['extend'], exposes?: Expose[], datapoints?: TuyaDatapointRow[]}): Definition` (`src/lib/define.mjs`) — validates the spec, then returns a ZHC definition: `fingerprint: tuya.fingerprint(spec.zigbeeModel, spec.manufacturerNames)`, `model: spec.model`, `vendor: 'Maxsen'`, `description`, `extend: [tuya.modernExtend.tuyaBase({dp: true}), …]`, `exposes`, `meta.tuyaDatapoints`. `options` adds to (never replaces) what the spec gives.
  - `labelConverter({encoding, maxLength, maxUnit}): {to(text), from(wire)}` (`src/lib/labels.mjs`) — `to` throws `Error("The label \"<text>\" is too long: this device allows <maxLength> <maxUnit>.")` before anything is sent (Review Focus 1); `from` returns the text and never throws on odd input (it returns what it can decode).
  - `scripts/build.mjs`: `npm run build` bundles every `src/devices/*.mjs` with esbuild (`format: 'esm'`, `bundle: true`, `platform: 'node'`, `external: ['zigbee-herdsman-converters', 'zigbee-herdsman-converters/*']`, the spec JSON inlined) into `converters/<model>.mjs`, with a first-line comment `// Maxsen <model> — built from datapoints/<model>.json. Do not edit; run npm run build.`; `npm run build -- --check` writes nothing and exits 1 naming each converter that is out of date. A spec with `fingerprintPlaceholder: true` prints "Warning: <model> has a placeholder fingerprint and will not match a real device." (Review Focus 5).
- How each DP becomes an expose and a `tuyaDatapoints` row:

| DP | Expose | Property |
|---|---|---|
| role `switch`, gang n | `tuya.exposes.switch().withEndpoint('ln')` | `state_ln` |
| role `switch`, no gang | `tuya.exposes.switch()` | `state` |
| role `label`, gang n | `e.text('name', ea.STATE_SET).withEndpoint('ln')` | `name_ln` |
| role `scene_label`, gang n | `e.text('scene_name', ea.STATE_SET).withEndpoint('ln')` | `scene_name_ln` |
| role `scene`, gang n | one `e.action([...])` for all gangs | `action: 'scene_n'` |
| role `backlight` | bool → `e.binary('backlight', …, 'ON', 'OFF')`; value → `e.numeric('backlight', …)` with min/max | `backlight` |
| roles `power`, `current`, `voltage`, `energy` | `e.power()`, `e.current()`, `e.voltage()`, `e.energy()`, scaled by `scale` | same |
| roles `cover_control`, `cover_position` | `e.cover_position()`; control enum values `open`/`stop`/`close` map to `OPEN`/`STOP`/`CLOSE`; a `set` of `position` goes to the writable `cover_position` DP, a report on either one updates `position` | `state`, `position` |
| role `icon` | none (kept in the spec, listed as "not yet supported") | — |
| no role, `bool` | `e.binary(code, access, 'ON', 'OFF')` | `code` |
| no role, `value` | `e.numeric(code, access)` with min, max, step and unit after scaling | `code` |
| no role, `enum` | `e.enum(code, access, values)` | `code` |
| no role, `string` | `e.text(code, access)` | `code` |
| no role, `raw` or `bitmap` | none (listed as "not yet supported") | — |
| no role, with `gang` n and `property` p | the expose for its type, named p, `.withEndpoint('ln')` | `p_ln` |

  Access: `ro` → `ea.STATE`, `rw` → `ea.STATE_SET`, `wo` → `ea.SET`. When any DP has a `gang`, the definition also gets `m.deviceEndpoints({endpoints: {l1: 1, …}})` for the gangs in use, as upstream `M8Pro` does.

- [ ] **Step 1: Write failing tests** with small fixture specs. `labels.test.mjs`: for `utf8-hex4`, `to('Hi')` is `'00480069'` and `from` reverses it; `utf8` and `utf8-raw` round-trip `'Lampu 灯'`; with `maxLength: 6, maxUnit: 'bytes'`, `'灯灯'` (6 bytes) passes and `'灯灯a'` throws the message above; with `maxUnit: 'chars'`, a 6-character string of 3-byte characters passes; `from` of a truncated or odd-length wire value returns a string and does not throw. `define.test.mjs` (through the harness, on a definition registered with `withDefinitions`): every row of the table, as `set` → exact frame and `report` → exact state, including `scale: 1` (`report` of value 235 on a voltage DP is `23.5`; `set` of `23.5` on a writable scaled DP sends `235`), an enum by index, a `wo` DP that has no state after `report`, an `ro` DP whose `set` sends nothing; a report holding one known DP and DP 250 that the spec does not list returns the known state and does not throw (Review Focus 4); a too-long label sends **no** frame; `vendor` is `Maxsen`; a spec with `icon`, `raw` and `bitmap` DPs yields no expose for them. `build.test.mjs`: building a fixture device into a temporary folder gives a file that `loadConverter` loads and that contains no `from '.` or `from "../`; `--check` exits 1 after the source spec changes and 0 after a rebuild; the placeholder warning is printed.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the helpers and the build. Use ZHC's own `tuya.valueConverter` / `valueConverterBasic` functions wherever one fits; write a local converter only for labels and for scaling ZHC has no divider for.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

---

### Task 4: The three fictional example devices

**Files:**
- Create, for each of `example-sw4-lcd`, `example-plug-meter`, `example-curtain`: `device-kit/datapoints/raw/<model>.json` (an invented export in shape 1 or 2), `device-kit/datapoints/<model>.json`, `device-kit/src/devices/<model>.mjs`, `device-kit/converters/<model>.mjs` (built), `device-kit/tests/<model>.test.mjs`, `device-kit/docs/devices/<model>.md`
- Create: `device-kit/tests/device-suite.mjs`, `device-kit/docs/devices/_template.md`
- Modify: `.github/workflows/ci.yml` (the `device-kit` job also runs `npm run build -- --check`)

**Interfaces:**
- Consumes: `defineTuyaDevice`, the build, the importer, the harness.
- Produces: `deviceSuite(model: string, extra?: (ctx) => void)` (`tests/device-suite.mjs`) — registers, for the model's **shipped** `converters/<model>.mjs` and its spec: the file loads; a mock device with the spec's fingerprint resolves to it and `vendor` is `Maxsen`; **for every writable DP** a sample value produces a frame with that DP's id and datatype; **for every readable DP** a sample report decodes to a state key; the docs page exists, has `Status: unverified`, and names every DP id in the spec. Later devices get their tests by one call.
- `src/devices/<model>.mjs` is exactly: import the spec JSON, `export default defineTuyaDevice(spec, {description: '…'})`, plus options only where the table cannot express something.
- Example contents (all invented):
  - `example-sw4-lcd`: `TS0601` / `_TZE200_maxsenex1`. Switches DP 24–27 (gangs 1–4); labels DP 103–106 and scene labels DP 107–110 (`utf8-hex4`, 12 bytes); mode enum per gang DP 18–21 (no role, `property: "mode"`, gangs 1–4, values `switch`, `scene`); scenes DP 1–4; `backlight` bool DP 101; indicator enum DP 37 (`status`, `position`, `off`); one `icon` DP 111 (raw).
  - `example-plug-meter`: `TS0601` / `_TZE200_maxsenex2`. Switch DP 1 (no gang → plain `state`), countdown value DP 9 (rw, 0–86400 s), `energy` DP 17 (scale 2, kWh), `current` DP 18 (scale 3, A), `power` DP 19 (scale 1, W), `voltage` DP 20 (scale 1, V), child lock bool DP 41.
  - `example-curtain`: `TS0601` / `_TZE200_maxsenex3`. `cover_control` enum DP 1 (`open`, `stop`, `close`), `cover_position` value DP 2 (rw, 0–100 %), position report value DP 3 (ro, also role `cover_position`), direction enum DP 5 (`forward`, `back`), work state enum DP 7 (ro: `opening`, `closing`).
- `docs/devices/_template.md` and each page: first line "**Fictional example: not a real Maxsen product.**" (examples only); `Status: unverified`; what it is; the fingerprint (and "placeholder" when it is one); a DP table (id, code, type, access, Home Assistant entity); "Not yet supported" (icon, raw, bitmap DPs); how to install the file on Home Assistant (copy `converters/<model>.mjs` into Zigbee2MQTT's `external_converters` folder, restart Zigbee2MQTT, pair); and the **hardware checklist**: one tick-box per feature for a person with the device in hand (pairs and shows as "Maxsen <model>"; each gang switches from Home Assistant and reports a press on the wall; each label shows on the screen exactly as typed, including the longest allowed and a non-Latin one; backlight; each sensor value is plausible), ending "Only a person who has done every line may change Status to verified."

- [ ] **Step 1: Write `tests/device-suite.mjs` and the three test files.** Each test file calls `deviceSuite('<model>', …)` and adds hand-pinned cases: for `example-sw4-lcd`, `set {name_l3: 'Dapur'}` → `[frame.string(105, '00440061007000750072')]`, a 13-byte label sends nothing and throws, DP 1 report → `{action: 'scene_1'}`, `set {mode_l2: 'scene'}` → `[frame.enum(19, 1)]`; for `example-plug-meter`, a report of DP 19 = 1234 → `{power: 123.4}`, DP 17 = 1050 → `{energy: 10.5}`, `set {state: 'ON'}` → `[frame.bool(1, true)]`; for `example-curtain`, `set {state: 'OPEN'}` → `[frame.enum(1, 0)]`, `set {position: 40}` → `[frame.value(2, 40)]`, DP 3 = 75 → `{position: 75}`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL (no devices yet).
- [ ] **Step 3: Make each device the way a developer will:** write the invented raw export, run `npm run import`, answer its questions by editing the spec (roles, gangs, label encoding), write the three-line source, `npm run build`, write the docs page from the template. Note in the report every place the importer or the helpers made this awkward.
- [ ] **Step 4: Run** `npm test` and `npm run build -- --check`. Expected: PASS, exit 0.
- [ ] **Step 5: Commit.**

---

### Task 5: The upstream check and the branded-reuse path

**Files:**
- Create: `device-kit/scripts/check-upstream.mjs`, `device-kit/src/lib/reuse.mjs`, `device-kit/tests/check-upstream.test.mjs`, `device-kit/tests/example-reuse-plug.test.mjs`, and for `example-reuse-plug`: `datapoints/example-reuse-plug.json`, `src/devices/example-reuse-plug.mjs`, `converters/example-reuse-plug.mjs`, `docs/devices/example-reuse-plug.md`
- Modify: `device-kit/package.json` (script `"check-upstream": "node scripts/check-upstream.mjs"`), `device-kit/src/lib/spec.mjs` (a spec may carry `"reuse": {"vendor": string, "model": string}` and then needs no `datapoints`), `device-kit/scripts/build.mjs` only if reuse sources need different bundling

**Interfaces:**
- Produces:
  - `findUpstream(zigbeeModel: string, manufacturerName: string): Promise<{vendor, model, description, exposes: string[]} | null>` and the CLI `npm run check-upstream -- <zigbee model> <manufacturer name>` or `-- --model <kit model>` (reads the spec). Output is one of: "Already supported upstream as <vendor> <model> (<description>). Take the branded-reuse path."; "Not in zigbee-herdsman-converters 26.139.0. Write a new definition."; or, for a spec with `fingerprintPlaceholder: true`, "<model> has a placeholder fingerprint, so this check means nothing yet. Run it again when the real fingerprint is known." with exit code 2 (Review Focus 5).
  - `brandedReuse(spec: Spec, options?: {description?: string, extend?, exposes?, datapoints?}): Promise<Definition> | Definition` (`src/lib/reuse.mjs`) — the upstream definition found by the spec's fingerprint, republished with `vendor: 'Maxsen'`, `model: spec.model`, the spec's fingerprint only, and anything in `options` added. It must work from a **shipped single file** inside Zigbee2MQTT, so it may reach the upstream definition only through `zigbee-herdsman-converters` imports.
- `example-reuse-plug`: a fictional Maxsen name for one standard-cluster Tuya plug that exists in ZHC 26.139.0 (choose one `TS011F` plug with energy metering; record which in the docs page). Because it must match a real upstream fingerprint to prove the path, its spec carries the upstream manufacturer name and `"fictional": true` with `"reuse"` set; the `_TZE200_maxsenex` rule applies only to specs without `reuse`.

- [ ] **Step 1: Write failing tests.** `check-upstream.test.mjs`: `TS0601` / `_TZE284_atuj3i0w` → upstream `Tuya` `M8Pro`; `TS0601` / `_TZE200_maxsenex1` → `null`; the CLI's three messages and exit codes 0, 0, 2. `example-reuse-plug.test.mjs`: the shipped file loads from an empty folder; a mock device with the fingerprint resolves to `vendor: 'Maxsen'`, `model: 'example-reuse-plug'` while the external definition is registered, and to the upstream vendor after it is removed; every expose property name of the upstream definition is present in the Maxsen one; `set {state: 'ON'}` produces the same endpoint command the upstream definition produces for the same input.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Find how an external converter can take an upstream definition in ZHC 26.139.0 (the `definitions` export of `zigbee-herdsman-converters/devices/<file>`, or `findDefinition`/`findByDevice`); pick the one that works from inside Zigbee2MQTT's `external_converters` folder and say which in the report. Extend `deviceSuite` so a reuse model skips the per-DP checks and runs the "at least everything upstream exposes" check instead.
- [ ] **Step 4: Run** `npm test` and `npm run build -- --check`. Expected: PASS, exit 0.
- [ ] **Step 5: Commit.**

---

### Task 6: The assistant's instructions, the skill, and the human guide

**Files:**
- Create: `CLAUDE.md` (repository root), `.claude/skills/add-maxsen-device/SKILL.md`, `device-kit/README.md`, `device-kit/tests/docs.test.mjs`
- Modify: `README.md` (root: one short section "Maxsen devices in Zigbee2MQTT" under *For developers* that links to `device-kit/README.md`)

**Interfaces:**
- Consumes: every script and helper above, by its real name.
- `CLAUDE.md` (short; it is loaded in every session in this repository): what the two parts of the repository are (`custom_components/` + `frontend/`: the Maxsen Home integration; `device-kit/`: device definitions for Zigbee2MQTT) and where each one's tests run; for device work, "use the `/add-maxsen-device` skill"; the standing rules — every device stays `unverified` until a person completes its hardware checklist; never merge, never mark verified; never guess a label encoding, a role or a fingerprint: ask; **this repository is public: do not push a real device's export, spec, converter or docs page unless the owner has said that model may be public; commit it on a local branch and tell the developer**; fictional examples start with `example-`.
- `.claude/skills/add-maxsen-device/SKILL.md`: frontmatter `name: add-maxsen-device`, `description:` one line saying when to use it (a developer supplies a Tuya DP export or a filled CSV for a Maxsen Zigbee device). Body: the spec's seven-step workflow with the exact commands (`npm run import -- …`, `npm run check-upstream -- --model …`, `npm run build`, `npm test`), what to ask the developer and when (fingerprint; each label's encoding and maximum length; any DP whose meaning is unclear), the two paths (new definition / branded reuse) and the report-don't-guess rule for a standard-cluster device that is not upstream, how to write the docs page from `_template.md`, and the finish: commit on a new local branch `device/<model>`, do not push, tell the developer what is unverified and hand them the hardware checklist.
- `device-kit/README.md` (for a person): what the kit is; setup (`npm ci` with Node 22); how to get a device's DP export from the Tuya platform and its fingerprint from Zigbee2MQTT's device page; adding a device with the assistant (`/add-maxsen-device`) and by hand (the same commands); installing a converter on Home Assistant; the hardware checklist and who may mark a device verified; how to move the pinned ZHC version when the Zigbee2MQTT add-on updates (look up the add-on's Zigbee2MQTT version, read that version's `zigbee-herdsman-converters` dependency, set it exactly, `npm install`, `npm test`, `npm run build`, review every converter diff).

- [ ] **Step 1: Write failing tests** in `tests/docs.test.mjs`: every `npm run <name>` mentioned in `CLAUDE.md`, `SKILL.md` and `device-kit/README.md` is a script in `device-kit/package.json`; every file path they mention exists; the pinned version stated in the README equals the one in `package.json`; `SKILL.md` has `name` and `description` frontmatter and contains "unverified", "do not push" and "ask"; no docs page under `docs/devices/` (other than text inside the checklist's last line) contains `Status: verified`.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Write** the three documents and the root README section.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Also run the root checks that must not have moved: `.venv/bin/pytest -q` and `cd frontend && npm test`.
- [ ] **Step 5: Commit.**

---

### Task 7: A dry run of the skill on a device the kit has not seen

This task changes instructions, not code: a fresh assistant, given only the repository and an invented export, follows the skill; what tripped it is fixed.

**Files:**
- Modify (only as the dry run shows is needed): `.claude/skills/add-maxsen-device/SKILL.md`, `CLAUDE.md`, `device-kit/README.md`, `device-kit/docs/devices/_template.md`, and scripts' messages

- [ ] **Step 1: Write an invented export** outside the repository: a 2-gang screen switch with a label DP per gang, a temperature value DP (scale 1, °C), a raw icon DP, shape 2, with **no** fingerprint and **no** label encoding stated.
- [ ] **Step 2: Follow `SKILL.md` to the letter in a throwaway copy of the repository**, acting as the assistant with a developer who answers only what is asked (when asked: fingerprint not known yet; labels are `utf8-hex4`, 12 bytes). Do not use knowledge from this plan that the skill does not give.
- [ ] **Step 3: Check the outcome:** the questions were asked before anything was generated; the spec has `fingerprintPlaceholder: true`; the build warned; `check-upstream` exited 2; `npm test` passes with the new device; the docs page says `unverified`, lists the icon DP under "Not yet supported" and has the checklist; the work is on a local branch `device/<model>` and nothing was pushed.
- [ ] **Step 4: Fix every instruction that was wrong, missing or ambiguous** in the real repository (not the throwaway copy), rerun `npm test`, and list each fix with the confusion that caused it.
- [ ] **Step 5: Commit.** The dry-run device itself is not committed.
