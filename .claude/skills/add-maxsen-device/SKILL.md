---
name: add-maxsen-device
description: Use when a developer supplies a Tuya datapoint (DP) export or a filled-in CSV template for a Maxsen Zigbee device, or a newer export, fingerprint or answer for a device already in device-kit, to turn it into a tested Zigbee2MQTT converter.
---

# Add a Maxsen device

You turn one device's Tuya datapoint (DP) list into a converter that Zigbee2MQTT can load, with its tests
and docs page. A person reviews it and tries it on the real device.

Work in `device-kit/`. Every command below runs there, and every path starts there. `<model>` is the
device's model name, such as `MX-SW4`: letters, digits, `-`, `_` and `.`, with no spaces.

## Rules that hold in every step

- **Ask, never guess.** A DP's role, its gang, a label's encoding or length, a fingerprint: when the export
  or the developer has not said it, ask. What a similar device does is not an answer.
- **A green build or test is not an answer either.** Tests compare the converter with the spec. They cannot see
  a wrong DP number, scale or enum order in the spec itself.
- **The device stays `unverified`.** Only a person who has done its whole hardware checklist changes that.
- **This repository is public: do not push, and do not merge.** See step 7.
- **Stop when a step says stop.** Report what you found and what is needed. Do not work around it.

## Step 1: Gather what you need

```sh
cd device-kit
node -v       # 22.2 or newer
npm ci
git status --short
```

If `npm ci` fails, correct that first; nothing else will run. If `git status` shows changes that are not yours,
leave them alone and keep them out of your commit.

Ask the developer, in one message, for whatever they have not given you:

1. **The DP export**, one of:
   - the Tuya "things data model" as a `.json` file;
   - the Tuya device specification as a `.json` file, version 1.1, which has DP ids;
   - `templates/datapoints.csv`, filled in, as a `.csv` file.
2. **The model name**, and a short readable name such as "4-gang screen switch".
3. **The fingerprint**: the `zigbeeModel` (such as `TS0601`) and every `manufacturerName` (such as
   `_TZE200_abcd1234`). Zigbee2MQTT shows both on the device's page once it has joined, as "Zigbee Model" and
   "Zigbee Manufacturer". Maxsen's Tuya developer may know them too.
4. **For a device with a screen**: each label's encoding and its longest length (step 4 has the choices).

You can start without 3 and 4. You cannot start without 1 and 2.

Read the export before you import it: the import keeps a copy in the repository. If it holds a `local_key`, a
token, an account or anything about a customer, stop and ask for a copy without it.

A model name that starts with `example-` marks an invented device. Never use it for a real one.

## Step 2: Import the export

```sh
npm run import -- path/to/export.json --model <model> --name "<readable name>" \
  --zigbee-model TS0601 --manufacturer _TZE200_abcd1234
```

Repeat `--manufacturer` for each name. Leave both fingerprint options out when the fingerprint is not known: the
spec then gets a placeholder, which matches no real device.

It writes three files:

- `datapoints/<model>.json`, the spec, from which everything else is made;
- a copy of the export in `datapoints/raw/`;
- `src/devices/<model>.mjs`, when there is none yet.

It prints its questions as `Ask the developer: …`, and saves those about DPs in the spec under `openQuestions`.
**It never decides.** Do not answer yet: step 3 can make the questions needless.

**When it fails**, nothing was written. The message names every problem.

- *A real Tuya export that is not read* (unknown shape, missing ids, unknown types): **stop and report it**, with
  the message. The importer has never met a real export, so the importer may be what is wrong. Do not reshape the
  JSON to get it through. The developer can fill in `templates/datapoints.csv` instead.
- *A CSV mistake*: tell the developer which cell. Correct it yourself only when they have told you the value.
- *"would be the property 'reset', which Zigbee2MQTT keeps for itself"* (also `read`, `write`, `command` and a few
  more): the DP needs another name. Agree one with the developer. Fill the `property` column of the CSV, or change
  that `code` in a copy of the JSON and import the copy. Say in your report that the code was changed.
- *"already exists"*: the model has a spec. For a newer export, run the command again with `--force`. It keeps what
  was set by hand for each DP whose id, code and type are unchanged, and prints what changed. Give it the
  new file where it is; do not first save it over the copy in `datapoints/raw/`. Tell the developer every change
  it prints, and go through the later steps again.

**Then check the DP numbers.** For the things data model it is not confirmed that `abilityId` is the DP number. Ask the
developer to compare two or three ids with the DP list on the product's page in the Tuya platform. If they differ, stop
and report it.

## Step 3: Check whether Zigbee2MQTT already knows the device

```sh
npm run check-upstream -- --model <model>
```

Find the answer in this list. Exit code 0 does not mean "go on": read the text.

**"has a placeholder fingerprint" (exit code 2).** The check means nothing yet. Ask for the fingerprint. If the
developer does not have it, ask whether every feature of the device is a Tuya DP (`TS0601`). If so, go on to step
4, and say in your report that the device may still turn out to be supported already. If they do not know, stop.
When the fingerprint arrives, put it into the spec by hand (`zigbeeModel`, `manufacturerNames`, and
`"fingerprintPlaceholder": false`), and start again from this step.

**"Already supported upstream as …", with "Do this next".** Take the **branded-reuse path**: do exactly what it
prints (add `"reuse"` to the spec, replace the source file, delete `openQuestions`). Skip the DP questions and go to
"Build" in step 4. Do not write a definition of your own.

**"has more than one answer for this device".** Which one applies depends on the device's firmware. **Do not choose.**
Ask the developer to pair the device with Zigbee2MQTT without a Maxsen converter and tell you the vendor and model it
shows. Until then, stop. With their answer, follow "Do this next", with that vendor and model in `"reuse"`.

**"The library has code that depends on this device being called …".** Stop, and report the device for manual handling.
Do not ship a reuse converter, even where another line says to take the reuse path.

**"Not in zigbee-herdsman-converters …. Write a new definition."** Look at `zigbeeModel` before you follow that:

- `TS0601`, with every feature a Tuya DP: go on to step 4.
- Anything else, such as `TS0001` or `TS011F`, is a **standard-cluster device**. This kit cannot define it, and the
  check does not say so. **Stop and report it** to the developer for manual handling. Do not write a definition.

**"The manufacturer names … do not lead to one answer".** They are different devices inside. Ask the developer for a
model name for each group, and add each as its own device. Stop until you have them.

**"Cannot use datapoints/…"** The spec has a mistake. Correct what the message names and run the check again.

## Step 4: Answer the questions and build

### Answer the questions (new definition only)

Open the spec. For each entry in `openQuestions`:

1. Put it to the developer in plain words, with the DP's number and code. Ask all of them in one message. Use what
   they have already told you, and say so.
2. Put the answer into the DP's fields. The question names the fields.
3. Delete the question. Do that **only** when it is answered, also when the answer is "no". When none is left, delete
   `openQuestions`.

The importer knows only common codes. Read every DP it did not ask about as well. If you cannot say what one does, or it
looks like one of the roles the import printed, ask about it too.

What the fields mean:

- `scale` is the number of decimal places: with `"scale": 1`, a reported 1234 is 123.4.
- `values` of an enum are in Tuya's number order: the first is 0. Never sort them.
- `gang` counts from 1. A switch with one gang needs none.
- `role` is what the DP does. Without one, a DP becomes a plain switch, number, choice or text named by its code, or
  by `property` when that is set.
- An `icon`, and a `raw` or `bitmap` DP without a role, is not supported yet. Leave it in the spec: the docs page lists it.

**Labels.** Three fields can come only from the device's maker or from a test on the device:

| Field | Choices |
| --- | --- |
| `encoding` | `utf8-hex4`: a string DP, each UTF-8 byte written as four hex digits. `utf8`: a string DP holding plain UTF-8. `utf8-raw`: a raw DP holding the UTF-8 bytes. |
| `maxLength` | the longest label the screen takes, a whole number |
| `maxUnit` | whether that length counts `bytes` or `chars` |

A `maxlen` in the export is Tuya's limit for the DP, not proof of what the screen shows. If nobody knows these three,
**stop here**. Leave the question in the spec, say what is missing and who can answer it, and leave the files uncommitted.

### Compare the spec with the export

Tests cannot find a wrong number here, so you must. Take the raw export and the spec side by side, and go through them DP by
DP: `id`, `code`, `type`, `access`, `min`, `max`, `scale`, `unit`, and `values` in their order. Every difference must
be one the developer told you to make. Say in your report that you did this, and list the differences.

On the reuse path there are no DPs to compare. Compare the features instead, in step 6.

### Build

```sh
npm run build
```

It writes `converters/<model>.mjs`. Never edit that file. A warning about a placeholder fingerprint is expected while
the spec has one.

**When it fails**, no converter was written, for any device:

- *"has … open questions"*: go back to the questions. Do not delete one to get past this.
- *a list of problems in the spec*: correct each one. If the correction is a fact about the device, ask.
- *"has "reuse" in its spec"* or *"has no "reuse""*, here or in the tests: the source file and the spec take different
  paths. Do what `npm run check-upstream` printed.

`src/devices/<model>.mjs` normally stays as the import or the check gave it. Read `src/lib/define.mjs` before you add
anything to it.

## Step 5: Write the tests

Create `tests/<model>.test.mjs`. `deviceSuite` checks what every device must do. Add your own cases with exact values:

| For each | Pin |
| --- | --- |
| label DP | the exact frame for a sample text |
| label length | a text one over the limit is refused and nothing is sent (once for each different limit) |
| sensor with a scale above 0 | the exact value for a sample report |
| enum the device depends on, such as a mode or a cover control | the exact frame for a choice that is not the first, or for a read-only DP the value of a report |

```js
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceSuite} from './device-suite.mjs';
import {frame} from './harness.mjs';

deviceSuite('<model>', ({open}) => {
  // utf8-hex4: every byte is four hex digits.
  test('the label of gang 1 is sent to DP 103', async () => {
    const {set} = await open();
    assert.deepEqual(await set({name_l1: 'Dapur'}), [frame.string(103, '00440061007000750072')]);
  });

  test('a label of 13 bytes is refused and nothing is sent', async () => {
    const {set, device} = await open();
    await assert.rejects(set({name_l1: 'Kamar Tidur 2'}), {
      message: 'The label "Kamar Tidur 2" is too long: this device allows 12 bytes.',
    });
    assert.deepEqual(device.endpoints[0].calls, []);
  });

  test('power is read in tenths of a watt', async () => {
    const {report} = await open();
    assert.deepEqual(await report(frame.value(19, 1234)), {power: 123.4});
  });

  test('gang 2 is put into scene mode on DP 19', async () => {
    const {set} = await open();
    assert.deepEqual(await set({mode_l2: 'scene'}), [frame.enum(19, 1)]);
  });
});
```

For the other encodings the expected frame is `frame.string(103, Buffer.from('Dapur', 'utf8').toString('latin1'))` for
`utf8`, and `frame.raw(103, Buffer.from('Dapur', 'utf8'))` for `utf8-raw`.

Work out each expected value yourself, from the raw export and the developer's answers. Never copy it from what the
converter gives. `tests/example-sw4-lcd.test.mjs`, `tests/example-plug-meter.test.mjs` and
`tests/example-curtain.test.mjs` show a screen switch, a meter and a cover.

**On the reuse path**, `deviceSuite('<model>')` compares the device with upstream. Add one case for each main feature
that checks a set sends what the upstream definition sends, as `tests/example-reuse-plug.test.mjs` does.

```sh
node --test tests/<model>.test.mjs
```

One failure is expected now: the docs page does not exist yet. For any other, find the cause. If the expected value
was wrong, say why. If the spec was wrong, correct it, build again and compare again. Never change a test only to
make it pass. If the cause is in `src/lib/` or `scripts/`, stop and report it.

## Step 6: Write the docs page

Copy `docs/devices/_template.md` to `docs/devices/<model>.md`, and follow the comment at its top. For a real device,
delete the first line ("Fictional example"). Then:

- Keep `Status: unverified`.
- Never write the table by hand. Paste the output of this, and paste it again after every change to the spec:

  ```sh
  npm run --silent docs-table -- --model <model>
  ```

  If it says it cannot load the converter, run `npm run build` first.
- Under "Not yet supported", list every DP the table calls "not yet supported", as `DP 111 (icon): what it would do`.
- With a placeholder fingerprint, keep the sentence that says so.
- Give the hardware checklist one line for each thing a person can see or do: each gang, each label, the longest label, a
  non-Latin label, each sensor, each setting. Leave every box empty.
- On the reuse path, compare the table with the export. Tell the developer about every feature the export has and the table
  lacks. Do not add one yourself.

Then run everything:

```sh
npm test
npm run build -- --check
```

Both must pass. The message of a failing docs test says what to change on the page. "is out of date" means the spec or source
changed after the last build: run `npm run build`, then the tests again.

## Step 7: Commit on a local branch and hand over

```sh
git switch -c device/<model>
git add datapoints/<model>.json datapoints/raw src/devices/<model>.mjs converters/<model>.mjs \
  tests/<model>.test.mjs docs/devices/<model>.md
git status --short
git commit -m "feat(device-kit): add <model>, unverified"
```

Before you commit, check that only this device's files are staged. For a device that was there before, write
"update" instead of "add". If the branch already exists, use
`git switch device/<model>`. If `git switch` fails, stop and ask; do not discard anything.

**Do not push, and do not open a pull request or merge**, even if your session normally pushes its work. The repository is
public, and only the owner decides whether this model's files may be. If the session runs on a temporary machine, tell the
developer that the branch exists only there, and ask how they want to receive it.

Tell the developer, in plain words:

1. **What was made**: the model, its path (new definition or branded reuse), the branch and the files.
2. **That it is unverified**: it has passed tests on a computer and has never run on a device.
3. **What you compared**: the spec with the raw export, line by line, and every difference.
4. **What you were told**, and by whom: the roles, the label encoding and length, the fingerprint.
5. **What is open**: a placeholder fingerprint, DPs not yet supported, anything you could not confirm.
6. **What to do next**: install `converters/<model>.mjs` as the docs page says, then do its hardware checklist. Paste
   the checklist into your message. Only a person who has done every line may change the status.
7. **That the repository is public**: nothing was pushed, and the owner decides whether it may be.
