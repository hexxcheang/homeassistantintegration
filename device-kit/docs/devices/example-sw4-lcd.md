**Fictional example: not a real Maxsen product.**

# example-sw4-lcd: Example 4-gang screen switch

Status: unverified

## What it is

A wall switch with four gangs and a screen. Each gang either switches its own load or works as a scene button. The screen shows a clock, and a name for each switch and each scene. A name holds at most 12 bytes of UTF-8: 12 plain Latin letters, or 4 Chinese characters.

## Fingerprint

- zigbeeModel: `TS0601`
- manufacturerName: `_TZE200_maxsenex1`

## Datapoints

| DP | Code | Type | Access | Home Assistant entity |
|----|------|------|--------|-----------------------|
| 1 | scene_1 | enum | ro | Device trigger `scene_1` (property `action`) |
| 2 | scene_2 | enum | ro | Device trigger `scene_2` (property `action`) |
| 3 | scene_3 | enum | ro | Device trigger `scene_3` (property `action`) |
| 4 | scene_4 | enum | ro | Device trigger `scene_4` (property `action`) |
| 18 | mode_1 | enum | rw | Select `mode_l1` |
| 19 | mode_2 | enum | rw | Select `mode_l2` |
| 20 | mode_3 | enum | rw | Select `mode_l3` |
| 21 | mode_4 | enum | rw | Select `mode_l4` |
| 24 | switch_1 | bool | rw | Switch `state_l1` |
| 25 | switch_2 | bool | rw | Switch `state_l2` |
| 26 | switch_3 | bool | rw | Switch `state_l3` |
| 27 | switch_4 | bool | rw | Switch `state_l4` |
| 37 | indicator | enum | rw | Select `indicator` |
| 101 | backlight | bool | rw | Switch `backlight` |
| 103 | name_1 | string | rw | Text `name_l1` |
| 104 | name_2 | string | rw | Text `name_l2` |
| 105 | name_3 | string | rw | Text `name_l3` |
| 106 | name_4 | string | rw | Text `name_l4` |
| 107 | scene_name_1 | string | rw | Text `scene_name_l1` |
| 108 | scene_name_2 | string | rw | Text `scene_name_l2` |
| 109 | scene_name_3 | string | rw | Text `scene_name_l3` |
| 110 | scene_name_4 | string | rw | Text `scene_name_l4` |
| 111 | icon | raw | rw | not yet supported |

## Not yet supported

Icon DPs, and raw or bitmap DPs without a role, are left out of the converter: Home Assistant shows
nothing for them.

- DP 111 (icon): the pictures on the screen.

## Install on Home Assistant

1. Copy `converters/example-sw4-lcd.mjs` into Zigbee2MQTT's `external_converters` folder, which sits beside its
   `configuration.yaml`. Create the folder if it is not there.
2. Restart Zigbee2MQTT.
3. Turn on "Permit join" and put the device into pairing mode.

Send one value per message: change one thing at a time from Home Assistant, and do not put several into one
MQTT `set` message. After a message for several gangs, Zigbee2MQTT shows a wrong state until the device
reports. The values of a message are sent DP by DP, so a message holding several can be partly sent before
one of them is refused.

## Hardware checklist

For a person with the device in hand. Tick a line only after seeing it work.

- [ ] Pairs, and Zigbee2MQTT shows it as "Maxsen example-sw4-lcd".
- [ ] Gang 1 switches from Home Assistant, and a press on the wall is reported.
- [ ] Gang 2 switches from Home Assistant, and a press on the wall is reported.
- [ ] Gang 3 switches from Home Assistant, and a press on the wall is reported.
- [ ] Gang 4 switches from Home Assistant, and a press on the wall is reported.
- [ ] Gang 1 can be set to `scene` mode and back to `switch` mode.
- [ ] Gang 2 can be set to `scene` mode and back to `switch` mode.
- [ ] Gang 3 can be set to `scene` mode and back to `switch` mode.
- [ ] Gang 4 can be set to `scene` mode and back to `switch` mode.
- [ ] In scene mode, button 1 triggers `scene_1` in Home Assistant (the trigger is listed after the first press).
- [ ] In scene mode, button 2 triggers `scene_2` in Home Assistant (the trigger is listed after the first press).
- [ ] In scene mode, button 3 triggers `scene_3` in Home Assistant (the trigger is listed after the first press).
- [ ] In scene mode, button 4 triggers `scene_4` in Home Assistant (the trigger is listed after the first press).
- [ ] The name of switch 1 (`name_l1`) shows on the screen exactly as typed.
- [ ] The name of switch 2 (`name_l2`) shows on the screen exactly as typed.
- [ ] The name of switch 3 (`name_l3`) shows on the screen exactly as typed.
- [ ] The name of switch 4 (`name_l4`) shows on the screen exactly as typed.
- [ ] The name of scene 1 (`scene_name_l1`) shows on the screen exactly as typed.
- [ ] The name of scene 2 (`scene_name_l2`) shows on the screen exactly as typed.
- [ ] The name of scene 3 (`scene_name_l3`) shows on the screen exactly as typed.
- [ ] The name of scene 4 (`scene_name_l4`) shows on the screen exactly as typed.
- [ ] A name of the longest allowed length, such as "Ruang Tamu 1", shows in full.
- [ ] A non-Latin name, such as "客厅灯光", shows correctly.
- [ ] The backlight turns off and on from Home Assistant.
- [ ] The clock on the screen shows the right time and weekday, also after the switch has been without power.
- [ ] Each indicator light choice (`status`, `position`, `off`) does what it says.

Only a person who has done every line may change Status to verified.
