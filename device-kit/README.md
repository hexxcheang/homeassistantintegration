# Maxsen device kit

This kit teaches Zigbee2MQTT the Maxsen Zigbee devices, so that their switches, sensors and screen labels
appear in Home Assistant. You give it a device's list of Tuya datapoints (DPs). It gives you one tested file,
an *external converter*, that you copy to Zigbee2MQTT.

It makes new definitions for devices whose every feature is a Tuya DP. Their Zigbee model is usually
`TS0601`. A device that Zigbee2MQTT already supports under another brand is republished under the Maxsen
name. Any other device needs a developer to handle it by hand.

The devices in the kit now, whose names start with `example-`, are invented. They are not Maxsen products.

## What is not proven yet

- The kit has only run against its own tests. No converter has been loaded by a real Zigbee2MQTT or tried on
  a real device.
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
  Tuya platform. Types are `bool`, `value`, `enum`, `string`, `raw` and `bitmap`; access is `ro`, `wo` or `rw`. Separate the
  `values` of an enum with `|`, in Tuya's order.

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
   `datapoints/raw/`, prints questions, and says what each other DP will become. Without the last two options the spec gets a
   placeholder manufacturer name and assumes the Zigbee model `TS0601`. Until both are known, do not expect the converter to
   match the real device.
2. **Check** whether Zigbee2MQTT already supports the device:

   ```sh
   npm run check-upstream -- --model <model>
   ```

   If it does, follow the steps it prints, and go on at step 4. If it lists several answers, pair the device and
   use the one Zigbee2MQTT shows. If it asks for manual handling, stop: the kit cannot do this device. With a placeholder
   fingerprint it cannot answer yet. For a `TS0601` or unknown Zigbee model go on, and run it again when the device has been
   paired. For any other Zigbee model, find out the manufacturer name first: the kit defines only devices whose every feature is
   a DP, and the import saves a question that says so.
3. **Answer the questions** saved in the spec under `openQuestions`. Fill in the fields each one names, then delete it.
   The build skips a device that still has one, and builds the others.
   Give each DP a readable `name`, and a `property` where its entity should be named otherwise than its code. An icon takes no
   `gang`. Then compare the spec with the export, line by line: no test can find a wrong DP number, scale or enum order.
4. **Build** the converter, `converters/<model>.mjs`:

   ```sh
   npm run build -- --model <model>
   ```

   This also proves that the file loads on its own. `npm run build` builds every device.

5. **Write the tests** in `tests/<model>.test.mjs`. Start from `tests/example-sw4-lcd.test.mjs`, or for a device
   supported under another brand from `tests/example-reuse-plug.test.mjs`. Add a case with exact values for each label,
   each scaled sensor and each important choice.
6. **Write the docs page**: copy `docs/devices/_template.md` to `docs/devices/<model>.md`, and paste in the table that this
   prints:

   ```sh
   npm run --silent docs-table -- --model <model>
   ```

7. **Check everything**, then commit on a branch:

   ```sh
   npm test
   npm run build -- --check
   ```

This repository is public. Do not push a real device's files until the owner has said that the model may be public.

**When Tuya's export changes**, switch to the device's branch first, so that the import finds the spec.
Then import the new file with `--force`. What you set by hand stays for each DP whose id, code
and type are unchanged, and the import prints what changed. Then answer any new questions, build, paste the table again and
test.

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
| A number in quotes: `… takes a number from 0 to 100, not "50".` | In an automation or MQTT message, send `50`, not `"50"`. |
| On import, a DP whose code Zigbee2MQTT keeps for itself, such as `reset`, `read`, `write` or `command` | Change the code in the export file, or use the CSV template and fill in `property`. |

**Write screen labels one per message.** Change one label at a time from Home Assistant. A message with several values is sent
DP by DP, so part of it can be sent before a label that is too long is refused.

## The hardware checklist

Each page in `docs/devices/` ends with a checklist for a person with the device in hand. Tick a line only after seeing it
work. Only a person who has done every line may change the page's status from `unverified` to `verified`. The
assistant never does, and an `example-` device can never be verified. If a line fails, leave the status, and correct the
spec or report what you saw.

## When Zigbee2MQTT is updated

The kit is tested with `zigbee-herdsman-converters` 26.139.0, the device library inside Zigbee2MQTT 2.14.4. When the
add-on moves to a newer Zigbee2MQTT, move the kit too. Do it on the default branch first. Real devices may be on local
branches of their own, `device/<model>`, and are then not in your working tree: bring each of those branches up to date,
and do steps 3 to 6 on each.

1. Look up the add-on's Zigbee2MQTT version, and ask which library version it uses:

   ```sh
   npm view zigbee2mqtt@<version> dependencies.zigbee-herdsman-converters
   ```

2. Set exactly that version in `package.json`, without `^`, and change both versions in this section.
3. Run `npm install`, `npm test` and `npm run build`. A newer library can change what a reused device has. If a device's test
   then says that the table on its docs page differs, run `npm run --silent docs-table -- --model <model>` and paste the
   table again.
4. Review every change in `converters/`.
5. Run `npm run check-upstream -- --model <model>` for every device: the new library may support one it did not before.
6. **Reinstall every converter that reuses an upstream device** (its spec has `"reuse"`), after the build. It names the
   vendor and model it wraps. If the library has renamed that device, the build fails here, and the old file on a Home
   Assistant stops loading. Correct `"reuse"` with what step 5 prints, then build, test and install the new file.

## What is where

| Path | What it holds |
| --- | --- |
| `datapoints/` | the spec of each device, and in `datapoints/raw/` the export it came from |
| `src/devices/` | the source of each device; `src/lib/` is shared |
| `converters/` | the files to install, made by `npm run build`; never edit them |
| `tests/` | the tests |
| `docs/devices/` | a page for each device |
