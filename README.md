# Maxsen Home

## What it is

Maxsen Home puts the home drawing from the Maxsen Planner on a Home Assistant dashboard: the floor
plan of each level with every light, switch, curtain and sensor on it, live and tappable. The
installer links each item on the drawing to its device in Home Assistant once; after that the
customer taps the drawing to use the home. It also has a quick panel of favourite buttons and a set
of starter scenes such as "All off".

You get a **Home** item in the Home Assistant sidebar, and a dashboard card for the same drawing.

**You need**

- Home Assistant 2025.1 or newer.
- [HACS](https://hacs.xyz) installed in that Home Assistant.
- A home from the Maxsen Planner: a pairing code, or a home file (see *Add the integration*).

The planner's side of the pairing is the **Home Assistant** button in a project's top bar. If a
planner does not show it yet, it is running an older version; use a home file instead.

## Install with HACS

> **Not released yet:** version 0.1.0 is published after Maxsen's first hardware test. Until
> then, install only on a test Home Assistant.

1. In Home Assistant open **HACS**.
2. Open the three-dot menu at the top right and choose **Custom repositories**.
3. In **Repository** enter `https://github.com/hexxcheang/homeassistantintegration`. In **Type**
   (or **Category**) choose **Integration**. Tap **Add**.
4. Find **Maxsen Home** in the HACS list, open it and tap **Download**.
5. Restart Home Assistant (**Settings**, **System**, power button, **Restart Home Assistant**).

## Add the integration

1. Go to **Settings**, **Devices & services**, **Add integration** and search for **Maxsen Home**.
2. Choose how to bring in the home:
   - **Pair with the Maxsen Planner** (normal way). In the planner, open the project and tap
     **Home Assistant** in the top bar, then **Create pairing code**. Back in Home Assistant, enter
     the **Planner address** (starts with `https://`) and the **Pairing code**. The code works
     once and runs out after 24 hours. The project must be saved to the team first.
   - **Upload a home file** (when there is no pairing yet, or no internet at the site). In the
     planner's **Home Assistant** dialog tap **Download home file**, then choose that `.json`
     file here.
3. The **Home** item appears in the sidebar. The drawing is there, but nothing is linked yet.

One project can be added once. A home set up from a file is updated by uploading a newer file (see
*Updating the home*), or can be paired with the planner later (see *Pairing again*).

To put the drawing on a dashboard as well: **Edit dashboard**, **Add card**, **Maxsen floor plan**.
In YAML it is `type: custom:maxsen-floorplan-card`.

## Installer checklist

Do this on site, signed in to Home Assistant as an administrator.

1. **Check that Installer mode is on.** It is on for a new home. To check, go to **Settings**,
   **Devices & services**, **Maxsen Home**, **Configure**. If it is off, switch it on and
   **Submit**. Without it the installer tools stay hidden and the server refuses them, even for
   administrators.
2. Open **Home** in the sidebar. Tap **Installer**.
3. **Link devices.** Follow *Pairing and linking a home* (below). To link one element by hand: tap
   it on the drawing, then tap the device (or, for lights, the light or switch) it belongs to in the
   list. Use **Search by name or room** to find it. The element stops being dashed. **Unlink** takes
   a link away.
   - **Select several** links a group in one go: for example tap all the downlights on one wall
     switch, then tap that switch. Pick lights together, or other devices together, not both.
   - Elements that are not shown on the drawing are under **Not on the drawing**. Tap one there
     to pick it.
   - Where several elements lie under your finger (a switch with a downlight on it), a short
     list opens beside the tap, nearest first. Choose the one you mean. The same list opens in
     everyday use, where choosing a device operates it, or opens its details if you held.
   - The line at the top counts what is left ("3 not linked yet") and says "Everything is linked."
     when you are done.
4. **Create starter scenes.** Makes "All off", one "All off – (level name)" per level and
   "All lights off", and puts them on the quick panel. An aircon that has no off switch is set
   to its Off mode instead; one with neither, or a fan with no off switch, is left as it is and
   named in the Home Assistant log. The rest still turn off.
5. Optional: tap **Done**, then **Edit** on the quick panel to choose which scenes and elements
   appear on it, and in what order.
6. **A non-admin user for each wall panel.** **Settings**, **People**, **Add person**; switch on
   **Allow person to login**, give it a name and password, and leave **Administrator** off. Use
   one per panel so you can remove a panel's access later.
7. **Installer mode off at handover.** Same place as step 1. Customers (and the wall panels) can
   still use the drawing and the quick panel; only the installer tools go away.

Unlinked elements are drawn greyed and do nothing when tapped. Elements whose device was deleted in
Home Assistant show "Missing device": link them again.

A linked device shows and switches only its main entities. Its settings, such as a wall switch's
backlight or child lock, and entities hidden in Home Assistant are left out of the drawing, the
tap and hold actions and the starter scenes.

## Pairing and linking a home

The order that works best on site. Sign in as an administrator with Installer mode on (*Installer
checklist*, step 1).

1. **Prepare.** Put the Home Assistant box and the Zigbee radio in a central spot, with the radio on
   a USB extension lead. Add **Maxsen Home** with the planner's pairing code (*Add the integration*).
2. **Pair everything in one batch, in mesh order.** Mains-powered devices first, nearest the radio
   and then outward. Battery sensors last. Do not name anything: the app names devices for you.
3. **Check the count.** The number of devices in Home Assistant should match the planner's list for
   this home. Pair what is missing before you go on.
4. **Turn every gang off** by hand. The app never switches your loads during the walk, and it can
   only tell a light press by a gang going from off to on.
5. **Link the devices.** Open **Home**, tap **Installer**, then **Start linking walk**. The bar shows
   what to do for each element, level by level. Do it and the app links it and moves on. For lights,
   turn its gangs off (an earlier switch step may have turned them on), then press the gang that
   turns this on, then tap the other lights that came on, then tap **Link these lights**.
6. **Check all.** Tap **Check all** and watch the home (see *Check all* below). Tap **OK** or
   **Wrong** for each one.
7. **Finish.** Tap **Create starter scenes**, add a non-admin user for each wall panel, then switch
   Installer mode off (*Installer checklist*, steps 4, 6 and 7).

### What the walk asks

| Kind of device | What you do |
| --- | --- |
| Switch or control panel | "Press any button on the switch at ‹name›" |
| Lights | "Turn its gangs off, then press the gang that turns this on", then "Tap the other lights that came on" |
| Curtain | "Press open or close on the curtain switch" |
| Sensor | "Wave at the sensor, or open the door it's on" |
| Aircon, camera, lock, other | "Pick it from the list": tap the device in the list below (use **Search by name or room**) |

- **Skip** moves the element to the end of the walk. **Back** goes to the step before. **Undo**
  (beside "Linked: …" for 2 seconds) takes the last link away and asks again. Tap any element on the
  drawing to jump straight to it.
- "Two devices reacted. Press once more." means two devices changed at the same moment, so nothing
  was linked. Press the same device again.
- If a press is ignored, wait a few seconds and press again. A press made within about 5 seconds of
  the app switching that same device (for example right after **Check all**) can be ignored by Home
  Assistant.
- Outside the walk you can do one element at a time: tap it and press the device. For an element
  that is already linked, tap **Press to relink** first.
- Only one phone can run the walk at a time. When a second phone starts listening, the first one
  stops with "The walk stopped. Tap Start linking walk to carry on."
- Only Zigbee devices (Zigbee2MQTT or ZHA) are noticed. Switch on **Include other devices** only
  for an install that does not use Zigbee.

### Names and rooms

A linked device is named "‹Level› – ‹label›", for example "Level 1 – Entrance switch", and put in
the area of that level (made if it is not there). Lights are linked to a gang, so they are never
renamed. A device that a person has already named keeps its name and its area. A device that only
has an area set by a person is still renamed, and keeps that area. **Undo**, and **Wrong** in Check
all, put the old name and area back.

### Check all

Each switch gang, light circuit and curtain is switched for 2 seconds and then goes back, one at a
time. Watch the home and the highlighted elements. **OK** goes to the next. **Wrong** unlinks it,
puts the old name back and puts it back in the walk. **Again** runs it once more. When it is done
the summary reads, for example, "5 OK, 1 to relink". **Relink now** starts the walk at the elements
marked Wrong. Aircon, locks, cameras and sensors are not checked.

## Android wall panels

Use a non-admin user (checklist step 6), never an administrator.

- **Home Assistant Companion app:** install it from Google Play, sign in with the panel's user, and
  open **Home** from the sidebar.
- **Or a kiosk browser:** open `http://<home-assistant-address>:8123/maxsen-home` (the address
  you use for Home Assistant, ending in `/maxsen-home`) and sign in as the panel's user. A kiosk
  app that keeps the screen on and remembers the sign-in works best.

The panel switches between a wide layout (drawing with the quick panel beside it) and a phone
layout (quick panel under the drawing) by itself. After Home Assistant restarts, the panel
reconnects by itself and keeps showing the home meanwhile; there is no need to reload it.

## Updating the home after planner changes

When the drawing or devices change in the planner, save the project to the team in the planner,
then in Home Assistant (installer mode on, signed in as administrator):

1. **Home**, **Installer**, **Refresh from planner**.
2. Read the summary, for example "2 new devices to link, 1 device removed, 1 drawing updated", with
   the lists **New devices**, **Removed devices** and **Updated drawings**.
3. Tap **Apply** to update the home, or **Cancel** to leave it as it is. "Nothing has changed."
   means there is nothing to apply.
4. Link the new devices (checklist step 3). Links for removed devices are tidied up by the refresh.

It only refreshes when you ask; Home Assistant never checks the planner by itself. For a home set
up from a file the button is **Choose a newer home file**: download the new file from the planner
and pick it. A home paired with the planner also has **Use a home file instead**, for when the
planner cannot be reached or the connection was revoked. The file must be from the same project.

## Disconnecting

In the planner, open the project's **Home Assistant** dialog and tap **Disconnect** next to the
connection (staff do this). The next time an installer taps **Refresh from planner**, Home Assistant
shows "Connection revoked: ask Maxsen for a new pairing code, then use Reconfigure on the Maxsen
Home integration." The drawing, links, quick panel and scenes keep working as they are; only
refreshing from the planner stops (**Use a home file instead** still works).

## Pairing again

Use this to connect a disconnected home again, to change the planner address, or to pair a home
that was added from a file. Nothing is lost: the drawing, links, quick panel and starter scenes
stay as they are.

1. In the planner, open this home's project, tap **Home Assistant**, then **Create pairing code**.
2. In Home Assistant go to **Settings**, **Devices & services**, **Maxsen Home**. Open the menu
   (three dots) next to the home and tap **Reconfigure**.
3. Check the **Planner address** and enter the **Pairing code**, then **Submit**. "Paired again.
   Refresh from planner works for this home now." means it worked.

The code must be created in the same project as the home; otherwise Home Assistant says "That
pairing code is for a different project." and nothing changes.

## Troubleshooting

What the integration says, and what to do:

| Message | What to do |
| --- | --- |
| That code did not work. Check it, or create a new one in the planner. | Check the characters. A code works once and runs out after 24 hours; create a new one. |
| Too many tries. Wait 15 minutes, then try again. | Wait 15 minutes, then try again. |
| Could not reach the planner. Check the address and your connection. | Check the **Planner address** and that Home Assistant has internet. |
| Enter the planner address starting with https:// | Use the full address, for example `https://planner.example.com`. Plain `http://` is accepted only for `localhost` and `127.0.0.1`. |
| The planner has no home to send yet: … | Follow the planner's message, usually "Save this project to the team first." |
| This is not a Maxsen home file. | Use the file from the planner's **Download home file**, not another `.json`. |
| This home file is from a newer planner. Update this integration. | In HACS update **Maxsen Home**, restart Home Assistant. |
| This file is larger than 100 MB. | Ask Maxsen. |
| This home is already added. | That project is already in Home Assistant. Open **Home**. To connect it again, see *Pairing again*. |
| That pairing code is for a different project. Create the code in this home's project in the planner. | Create a new code in the project of this home (the used code no longer works), then **Reconfigure** again. |
| Connection revoked: ask Maxsen for a new pairing code, then use Reconfigure on the Maxsen Home integration. | See *Pairing again*. |
| The planner is busy. Try again in 15 minutes. | Wait, then **Refresh from planner** again. |
| Can't reach the planner | Check the internet connection. The home keeps working meanwhile. |
| Refreshing needs an administrator and installer mode | Sign in as an administrator and switch **Installer mode** on. |
| The preview expired. Preview again. | Tap **Refresh from planner** again. |
| This home file is for a different project. | Pick the file of this home's project. |
| The home could not be saved. Remove this home and add it again. | Remove **Maxsen Home** and add it again. |
| Maxsen Home is not set up yet. Add it under Settings, Devices & services. | Add the integration (above). |

If the **Installer** button is missing: you are not an administrator, or **Installer mode** is off.
If an element does nothing when tapped: it is not linked yet (installer step 3).

## For developers

Everything here is for people changing the code; installers can skip it.

- **Python tests** (from the repository folder): `python3 -m venv .venv`, then
  `.venv/bin/pip install -r requirements_test.txt`, then `.venv/bin/pytest -q`.
- **Frontend tests**: `cd frontend && npm install && npm test`. `npm run typecheck` checks the types.
- **Build the bundle**: `cd frontend && npm run build`. This writes
  `custom_components/maxsen/frontend/maxsen-home.js`, which is committed so HACS installs it with
  the integration. Commit the rebuilt bundle with any change to `frontend/src`; CI fails if it is
  out of date.
- **Preview app**: run the real panel on your Mac with a simulated Home Assistant. See the next
  section.
- **Release**: the version is in `custom_components/maxsen/manifest.json` (`0.1.0`) and must match
  the GitHub release tag (`v0.1.0`). A person creates the tag after a test on real hardware.

### Maxsen devices in Zigbee2MQTT

The folder `device-kit/` is separate from the integration. It turns a Maxsen Zigbee device's list of
Tuya datapoints into a tested file that teaches Zigbee2MQTT the device, so that its switches, sensors
and screen labels appear in Home Assistant. Start with [device-kit/README.md](device-kit/README.md).

## See it on your Mac

You can run the real panel on your Mac, without Home Assistant, to see what is changing. It runs
against a simulated home, so you can tap lights, try the installer tools and open the drawing of a
real customer.

**You need** Node 22 (the current long-term-support version) and this repository on your Mac.
If `node -v` does not print `v22.…`, install it with Homebrew:

```sh
brew install node@22
```

Homebrew installs it "keg-only", so it also prints a line to add to your `~/.zshrc` that puts
`node@22` on your `PATH`; add it and open a new terminal window.

No Homebrew? Download the installer for Node 22 (the "LTS" version) from
<https://nodejs.org> and run it.

**Then run**, from the repository folder:

```sh
cd frontend
npm install
npm run preview
```

and open <http://localhost:5174>. (Port 5174, so it does not clash with the planner on 5173.) Press
`Ctrl+C` in the terminal to stop it. After a `git pull`, run `npm install` again only if the
dependencies changed.

### The toolbar

- **Open home file…**: choose a `… home.json` downloaded from the planner, and the preview shows
  that drawing instead of the sample home. A file that is not a Maxsen home file (or is from a
  newer planner) gets a plain-language message and nothing changes. A home opened this way behaves
  like one set up from a file in Home Assistant: the refresh tool asks for a newer file instead of
  asking the planner. If a level's clean drawing was approved in the planner, the home file carries
  that drawing, so the preview shows the clean plan with the devices on it instead of the site photo.
- **Planner update file…**: pretend the planner now holds this other version of the home. Use it
  with **Refresh from planner** (below) to see what a refresh adds, removes and redraws. It applies
  to the sample home, which plays a home paired with the planner.
- **Panel 1280×800 / Phone 390×844**: the size of the frame the panel is shown in, so you can check
  both the wide layout and the phone layout.
- **Admin** and **Installer mode**: the two things a Home Assistant user needs before the
  installer tools appear. Switch them off to see what an ordinary user sees.

### What you can try in the panel

Below the toolbar is the actual Maxsen Home panel.

- **The drawing.** Tap a light or a switch to turn it on or off; hold one for its details. The
  door sensors open and close by themselves every 20 seconds so you can see an alert.
- **The quick panel** (beside the drawing, or under it on a phone). It starts empty. **Edit** opens
  a sheet where you tick the scenes and elements you want, and put them in order by dragging the
  handle or with the up and down buttons; **Save** keeps the list. Anyone can do this. Elements
  that are not linked yet cannot be ticked. Tap a button to use it: an element toggles, a scene
  runs.
- **Installer** (the button beside Edit; only with Admin and Installer mode on) opens link mode.
  Tap an element on the drawing to pick it, search the list for the device or light switch it
  belongs to, and tap that to link it. **Select several** links a group of elements (for example
  all the downlights on one switch) in one go. Unlinked elements have a dashed outline, and
  elements whose device has gone are marked "Missing device". Elements that are not on the drawing
  are listed under "Not on the drawing". (The sample home starts with everything linked: pick an
  element and tap **Unlink** to see the dashed outline.) **Create starter scenes** makes "All off", one per level
  and "All lights off", and puts them on the quick panel. **Done** goes back.
- **Refresh from planner** (in link mode) shows what would change ("2 new devices to link, 1 device
  removed, 1 drawing updated", with the lists) and only changes the home when you tap **Apply**.
  **Use a home file instead** does the same with a file you pick, and for a home opened from a
  file the button is **Choose a newer home file**.

Whatever you change (links, the quick panel, scenes) is kept until you reload the page.

### It is a simulation

Nothing here talks to a real home or to Home Assistant. The preview makes up devices for every
element of the drawing (switches, curtains, air conditioners, sensors, and one lighting circuit
for every four lights) and answers the panel the way the integration does. Reloading the page
starts again from the sample home.
