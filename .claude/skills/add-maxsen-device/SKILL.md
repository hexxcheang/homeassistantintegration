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
- **A green build or test is not an answer either.** Tests compare the converter with the spec, and the spec with the raw export.
  They cannot see a wrong role, label encoding or length, or a mistake in the export itself.
- **The device stays `unverified`.** Only a person who has done its whole hardware checklist changes that.
- **This repository is public: do not push, and do not merge.** See step 7.
- **Stop when a step says stop.** Do not work around it. Leave things as "When you stop or wait" says.
- **A missing fingerprint is no reason to stop.** The device is made with a placeholder (step 3).

## When you stop or wait

Do this whenever a step says stop, and whenever you end your turn waiting for the developer after the import, **as long as the
device is not finished**. It is finished with the last commit in step 7: the question there, how the developer wants to receive the
files, is not a wait. Nothing they told you may live only in the conversation.

1. **Write every answer into the spec.** When it settles a question, fill in the fields and delete the question. When it
   settles only part of one, the fields would make the spec invalid. Then rewrite the question to hold what is known and
   ask for the rest, and keep its beginning, up to the codes in brackets:
   `DPs 103-104 (name_1, name_2) are the labels of gangs 1 and 2, encoding utf8-hex4. What is the longest label, in bytes or characters?`
2. **Put everything else that is needed into `openQuestions`, worded as a question.** That includes a device a person must handle:
   `Who will handle this device by hand? The library has code that depends on the name QT06_2.`
   Only a missing fingerprint is not a question there: `"fingerprintPlaceholder": true` records it.
3. **Run `npm run build`.** With a question open, it must say `Skipped <model>` and build the other devices. With none open, it
   builds this device too; when the fingerprint is not known it then prints the warning that `<model>` has a placeholder
   fingerprint. Both are right. If it reports a problem in the spec, correct that.
4. **Commit on the device's branch** (step 1), as unfinished:

   ```sh
   git add datapoints/<model>.json 'datapoints/raw/<model>.*' src/devices/<model>.mjs
   git commit -m "wip(device-kit): <model>, unfinished" -m "Still needed: <what, and from whom>"
   ```

   Add the converter, the test and the docs page too when they exist.
5. **Tell the developer** what is still needed, who can answer it, and that the unfinished work is on the branch
   `device/<model>`, not pushed. In a cloud session, also make the patch of step 7.

If the import failed, there is no spec. Copy the export to `datapoints/raw/` under the name `<model>`, commit that file
alone, and write the answers you have into the commit message. Never commit an export that holds a secret or
customer data: use `git commit --allow-empty` for the message instead.

To carry on later, switch to the branch, read `git log -1` and `openQuestions`, and continue at the step that stopped.

## Step 1: Gather what you need

```sh
cd device-kit
node -v       # 22.2 or newer
git status --short
```

If `git status` shows changes that are not yours, leave them alone and keep them out of your commits.

Ask the developer, in one message, for whatever they have not given you:

1. **The DP export**, one of:
   - the Tuya "things data model" as a `.json` file;
   - the Tuya device specification as a `.json` file, version 1.1, which has DP ids;
   - `templates/datapoints.csv`, filled in, as a `.csv` file.
2. **The model name**, and a short readable name such as "4-gang screen switch".
3. **The fingerprint**, if it is known: the `zigbeeModel` (such as `TS0601`) and every `manufacturerName` (such as
   `_TZE200_abcd1234`). Zigbee2MQTT shows both on the device's page once it has joined, as "Zigbee Model" and
   "Zigbee Manufacturer". Maxsen's Tuya developer may know them too.
4. **For a device with a screen**, for each label:
   - whether it is a `label` or a `scene_label`. `label` is the text the screen shows for a gang's switch; `scene_label` is the text it shows for that gang's scene
     button, on devices that have scene buttons.
   - its encoding: each UTF-8 byte written as four hex digits (`utf8-hex4`), plain UTF-8 text (`utf8`), or the UTF-8 bytes in a
     raw DP (`utf8-raw`);
   - its longest length, and whether that counts bytes or characters.

You cannot start without 1 and 2. You can start without 3 and 4, and a device can be finished without 3.

Read the export before you import it: the import keeps a copy in the repository. If it holds a `local_key`, a
token, an account or anything about a customer, stop and ask for a copy without it.

A model name that starts with `example-` marks an invented device. Never use it for a real one.

### Settle the branch before you import

For an `example-` device, stay on the current branch. A real device has its own branch, `device/<model>`:

```sh
git branch --all --list "*device/<model>"
```

- **It exists**: `git switch device/<model>`. Its spec holds what was set by hand before, which a new import must
  find. If a command in this skill does not exist there, the branch has an older kit: ask the developer to bring it up to
  date, and wait.
- **It does not exist**: create it from the repository's default branch, never from another device's branch.

  ```sh
  git symbolic-ref --short refs/remotes/origin/HEAD
  ```

  This prints the default branch, such as `origin/main`. Put what it prints in place of `<default>` below. If it fails, run
  `git remote set-head origin -a` and try again. If that fails too, ask the developer which branch the kit lives on, and use that.

  ```sh
  git cat-file -e <default>:device-kit/package.json    # no output: the kit is on it
  git switch --no-track -c device/<model> <default>
  ```

  If `git cat-file` fails, the kit is not on the default branch yet: start from the branch you are on with
  `git switch -c device/<model>`, unless that is itself a `device/` branch. In that case ask which branch holds the kit.

If `git switch` fails, ask; do not discard anything. Then install what the kit needs:

```sh
npm ci
```

If that fails, correct it first; nothing else will run.

## Step 2: Import the export

```sh
npm run import -- path/to/export.json --model <model> --name "<readable name>" \
  --zigbee-model TS0601 --manufacturer _TZE200_abcd1234
```

Repeat `--manufacturer` for each name. Leave out what is not known. The spec then gets a placeholder manufacturer name,
and the Zigbee model `TS0601`, which is an assumption that every feature of the device is a Tuya DP. Until both are
known, do not expect the converter to match the real device.

It writes three files:

- `datapoints/<model>.json`, the spec, from which everything else is made;
- a copy of the export in `datapoints/raw/`, in place of any earlier copy;
- `src/devices/<model>.mjs`, when there is none yet.

It prints its questions as `Ask the developer: …`, and saves all but the one about the fingerprint in the spec under
`openQuestions`. One of them, for every new `TS0601` device, is whether the device shows or uses the time. Then it
prints one line for each other DP, saying what that will become. **It never decides.** Do not answer yet: step 3 can make
the questions needless.

For a Zigbee model other than `TS0601` it also saves a question that says so. It keeps the build from making a converter that
cannot work. Step 3 settles it: a device that is supported upstream loses its questions there, and any other is
reported and keeps this one.

**When it fails**, nothing was written. The message names every problem.

- *A real Tuya export that is not read* (unknown shape, missing ids, unknown types): **stop and report it**, with
  the message. The importer has never met a real export, so the importer may be what is wrong. Do not reshape the
  JSON to get it through. The developer can fill in `templates/datapoints.csv` instead.
- *A CSV mistake*: tell the developer which cell. Correct it yourself only when they have told you the value.
- *"would be the property 'reset', which Zigbee2MQTT keeps for itself"* (also `read`, `write`, `command` and a few
  more): the DP needs another name. Agree one with the developer. Fill the `property` column of the CSV, or change
  that `code` in a copy of the JSON and import the copy. Say in your report that the code was changed.
- *"already exists"*: the model has a spec. For a newer export, run the command again with `--force`. It keeps what
  was set by hand for each DP whose id, code and type are unchanged, and prints what changed. An entry in `differsFromExport`
  stays only while the export still says the same. Give it the
  new file where it is; do not first save it over the copy in `datapoints/raw/`. Tell the developer every change
  it prints, and go through the later steps again.

**Only for a things data model (a JSON with `services`): check the DP numbers.** It is not confirmed that its `abilityId` is
the DP number. Ask the developer to compare two or three ids with the DP list on the product's page in the Tuya platform. If
they differ, stop and report it. If they cannot look, go on, and say in your report that the DP numbers are not confirmed.
The other two forms give the DP number itself.

## Step 3: Check whether Zigbee2MQTT already knows the device

```sh
npm run check-upstream -- --model <model>
```

Find the answer in this list. Exit code 0 does not mean "go on": read the text.

**"has a placeholder fingerprint" (exit code 2).** The check means nothing yet. If you have not asked for the fingerprint, ask.
If it is not known:

- **The Zigbee model is not known either, or is `TS0601`: go on to step 4.** You work on the assumption that every feature
  is a Tuya DP. Do not ask the developer to confirm it, and do not stop for it. Say it on the docs page (step 6) and in your
  summary (step 7), and that the device may turn out to be supported already.
- **The Zigbee model is known and is another one**, such as `TS011F`: this check needs the manufacturer name. Wait for it.

When the fingerprint arrives later, put it into the spec by hand (`zigbeeModel`, `manufacturerNames`, and
`"fingerprintPlaceholder": false`), and start again from this step.

**"Already supported upstream as …"** If the output also says "The library has code that depends on …", "… which differs
from this device only in letter case" or "The manufacturer names … do not lead to one answer", follow that paragraph below first. Otherwise take the **branded-reuse
path**. Do not write a definition of your own, and skip the DP questions.

- With "Do this next": do exactly what it prints (add `"reuse"` to the spec, replace the source file, delete
  `openQuestions`). Then go to "Build" in step 4.
- Without it, and with none of the lines above: the spec already names this device. If it says to delete `openQuestions`, do that. Then go to "Build" in step 4.

**"has more than one answer for this device".** Which one applies depends on the device's firmware. **Do not choose.**

- With "The spec has chosen …": the choice was made before. Do not ask for pairing again. If it says to delete
  `openQuestions`, do that. Then go to "Build" in step 4.
- Without it: ask the developer to pair the device with Zigbee2MQTT without a Maxsen converter, and to tell you the vendor
  and model it shows, or that it shows the device as not supported. Until then, wait. With a vendor and model from the list,
  follow "Do this next" with those names in `"reuse"`.
- The list has "Not supported: otherwise", and the device shows as not supported: it is not upstream with its firmware. Do
  not add `"reuse"`. For a `TS0601` device go on to step 4; for any other, stop and report it for manual handling.

**"The library has code that depends on this device being called …".** Stop, and report the device for manual handling.
Do not ship a reuse converter, even where another line says to take the reuse path.

**"Not in zigbee-herdsman-converters …"** Read how it ends:

- *"Write a new definition."*: go on to step 4.
- *"This is a standard-cluster device …"*: this kit cannot define it. **Stop and report it** to the developer for manual
  handling. Do not write a definition.
- *"under this name."*: follow the next paragraph.

**"… which differs from this device only in letter case".** One of the two names is probably mistyped. Ask the developer to compare
both with what Zigbee2MQTT shows, and wait. If the spec was wrong, correct it and run the check again. If the spec is right as it
is, the rest of the output stands. Where it says "Not in … under this name", go on to step 4 for a `TS0601` device; for any
other, stop and report it for manual handling.

**"The manufacturer names … do not lead to one answer".** They are different devices inside. Ask the developer for a
model name for each group, and add each as its own device. Wait until you have them.

**"Cannot use datapoints/…"** The spec has a mistake. Correct what the message names and run the check again.

## Step 4: Answer the questions and build

### Answer the questions (new definition only)

1. **Ask everything in one message**, in plain words, with each DP's number and code:
   - every entry in `openQuestions`. Use what the developer has already told you, and say so.
   - every DP for which the import printed "no role fits": what it is, and what it should be called. Ask even when the code looks
     obvious, such as `temp_current`: the importer only did not know the code, and the name becomes the entity's name
     in Home Assistant. Say which name it gets if they do not mind.
2. **Put each answer into the DP's fields.** A question names its fields. Another name for a DP goes into `property`, in small
   letters with `_` for spaces.
3. **Give each DP a readable `name`**, such as "Switch 1" or "Room temperature", in place of the raw code. Users see it as
   the description of labels and of DPs without a role.
4. **Delete a question only when it is answered**, also when the answer is "no". When none is left, delete `openQuestions`.

What the fields mean:

- `scale` is the number of decimal places: with `"scale": 1`, a reported 1234 is 123.4.
- `step` is the distance between two allowed numbers, in the export's own numbers, before scaling: with scale 1, a step of 5 is 0.5.
  It comes from the export. A set between two steps is refused.
- `values` of an enum are in Tuya's number order: the first is 0. Never sort them.
- `gang` counts from 1. A switch with one gang needs none.
- `role` is what the DP does. Without one, a DP becomes a plain switch, number, choice or text named by its code, or
  by `property` when that is set.
- An `icon`, and a `raw` or `bitmap` DP without a role, is not supported yet. Leave it in the spec: the docs page lists it.
  An icon takes no `gang`. If the developer says which gang it belongs to, write that on the docs page only.
- `label` is the text the screen shows for a gang's switch; `scene_label` is the text it shows for that gang's scene
  button, on devices that have scene buttons.
- `timeSync` stands at the top of the spec, not in a DP. It says how the device is answered when it asks for the time: `"1970"`,
  `"2000"` or `"off"`. When the device uses the time and nobody knows which year is right, take `"1970"`, tell the developer so, and
  keep the clock line in the hardware checklist: only the device can show it.
- `differsFromExport` holds the reason for each field in which a DP differs from its export on purpose; see below.

`README.md` has every field and role in tables.

**Labels.** Three fields can come only from the device's maker or from a test on the device:

| Field | Choices |
| --- | --- |
| `encoding` | `utf8-hex4`: a string DP, each UTF-8 byte written as four hex digits. `utf8`: a string DP holding plain UTF-8. `utf8-raw`: a raw DP holding the UTF-8 bytes. |
| `maxLength` | the longest label the screen takes, a whole number |
| `maxUnit` | whether that length counts `bytes` or `chars` |

A `maxlen` in the export is Tuya's limit for the DP, not proof of what the screen shows. If nobody knows these three,
**stop here**, and say who can answer it.

### Compare the spec with the export

The device's test (step 5) does this for you. It reads the copy in `datapoints/raw/` and compares every DP's `id`, `code`, `type`,
`access`, `min`, `max`, `scale`, `step`, `unit`, and `values` in their order. It fails, and names the DP and the field, when they differ.
A scale or unit that the importer asked for is not compared, because the export does not give it.

- **Correct the spec** when a difference is a mistake.
- **Declare it** only when the developer told you to make it, in that DP, with their reason in a sentence:
  `"differsFromExport": {"max": "the device takes no more than 90"}`. Never declare a difference to get a test to pass.
- **Without a raw export** the test fails. For a spec written by hand, ask the developer to fill in `templates/datapoints.csv`, and
  save it in `datapoints/raw/` under the name `<model>`.

The label encoding is the one thing in the frames that this comparison does not cover, because no export says it. It needs an exact case
worked out by hand (step 5) and the hardware checklist.

On the reuse path there are no DPs to compare. Compare the features instead, in step 6.

### Build

```sh
npm run build -- --model <model>
```

It writes `converters/<model>.mjs`, after proving that the file loads on its own. Never edit that file. A warning about a
placeholder fingerprint is expected while the spec has one. A warning that the Zigbee model is not `TS0601` means that this kit
does not define the device: go back to step 3, unless the developer has confirmed that its every feature is a Tuya DP.

**When it fails**, nothing was written:

- *"has … open questions"*: go back to the questions. Do not delete one to get past this. (Without `--model`, the build
  skips such a device and builds the others.)
- *a list of problems in the spec*: correct each one. If the correction is a fact about the device, ask.
- *"would not load in Zigbee2MQTT"*: the reason follows. *'has "reuse" in its spec'* and *'has no "reuse" in its spec'* mean that
  the source file and the spec take different paths: do what `npm run check-upstream` printed. *"cannot reuse"* means that
  the library has no such device: run that check again.

`src/devices/<model>.mjs` normally stays as the import or the check gave it. Read `src/lib/define.mjs` before you add
anything to it.

## Step 5: Write the tests

Create `tests/<model>.test.mjs`. `deviceSuite` checks what every device must do, compares the spec with the raw export, and reads
the docs page. Add your own cases with exact values:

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

In `utf8-hex4` the hex digits are in small letters, four for each UTF-8 byte: `Hi` is `00480069`, and `ü` is `00c300bc`.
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

  If it says it cannot load the converter, run `npm run build -- --model <model>` first. If you just did, run the
  device's test to see why.
- Under "Not yet supported", list every DP the table calls "not yet supported", as `DP 111 (icon_1): what it would do`,
  with its number and code.
- With a placeholder fingerprint, keep the paragraph under "Fingerprint" that starts with "Placeholder.", without its "Assumed"
  sentence when the Zigbee model was given. Otherwise delete the paragraph.
- For a device with more than one gang, or with labels, keep the paragraph that says to send one value per message. A message with
  the values of several gangs sends the right frames, but Zigbee2MQTT then publishes a wrong state key.
- Give the hardware checklist one line for each thing a person can see or do: each gang, each label, the longest label, a
  non-Latin label, each sensor, each setting, and the clock when `timeSync` is `"1970"` or `"2000"`. Leave every box empty, and keep the
  sentence after the list.
- Leave no `<…>` and no comment of the template on the page: the test fails while there is one.
- On the reuse path, compare the table with the export. Tell the developer about every feature the export has and the table
  lacks. Do not add one yourself.

Then run everything:

```sh
npm test
npm run build -- --check
```

Both must pass. `--check` may say that it skipped another device; that is not about yours. The message of a failing docs test
says what to change on the page. "is out of date" means the spec or source
changed after the last build: run `npm run build`, then the tests again.

## Step 7: Commit and hand over

You are on the branch from step 1.

```sh
git branch --show-current
git add datapoints/<model>.json 'datapoints/raw/<model>.*' src/devices/<model>.mjs converters/<model>.mjs \
  tests/<model>.test.mjs docs/devices/<model>.md
git status --short
git commit -m "feat(device-kit): add <model>, unverified"
```

Before you commit, check that only this device's files are staged. For a device that was there before, write
"update" instead of "add".

**Do not push, and do not open a pull request or merge**, even if your session normally pushes its work. The repository is
public, and only the owner decides whether this model's files may be.

### In a cloud session, hand over a copy

The branch exists only on the machine of the session. In a cloud session it is lost when the session ends. You are in one when
your session's own instructions say that it runs in a cloud container, or when the working directory is a fresh clone with
none of the developer's other local branches. If you cannot tell, treat it as one.

Tell the developer, and ask how they want to receive the files. If they do not answer or do not know, make a patch of the
device's commits, in a folder outside the repository that they can open:

```sh
git format-patch -o <folder> <default>..device/<model>
```

`<default>` is the branch you started from in step 1. Name the folder's full path in your summary, say that it is the only copy
outside the branch, and that `git am` puts it into another clone. Never push the branch as a way to keep it.

### Summary

Tell the developer, in plain words:

1. **What was made**: the model, its path (new definition or branded reuse), the branch and the files.
2. **That it is unverified**: it has passed tests on a computer and has never run on a device.
3. **What was compared**: the test compared the spec with the raw export. List every difference in `differsFromExport`, with its reason.
4. **What you were told**, and by whom: the roles, the label encoding and length, whether it uses the time, the fingerprint.
5. **What is open**: DPs not yet supported, and anything you could not confirm. With a placeholder fingerprint, say:
   - only when the Zigbee model was not given: the device is assumed to be an all-DP (`TS0601`) device, which is not
     confirmed;
   - always: it may already be supported under another brand, and the converter cannot be tried until the device is paired, its
     Zigbee model and manufacturer name are in the spec, `npm run check-upstream -- --model <model>` has been run, and the
     converter is built again.
6. **What to do next**: install `converters/<model>.mjs` as the docs page says, then do its hardware checklist. Paste
   the checklist into your message. Only a person who has done every line may change the status.
7. **That the repository is public**: nothing was pushed, and the owner decides whether it may be.
