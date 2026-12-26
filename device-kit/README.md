# Maxsen device kit

This kit teaches Zigbee2MQTT the Maxsen Zigbee devices, so that their switches, sensors and screen labels
appear in Home Assistant. You give it a device's list of Tuya datapoints (DPs). It gives you one tested file,
an *external converter*, that you copy to Zigbee2MQTT.

It makes new definitions for devices whose every feature is a Tuya DP. Their Zigbee model is usually
`TS0601`. A device that Zigbee2MQTT already supports under another brand is republished under the Maxsen
name. Any other device needs a developer to handle it by hand.

The devices in the kit now, whose names start with `example-`, are invented. They are not Maxsen products.

## What is not proven yet

- The converters have been loaded and exercised by the real Zigbee2MQTT 2.14.4 software with a simulated radio. They
  have never run on a real device or radio, or with a real MQTT broker or Home Assistant.
- The importer was written from Tuya's documentation and has never read a real export. It is not confirmed that
  `abilityId` in the things data model is the DP number. Compare a few with the DP list in the Tuya platform.

So every device starts as `unverified`, and stays so until a person has done its hardware checklist.

## Set up

You need Node 22 (22.2 or newer; check with `node -v`). From the repository folder:

```sh
cd device-kit
npm ci
npm test
```

Every command in this guide runs in `device-kit/`.

## What you need for a device

**1. The DP list**, in one of three forms:

- **Things data model** (JSON). In the Tuya developer platform's API Explorer, run "Query Things Data Model" for the device
  and save the whole answer as a `.json` file.
- **Device specification** (JSON). Run `GET /v1.1/devices/{device_id}/specifications` and save the answer. Version 1.0 of
  this request has no DP numbers and cannot be used.
- **By hand.** Fill in a copy of `templates/datapoints.csv`, one row for each DP, from the product's DP list in the
  Tuya platform. The columns are explained under "Each datapoint" below. Separate the `values` of an enum with `|`, in
  Tuya's order. Save the file with commas, not semicolons, and as UTF-8.

The export is copied into this repository, which is public. Remove keys, tokens and anything about a customer first.

**2. The fingerprint.** Pair the device with Zigbee2MQTT and open its page. "Zigbee Model" and "Zigbee
Manufacturer" are the two names. A device that is not supported yet shows them too.

**3. For a device with a screen:** how its labels are encoded, and how long they may be, in bytes or in characters. Only the
device's maker, or a test on the device, can answer this. The encodings are:

- `utf8-hex4`: each UTF-8 byte written as four hex digits in small letters. `Hi` is `00480069`, and `ü` is `00c300bc`.
- `utf8`: plain UTF-8 text.
- `utf8-raw`: the UTF-8 bytes in a raw DP.

There are two kinds of label. `label` is the text the screen shows for a gang's switch; `scene_label` is the text it shows for that gang's scene
button, on devices that have scene buttons.

## Add a device with the assistant

Open Claude Code in this repository and type `/add-maxsen-device`, with the path of the export. It asks what
it cannot know, makes and tests the files, and commits them on the branch `device/<model>`. It does not push. Read its
summary and the changes before you use them.

The branch is where the session runs. On your own computer it stays there. **In a cloud session it is lost when the session
ends**, because it was not pushed. Take the files before you close the session, or have the owner decide first where the files
of real devices are kept. If you do not say how you want them, the assistant makes a patch and tells you where it is. `git am`
puts a patch into another clone of this repository.

You do not need the fingerprint to start. The device is then made with a placeholder, on the assumption that every feature
is a Tuya DP. If the assistant has to wait for an answer, it commits the unfinished device with what it knows so
far, and the next session carries on from there.

## Add a device by hand

`<model>` is the model name, such as `MX-SW4`. Work on the device's own branch, `device/<model>`. Create it from the
repository's default branch, never from another device's branch, or switch to it if it is there already.

1. **Import** the export:

   ```sh
   npm run import -- path/to/export.json --model <model> --name "4-gang screen switch" \
     --zigbee-model TS0601 --manufacturer _TZE200_abcd1234
   ```

   This writes the spec `datapoints/<model>.json` and the source `src/devices/<model>.mjs`, keeps the export in
   `datapoints/raw/` (only the newest one of each model), prints questions, and says what each other DP will become.
   Without the last two options the spec gets a placeholder manufacturer name and assumes the Zigbee model `TS0601`. Until both are known,
   do not expect the converter to match the real device.
2. **Check** whether Zigbee2MQTT already supports the device:

   ```sh
   npm run check-upstream -- --model <model>
   ```

   If it does, follow the steps it prints, and go on at step 4. If it lists several answers, pair the device and
   use the one Zigbee2MQTT shows. If it asks for manual handling, stop: the kit cannot do this device. With a placeholder
   fingerprint it cannot answer yet. If it says that the library has a name which differs only in letter case, compare both with what
   Zigbee2MQTT shows, and correct the spec if it is wrong. For a `TS0601` or unknown Zigbee model go on, and run it again when
   the device has been paired. For any other Zigbee model, find out the manufacturer name first: the kit defines only devices whose every feature is
   a DP, and the import saves a question that says so.
3. **Answer the questions** saved in the spec under `openQuestions`. Fill in the fields each one names, then delete it.
   The build skips a device that still has one, and builds the others.
   Give each DP a readable `name`, and a `property` where its entity should be named otherwise than its code. An icon takes no
   `gang`. Every field is explained under "The fields of a spec" below.
   Leave what the export says as it is: the device's test compares the two, and fails for a different DP number, code, type, access,
   range, scale, step, unit or order of values. Where the spec must differ on purpose, give the reason in that DP's `differsFromExport`.
4. **Build** the converter, `converters/<model>.mjs`:

   ```sh
   npm run build -- --model <model>
   ```

   This also proves that the file loads on its own. `npm run build` builds every device. If it warns that the Zigbee model is not
   `TS0601`, go back to step 2.

5. **Write the tests** in `tests/<model>.test.mjs`. Start from `tests/example-sw4-lcd.test.mjs`, or for a device
   supported under another brand from `tests/example-reuse-plug.test.mjs`. Add a case with exact values for each label,
   each scaled sensor and each important choice. The label encoding is the one thing in the frames that the comparison with
   the export does not cover, because no export says it. Only the exact case you write, and the hardware checklist, can find it wrong.
6. **Write the docs page**: copy `docs/devices/_template.md` to `docs/devices/<model>.md`, and paste in the table that this
   prints:

   ```sh
   npm run --silent docs-table -- --model <model>
   ```

   The device's test fails while anything of the template is left on the page, such as a `<…>` or the comment at the top, and
   when the hardware checklist is missing.

7. **Check everything**, then commit on a branch:

   ```sh
   npm test
   npm run build -- --check
   ```

This repository is public. Do not push a real device's files until the owner has said that the model may be public.

**When Tuya's export changes**, switch to the device's branch first, so that the import finds the spec.
Then import the new file with `--force`. What you set by hand stays for each DP whose id, code
and type are unchanged. A difference in `differsFromExport` stays while the export still says the same; where the export changed, its new
value is taken and the entry goes. The import prints what changed, and deletes an earlier raw copy in the
other format. Then answer any new questions, build, paste the table again and test.

**When you review a device**, read its spec, its page and its test, and `src/`. The file in `converters/` is generated from the spec and
`src/`, and `npm run build -- --check` proves that it is what they give.

## The fields of a spec

A spec is `datapoints/<model>.json`. The importer writes it, and you complete it.

### The device

| Field | What it holds |
| --- | --- |
| `schema` | always 1 |
| `model` | the model name; the files are named after it |
| `name` | a short readable name |
| `fictional` | `true` only for an invented `example-` device |
| `tuyaProductId` | the Tuya product id, or `null` |
| `zigbeeModel` | the Zigbee model, exactly as Zigbee2MQTT shows it |
| `manufacturerNames` | a list of every manufacturer name the device has, exactly as Zigbee2MQTT shows it |
| `fingerprintPlaceholder` | `true` until both of these are known |
| `timeSync` | how to answer when the device asks for the time: `"1970"` or `"2000"`, the year its clock counts from, or `"off"` for no answer. Without it there is no answer. Try the first; the second is right when the device then shows a wrong time or weekday. |
| `openQuestions` | what is still to be answered; the build skips the device while there is one |
| `reuse` | the `vendor` and `model` of the upstream device to republish. Such a device takes everything else from upstream, also its answer to a request for the time, and needs no `datapoints`. |
| `datapoints` | the list of DPs |

### Each datapoint

Every field but the last is also a column of `templates/datapoints.csv`, in this order. Leave out what does not apply.

| Field | What it holds |
| --- | --- |
| `id` | the DP number, 1 to 255 |
| `code` | Tuya's code for the DP |
| `name` | a readable name; the code when empty |
| `type` | `bool`, `value`, `enum`, `string`, `raw` or `bitmap` |
| `access` | `ro` (the device reports it), `wo` (it can be set) or `rw` (both) |
| `min` | for a `value`: the smallest number, before scaling |
| `max` | for a `value`: the largest number, before scaling |
| `scale` | for a `value`: the number of decimal places. With 1, a reported 1234 is 123.4. |
| `step` | for a `value`, optional: the distance between two allowed numbers, before scaling, counted from `min`. With scale 1 and step 5, Home Assistant offers steps of 0.5. A set between two steps is refused. |
| `unit` | for a `value`: the unit, which may be empty |
| `values` | for an `enum`: the names in Tuya's order. The first is number 0. Never sort them. |
| `role` | what the DP does, from the table below. Without one it becomes a plain switch, number, choice or text. |
| `gang` | which gang it belongs to, counted from 1. A device with one switch needs none. |
| `property` | the name of its entity, where that is not to be the code. A role gives its own name, and ignores this. |
| `encoding` | for a label: `utf8-hex4`, `utf8` or `utf8-raw`, explained above |
| `maxLength` | for a label: the longest text the screen takes |
| `maxUnit` | for a label: whether that length counts `bytes` or `chars` |
| `differsFromExport` | the reason for each field in which this DP differs from its export on purpose, such as `{"max": "the device takes no more than 90"}`. An entry for a field that does not differ fails the test. A scale, or in the CSV a unit, that the export leaves out is your answer and needs no entry. |

### The roles

| Role | DP type | What it becomes |
| --- | --- | --- |
| `switch` | `bool` | the on/off switch of a gang, or of the device |
| `label` | string or raw | the text the screen shows for a gang's switch |
| `scene_label` | string or raw | the text the screen shows for a gang's scene button |
| `scene` | any | a gang's scene button, as a trigger |
| `backlight` | `bool` or `value` | the backlight |
| `power` | `value` | the power reading |
| `current` | `value` | the current reading |
| `voltage` | `value` | the voltage reading |
| `energy` | `value` | the energy reading |
| `cover_control` | `enum` | open, stop and close of a cover |
| `cover_position` | `value` | the position of a cover: one DP to set it, and one more that only reports it |
| `icon` | any | nothing yet; it is only recorded |

`label`, `scene_label` and `scene` need a `gang`, `switch` may have one, and the other roles take none.

## Install a converter on Home Assistant

1. Copy `converters/<model>.mjs` into the folder `external_converters` beside Zigbee2MQTT's `configuration.yaml`. In the
   Home Assistant add-on that is usually `/config/zigbee2mqtt/external_converters`; the add-on's `data_path` setting
   says where. Create the folder if it is not there.
2. Restart Zigbee2MQTT. Its log says `Loaded external converter`.
3. Turn on "Permit join" and pair the device. It appears as "Maxsen" and its model name.

To update a converter, replace the file and restart Zigbee2MQTT.

If the log says the converter "was ignored and renamed", Zigbee2MQTT could not load it and added `.invalid` to the
file's name. The reason is in the same line. Install a corrected file, and delete the `.invalid` one.

## When something is refused

A refused value is not sent. The reason is in Zigbee2MQTT's log.

| What was refused | What to do |
| --- | --- |
| A label over the model's limit: `The label "…" is too long: this device allows 12 bytes.` | Shorten it. In bytes, a plain Latin letter counts 1 and a Chinese character 3. |
| A value outside the DP's range: `… takes a number from 0 to 100, not 150.` | Use a value in the range. If the device does take it, the range in the spec is wrong. |
| A value between two steps: `… goes in steps of 0.5 from 5, so it cannot be 21.3.` | Use a value on a step. If the device does take it, the step in the spec is wrong. |
| A number in quotes: `… takes a number from 0 to 100, not "50".` | In an automation or MQTT message, send `50`, not `"50"`. |
| `true` or `null` as a label: `The label must be text, not true.` | Zigbee2MQTT reads these words as JSON, not as text. Write `True`, or another text. |
| On import, a DP whose code Zigbee2MQTT keeps for itself, such as `reset`, `read`, `write` or `command` | Change the code in the export file, or use the CSV template and fill in `property`. |

A label that looks like a number is not refused, but it is sent as that number's digits: `1.0` shows as `1`.

**Send one value per message to a multi-gang device.** Change one thing at a time from Home Assistant, and do not put the values
of several gangs into one MQTT message:

- `{"state_l1": "ON", "state_l2": "ON"}` switches both gangs, but Zigbee2MQTT then publishes a wrong key, `state_l2_l1`, and keeps the
  old state of gang 2 until the device reports it. This is the same with devices that Zigbee2MQTT itself supports.
- A message is sent DP by DP, so part of it can be sent before another part, such as a label that is too long, is refused.

## The hardware checklist

Each page in `docs/devices/` ends with a checklist for a person with the device in hand. Tick a line only after seeing it
work. Only a person who has done every line may change the page's status from `unverified` to `verified`; the device's test
refuses `verified` while a box is empty. The assistant never does, and an `example-` device can never be verified. If a line fails, leave the status,
and correct the spec or report what you saw.

## When Zigbee2MQTT is updated

The kit is tested with `zigbee-herdsman-converters` 26.139.0, the device library inside Zigbee2MQTT 2.14.4. When the
add-on moves to a newer Zigbee2MQTT, move the kit too. Do it on the default branch first. Real devices may be on local
branches of their own, `device/<model>`, and are then not in your working tree: bring each of those branches up to date,
and do steps 3 to 7 on each.

1. Look up the add-on's Zigbee2MQTT version, and ask which library version it uses:

   ```sh
   npm view zigbee2mqtt@<version> dependencies.zigbee-herdsman-converters
   ```

2. In `package.json`, set the library to exactly that version, without `^`, and `zigbee2mqtt` under `config` to the version of
   Zigbee2MQTT. Change both versions in this README too.
3. Run `npm install`, `npm test` and `npm run build`. A newer library can change what a reused device has. If a device's test
   then says that the table on its docs page differs, run `npm run --silent docs-table -- --model <model>` and paste the
   table again.
4. Try the converters in the real Zigbee2MQTT:

   ```sh
   npm run test:z2m
   ```

   This downloads that version into a temporary folder and runs it with a simulated radio. Every converter must load and
   match its device; each example also sends one value and reads one report. The folder is deleted afterwards. It is not part of
   `npm test`.
5. Review every change in `converters/`.
6. Run `npm run check-upstream -- --model <model>` for every device: the new library may support one it did not before.
7. **Reinstall every converter that reuses an upstream device** (its spec has `"reuse"`), after the build. It names the
   vendor and model it wraps. If the library has renamed that device, the build fails here, and the old file on a Home
   Assistant stops loading. Correct `"reuse"` with what step 6 prints, then build, test and install the new file.

## What is where

| Path | What it holds |
| --- | --- |
| `datapoints/` | the spec of each device, and in `datapoints/raw/` the export it came from |
| `src/devices/` | the source of each device; `src/lib/` is shared |
| `converters/` | the files to install, made by `npm run build`; never edit them |
| `tests/` | the tests; `tests/z2m/` holds the check in the real Zigbee2MQTT |
| `docs/devices/` | a page for each device |
