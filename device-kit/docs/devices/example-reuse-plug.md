**Fictional example: not a real Maxsen product.**

# example-reuse-plug: Example rebranded metering plug

Status: unverified

## What it is

A smart plug with one socket that measures power, current, voltage and energy, with a countdown timer and a
child lock. It stands for a plug that another brand already sells and Maxsen sells under its own name.

## Fingerprint

- zigbeeModel: `TS011F`
- manufacturerName: `_TZ3008_xvfd3nkp`

This is the fingerprint of the real plug named below, because the converter has to find a real upstream
device. Do not install this example beside such a plug: it would be shown as a Maxsen device.

## Upstream device

zigbee-herdsman-converters 26.139.0 already supports this device under another brand: it is a white label of
the definition Tuya `TS011F_plug_1`, a standard-cluster plug without Tuya datapoints. The converter republishes
that definition as a Maxsen device and changes nothing else in it.

This is the variant whose meter readings the plug reports by itself. Upstream also has `TS011F_plug_3`, which
polls them, and for many `TS011F` plugs the firmware decides between the two. Before a real plug gets a page like
this one, pair it without the converter and compare "reuse" in its spec with the model Zigbee2MQTT shows for it.

Upstream device: EIGHTREE EIGHTREE Socket

| Property | Home Assistant entity |
|----------|-----------------------|
| `state` | Switch |
| `countdown` | Number (s) |
| `power_outage_memory` | Select |
| `switch_type_button` | Select |
| `indicator_mode` | Select |
| `power` | Sensor (W) |
| `current` | Sensor (A) |
| `voltage` | Sensor (V) |
| `energy` | Sensor (kWh) |
| `child_lock` | Switch |
| `identify` | Button |

## Install on Home Assistant

1. Copy `converters/example-reuse-plug.mjs` into Zigbee2MQTT's `external_converters` folder, which sits beside its
   `configuration.yaml`. Create the folder if it is not there.
2. Restart Zigbee2MQTT.
3. Turn on "Permit join" and put the device into pairing mode.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] Paired without the converter, Zigbee2MQTT shows it as "EIGHTREE EIGHTREE Socket", the device in "reuse".
- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen example-reuse-plug".
- [ ] The socket switches from Home Assistant, and a press on the plug's button is reported.
- [ ] A countdown set from Home Assistant switches the socket when it runs out.
- [ ] The child lock stops the button on the plug from switching the socket.
- [ ] The power-outage memory, button type and indicator settings do what they say.
- [ ] Identify makes the plug show itself.
- [ ] Power, current and voltage are plausible for the load and the mains supply.
- [ ] Energy rises while a load runs, at a plausible rate for that load.

Only a person who has done every line may change Status to verified.
