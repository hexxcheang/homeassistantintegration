**Fictional example: not a real Maxsen product.**

<!--
Copy this page to docs/devices/<model>.md and fill in every <...>.
- Keep the first line only for an example-… model. For a real device, delete it.
- Keep "Status: unverified". Only a person who has done the whole hardware checklist changes it, to
  "Status: verified". An example-… page can never say verified.
- Do not write the table under "## Datapoints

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

<For a device with screen labels:> Write screen labels one per message: change one label at a time from
Home Assistant, and do not put several into one MQTT `set` message. The values of a message are sent DP
by DP, so a message holding several can be partly sent before a too-long label is refused.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen <model>".
- [ ] <Each gang switches from Home Assistant, and a press on the wall is reported. One line per gang.>
- [ ] <Each label shows on the screen exactly as typed. One line per label.>
- [ ] <A label of the longest allowed length shows in full.>
- [ ] <A non-Latin label shows correctly.>
- [ ] <The backlight can be changed.>
- [ ] <Each sensor value is plausible. One line per sensor.>
- [ ] <One line for every other feature.>

Only a person who has done every line may change Status to verified.
