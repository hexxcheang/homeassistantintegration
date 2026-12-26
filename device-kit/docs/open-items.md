# Open items

What is known and not yet done in the device kit, from its build reviews (December 2026). None of these stops a first real device; each is small.

## Only a real export or a real device can settle

- Whether `abilityId` in Tuya's things data model is the DP number, and the keys inside `values` in the device specification shape. No real export has been imported yet.
- The Tuya platform steps and the Zigbee2MQTT add-on's folder path in the README.
- Nothing has run on a radio, a real device, a real broker or Home Assistant itself. The pairing interview has not been run.
- A real `TS011F` plug comes in two metering variants, chosen by firmware version; the upstream check lists both and the device must be paired to choose.
- Where real devices' files live. This repository is public, so the skill keeps a real device on a local branch and hands it over as a patch.

## Tests

- The test meant to hold the `node:` half of the build's import check cannot fail: its source has a bare `import 'node:fs'`, which the bundler drops. Use `import {readFileSync} from 'node:fs'; export {readFileSync};` in that test.
- `example-sw4-lcd` has no hand-pinned case for its scene labels, so a wrong encoding on them passes. It is the example developers copy: add one.
- A wrong label encoding is caught only by a hand-pinned case and the hardware checklist; the comparison with the export cannot see it.
- The verified-page check does not see a checklist box written in a numbered list (`1. [ ]`).
- Harmless text with angle brackets on a docs page ("below <5 and above >30") is taken for a template leftover.
- Frames returned by the test harness drop the Tuya command name (`dataRequest` or `sendData`).

## Importer

- A JSON export with a DP code that is a reserved name in the library (`reset`, `read`, `write`, `command` …) is refused at import; the developer must change the code in the raw file or use the CSV template. Better: propose a `property` and ask.
- A specification-shape export with no `dp_id` at all buries the useful message under false "code is used twice" lines.
- A CSV whose every row has the wrong cell count also says "There are no datapoints".
- When a newer export is saved over the kept raw copy, hand-corrected ranges and enum values count as changed.
- An answered scale or unit question can come back, or a stale one survive, after a re-import; the printed "before" value is the earlier export's, not a hand-corrected one.
- A `step` of 0 or a fraction in an export is refused; this may prove too strict for real exports.

## Definitions

- Bitmap and raw DPs give nothing in Home Assistant. A thermostat appears as separate numbers and choices, not a climate entity. Icons are recorded and not supported.
- A cover position whose export has a step above 1 is refused off-step without the step being offered to Home Assistant.
- One report carrying the same enum DP twice keeps the first value, not the last.
- A number sent in quotes, and a label sent as `true` or `null`, are refused.
- On the reuse path the kit can add Maxsen features to an upstream device, but the skill only reports missing ones; there is no worked example.
- A reuse spec whose second manufacturer name belongs to another upstream device builds; only the device's test fails it.
- The upstream check tries the device as a router before an end device, which changes the answer for three non-Tuya fingerprints.
- The check for library code that depends on a model name is a text search and can flag a device needlessly.

## Code

- Three spec readers, two quiet loggers and the cover commands appear twice each. No wrong behaviour found.
- The README says a device's test fails "while anything of the template is left"; it sees placeholders, comments and the "Fictional example" line only.
