**Fictional example: not a real Maxsen product.**

<!--
Copy this page to docs/devices/<model>.md and fill in every <...>.
- Keep the first line only for an example-… model. For a real device, delete it.
- Keep "Status: unverified". Only a person who has done the whole hardware checklist changes it, to
  "Status: verified". An example-… page can never say verified.
- Do not write the table by hand. It is the output of npm run --silent docs-table -- --model <model>,
  which needs a built converter. Paste it again whenever the spec changes.
- A model whose spec has "reuse" keeps the section "Upstream device" and drops "Datapoints" and
  "Not yet supported". Every other model does the opposite.
- npm test fails while a <...> or this comment is left, or when the hardware checklist has no box or lacks its last sentence.
- Delete this comment, and every line that does not apply to the device.
-->

# <model>: <name>

Status: unverified

## What it is

<One or two sentences: the kind of device, how many gangs, what it measures or moves.>

## Fingerprint

- zigbeeModel: `<zigbeeModel>`
- manufacturerName: `<manufacturerName>`

<Only when the spec has "fingerprintPlaceholder": true. Leave out the "Assumed" sentence when the Zigbee model
was given:>
Placeholder. Assumed to be an all-DP (TS0601) device; not confirmed. When the device is paired: put its Zigbee
model and manufacturer name in the spec, run `npm run check-upstream -- --model <model>`, and rebuild.

## Upstream device

<Only for a model whose spec has "reuse":> zigbee-herdsman-converters already supports this device under
another brand. The converter republishes that definition as a Maxsen device and changes nothing else in it.
<When npm run check-upstream lists more than one answer: which variant this is, and what decides between them.>

<the output of npm run --silent docs-table -- --model <model>>

## Datapoints

<the output of npm run --silent docs-table -- --model <model>>

## Not yet supported

Icon DPs, and raw or bitmap DPs without a role, are left out of the converter: Home Assistant shows
nothing for them.

- <DP id (code): what it would do. Write "Nothing: every DP above is supported." when there is none.>

## Install on Home Assistant

1. Copy `converters/<model>.mjs` into Zigbee2MQTT's `external_converters` folder, which sits beside its
   `configuration.yaml`. Create the folder if it is not there.
2. Restart Zigbee2MQTT.
3. Turn on "Permit join" and put the device into pairing mode.

<For a device with more than one gang, or with screen labels:> Send one value per message: change one thing at a
time from Home Assistant, and do not put several into one MQTT `set` message. After a message for several
gangs, Zigbee2MQTT shows a wrong state until the device reports. The values of a message are sent DP by DP, so a
message holding several can be partly sent before one of them is refused.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] <For a model with "reuse":> Paired without the converter, Zigbee2MQTT shows it as the upstream device above.
- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen <model>".
- [ ] <Each gang switches from Home Assistant, and a press on the wall is reported. One line per gang.>
- [ ] <Each label shows on the screen exactly as typed. One line per label.>
- [ ] <A label of the longest allowed length shows in full.>
- [ ] <A non-Latin label shows correctly.>
- [ ] <The backlight can be changed.>
- [ ] <Each sensor value is plausible. One line per sensor.>
- [ ] <For a spec with "timeSync" set to "1970" or "2000":> The clock on the device shows the right time and weekday, also after
  the device has been without power.
- [ ] <One line for every other feature.>

Only a person who has done every line may change Status to verified.
