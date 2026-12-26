**Fictional example: not a real Maxsen product.**

# example-plug-meter: Example metering plug

Status: unverified

## What it is

A smart plug with one socket that measures energy, current, power and voltage, with a countdown timer and a child lock.

## Fingerprint

- zigbeeModel: `TS0601`
- manufacturerName: `_TZE200_maxsenex2`

## Datapoints

| DP | Code | Type | Access | Home Assistant entity |
|----|------|------|--------|-----------------------|
| 1 | switch_1 | bool | rw | Switch `state` |
| 9 | countdown_1 | value | rw | Number `countdown` (s) |
| 17 | add_ele | value | ro | Sensor `energy` (kWh) |
| 18 | cur_current | value | ro | Sensor `current` (A) |
| 19 | cur_power | value | ro | Sensor `power` (W) |
| 20 | cur_voltage | value | ro | Sensor `voltage` (V) |
| 41 | child_lock | bool | rw | Switch `child_lock` |

## Not yet supported

Icon DPs, and raw or bitmap DPs without a role, are left out of the converter: Home Assistant shows
nothing for them.

- Nothing: every DP above is supported.

## Install on Home Assistant

1. Copy `converters/example-plug-meter.mjs` into Zigbee2MQTT's `external_converters` folder, which sits beside its
   `configuration.yaml`. Create the folder if it is not there.
2. Restart Zigbee2MQTT.
3. Turn on "Permit join" and put the device into pairing mode.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen example-plug-meter".
- [ ] The socket switches from Home Assistant, and a press on the plug's button is reported.
- [ ] A countdown set from Home Assistant switches the socket when it runs out.
- [ ] The child lock stops the button on the plug from switching the socket.
- [ ] Energy rises while a load runs, at a plausible rate for that load.
- [ ] Current is plausible for the load.
- [ ] Power is plausible for the load.
- [ ] Voltage is plausible for the mains supply.

Only a person who has done every line may change Status to verified.
