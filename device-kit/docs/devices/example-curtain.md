**Fictional example: not a real Maxsen product.**

# example-curtain: Example curtain motor

Status: unverified

## What it is

A curtain motor that opens, stops, closes and moves to a position, with a setting for the motor direction.

## Fingerprint

- zigbeeModel: `TS0601`
- manufacturerName: `_TZE200_maxsenex3`

## Datapoints

| id | code | type | access | Home Assistant entity |
|----|------|------|--------|-----------------------|
| 1 | control | enum | rw | Cover: open, stop and close (`state`) |
| 2 | percent_control | value | rw | Cover: target position (`position`) |
| 3 | percent_state | value | ro | Cover: reported position (`position`) |
| 5 | control_back_mode | enum | rw | Select `direction` |
| 7 | work_state | enum | ro | Sensor `work_state` |

## Not yet supported

Icon DPs, and raw or bitmap DPs without a role, are left out of the converter: Home Assistant shows
nothing for them.

- Nothing: every DP above is supported.

## Install on Home Assistant

1. Copy `converters/example-curtain.mjs` into Zigbee2MQTT's `external_converters` folder, which sits beside its
   `configuration.yaml`. Create the folder if it is not there.
2. Restart Zigbee2MQTT.
3. Turn on "Permit join" and put the device into pairing mode.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen example-curtain".
- [ ] Open, stop and close from Home Assistant each move or halt the curtain as named.
- [ ] A position set from Home Assistant is where the curtain stops.
- [ ] The position follows the curtain when it is moved by hand or by its own remote.
- [ ] A fully open curtain shows as 100 % and open, and a fully closed one as 0 % and closed.
- [ ] Each motor direction choice (`forward`, `back`) turns the motor the way it says.
- [ ] The work state shows `opening` while the curtain opens and `closing` while it closes.

Only a person who has done every line may change Status to verified.
