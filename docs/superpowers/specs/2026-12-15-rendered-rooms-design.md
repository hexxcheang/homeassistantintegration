# Rendered rooms in Maxsen Home: design

Date: 15 Dec 2026. Status: for the owner's approval (read by a fresh reviewer; its five questions are answered in the text, marked as Claude's calls).

This design follows `2026-12-15-rendered-rooms-direction.md` (the owner's decision and the trial). It spans two repositories: the planner (`hexxcheang/maxsen-planner`, private) and this one (`hexxcheang/homeassistantintegration`, public).

## Intent and the why

The owner wants the rooms in Maxsen Home to look like the miniature rooms on the Maxsen website (maxsen.sg/smart-home-ideas): "can we build it like how we build this for our website", then "let's try this template first but don't throw away the previous one, also I would like the UI to be in our branding theme", then, after seeing two trial rooms, "go ahead and design the rendered rooms".

The page exists so a customer standing at their wall panel sees their own room, recognisably theirs, with its lights, curtains and aircon as they are right now, and changes them by touching the picture. The website's pictures are pretty because the light is really calculated (it bounces off walls and furniture). That is what the customer should get for their own home, not a diagram.

## Goals

- Every room of a customer's home that has smart devices gets a miniature picture in the website's style, built automatically from the planner's data for that home.
- In Maxsen Home, entering a room shows that picture, live: each light at its brightness and colour, curtains at their position, the aircon on or off. Touching a device in the picture works it.
- Staff can check every room's picture before the customer sees it, and leave a room out.
- A home without pictures, a room without a picture, and a screen that cannot draw them all still work: the customer gets the room's devices as tiles.
- The whole Maxsen Home page is in the Maxsen brand theme.

## Non-goals

- Daylight versions of the rooms. As on the website, rooms are pictured at night, when lights make the most difference.
- Turning a room. The angle is fixed per room. (The live 3D view of the 7 Nov design is parked, not deleted, and may return as the whole-house view.)
- Photoreal furniture, or the customer's real finishes and colours.
- Rendering on the planner's server or in the customer's Home Assistant.
- Changing the linking walk or the 2D plan's behaviour.

## Anti-goals (a failure even if it works)

- A picture shows a light, switch or other device the home does not have, or leaves out one it has without the page saying so.
- A room picture that is wrong (missing wall, furniture through a wall, room cut off) reaches a customer because nobody looked at it.
- The page gets slow or blank on the wall panel because of the pictures.
- Anything a customer sees names a third party (a library, a render tool).
- A real customer's plan, picture or name is committed to any repository.

## Constraints

- The planner hands Home Assistant one JSON document, the home package (`format: "maxsen-home"`, schema 1, up to 100 MB), with images embedded as base64 under `images`. Home Assistant gets it by pairing code from the planner, or as an uploaded file, and re-fetches it on refresh. Home Assistant writes the images to disk and serves them from its own image route. Schema stays 1: what this design adds is optional.
- The rooms layer (`rooms`, `walls`, `openings`, `furniture` per level) exists only for a level whose clean drawing is approved. That planner work is finished on the branch `claude/clean-drawing` and is not merged. **Rendered rooms for real homes need it merged**; merging deploys the planner live and is the owner's step.
- Maxsen Home uses no network beyond Home Assistant itself: no CDN, no web fonts from the internet. Its build is byte-reproducible and checked in CI.
- The wall panel is a 10-inch Android tablet; assume a modest graphics chip and limited memory.
- The website's render code (`tools/miniature/render/` in `hexxcheang/maxsen_website`) is private. This repository is public.
- Planner rules: never push to `main`, pull requests only when the owner asks, do not touch `apps/server/src/jiaxin/`, prices come from the catalogue.

## Approaches

1. **Live 3D only** (the 7 Nov design): the house is drawn in the browser from the plan. It turns freely and needs no render step, but the light is faked and the look is plain.
2. **Rendered pictures only**: every room is rendered ahead of time, as on the website. Prettiest; fixed angle; a home has nothing until its render is done.
3. **Rendered pictures first, live 3D kept** *(the owner's choice, 15 Dec)*: build the rendered rooms now; keep the live 3D work (its data tasks are built and shared by both) so it can return later as the whole-house view.

The trial (15 Dec) built the sample home's living room and bedroom automatically and rendered them with the website's pieces in 2 and 5 minutes on a 4-core machine with no graphics card. They read as the website's rooms but plainer, and showed six gaps that this design closes (below, "Building a room").

## The design

Four parts. Each can be planned and built on its own, in this order.

### Part A. The render tool (planner repository)

A command-line tool, run by Maxsen staff on their own computer, that turns a home file into a **rooms pack**.

```
render-rooms <home file> --out <folder> [--rooms <ids>] [--turn <room>=<0|90|180|270>] [--no-dress] [--samples N]
```

- **In:** a home file, the same JSON the planner already exports for Home Assistant.
- **Out:** a folder (and a zip of it) holding, for each rendered room, its pictures as WebP files; one `rooms.json` describing them; and one check picture per room for a person to look at.
- **Where it lives:** `tools/rooms/` in the planner repository, with its own README. Python with Blender's `bpy` module, numpy and Pillow. It carries its own copy of the generic pieces from the website's render script (materials, shell, ledge, windows, curtains, lights, furniture, camera, tap points). *(Claude's call: a copy, because the two repositories release separately; the website keeps its own.)*
- **Which rooms:** every room (main piece) of every level that has a rooms layer and at least one drawn device in it. A room with no device gets no picture. A room drawn in several pieces (`partOf`) gets a picture of its main piece only; devices in its other pieces appear as tiles.
- **Time:** a 15-room home in at most 90 minutes on a 4-core computer with no graphics card. The builder may render all of a room's light layers in one pass (Cycles light groups) if the result matches separate renders.
- **Repeatable:** the same home file and options give the same pictures, apart from render noise.

#### Building a room

From the trial, with its six gaps closed:

1. **Shell.** The floor is the room's own outline, not its surrounding box, with half of each wall's thickness taken off. Walls stand on the outline's edges at the layer's wall height, with the website's floor slab and ceiling ledge.
2. **Which walls stay.** The room is viewed from one of four quarter turns. For a turn, the walls facing away from the camera stay and the ones facing it are cut away. The turn is picked by score: a window on a kept wall counts 5, a curtain 2, a door 1, furniture backed onto a kept wall 4 (TV, bed, wardrobe) or 2 (other), a wall device 1. Staff can override the turn per room.
3. **Doors and windows.** On kept walls: cut out, with the website's window (frame, glass, night sky) or a closed door leaf. On cut-away walls: a door is marked by a threshold strip in the floor edge, so the room does not look sealed.
4. **Furniture and carpentry.** Each planned piece at its planned place, turn and size, drawn with the website piece for its type (sofa, bed, wardrobe, desk, TV console, and so on) or, for a type with no piece, a plain rounded box of the planned size.
5. **Lights.** Every light element of the plan is its own light, at its planned spot, rendered alone as its own layer and named by the element's id. A ceiling light in mid-room gets a small visible fitting floating at ceiling height (the miniature has no ceiling). A strip follows its drawn path, cut to the room: along a wall it sits in the ledge as a cove; under a piece of furniture it glows from under it; otherwise at ceiling height. Lights are rendered white; colour is added live.
6. **Other devices.** Curtains hang at their window, open and closed. An aircon controller draws an aircon unit on the nearest kept wall. A ceiling fan draws a fan. Switches, panels and wall sensors draw small plain plates (never a branded switch). A device with nothing to draw (lock, speaker, window sensor) is still given a tap point at its place.
7. **Heights and walls** come from the package's `mounts` when given, else from the rules already built for the live 3D model (switches 1.2 m, aircon 2.1 m, and so on).
8. **Dressing.** To keep rooms from looking bare, the tool may add a rug, a plant and wall art: never a light, a device, or furniture that could be mistaken for the customer's. `--no-dress` turns it off. *(Claude's call: on by default.)*
9. **Camera.** The website's angle and framing; the whole room is in frame.

#### What is rendered per room

- **Bases:** the room with every smart light off, at night. Without smart curtains: one. With them: three, curtains closed, half open and open. All of a room's curtains move together in the picture. *(Claude's call: three positions, not the website's five; and one shared position, because two curtains would double the pictures.)*
- **Light layers:** one per light element, lit by that light alone, on black. In a room with curtains, twice: curtains open and closed.
- **Aircon layer:** where an aircon unit is drawn, one layer showing it on.
- **Tap points:** for every device in the room, its place in the picture as fractions of the width and height.
- **Check picture:** the room with all lights off and with all on, side by side, with the tap points marked.

Picture size 1200 × 960, the website's. Encoding and the two brightness constants are the website's (`rooms.json` records them), so the page can add the pictures up exactly as the website does.

### Part B. Carrying the pictures (planner and Home Assistant)

**In the planner.** The Home Assistant dialog of a project gains a section "Room pictures":

- **Download for rendering:** the home file.
- **Upload room pictures:** the zip from the tool. The planner stores the pack with the project and shows each room's check picture with a "Use this picture" switch, **off until someone turns it on**, and a "Use all" button. Who turned it on, and when, is kept. Uploading again replaces the pack; a room whose pictures are unchanged keeps its switch, a room whose pictures changed goes back to off. *(Claude's call, after the reviewer's check: a wrong picture must not reach a customer because nobody looked.)*
- **Out of date, per room.** When the planner makes the home file for rendering it writes, for each room, a fingerprint of everything that room's picture is drawn from: its outline, its walls and openings, the furniture in it, each device's id, kind and place, heights and walls from `mounts`, and the wall height. The tool copies the fingerprints into the pack. When the planner builds the home package it works the fingerprints out again: a room whose fingerprint differs is "Out of date: render again" and **is not sent**; the other rooms still are. *(Claude's call: plan revisions alone miss moved walls and furniture. Only the planner computes fingerprints, so there is one definition.)*
- **Status** per level: none; all rooms current; or how many are out of date or not yet looked at.
- The pack is saved with the project the way its other files are, so the team sees the same.

**In the home package.** A level may carry `pictures`:

```jsonc
"pictures": {
  "version": 1,
  "renderedAt": "2026-12-20T03:10:00Z",
  "size": [1200, 960],
  "encoding": { "kBase": 1, "kLayer": 2, "ambient": 0.6, "light": 2.2 },
  "rooms": {
    "<room id>": {
      "bases": [ { "open": 0, "imageId": "…" }, { "open": 50, "imageId": "…" }, { "open": 100, "imageId": "…" } ],
      "layers": [ { "elementId": "<light or aircon element>", "imageId": "…", "closedImageId": "…" } ],
      "spots": { "<element id>": [0.52, 0.27] },
      "fingerprint": "…"                         // what it was rendered from; information only here
    }
  }
}
```

The picture files travel in the package's existing `images` map as `image/webp`. Only rooms that are switched to "Use this picture" and are not out of date are in the package. A package without `pictures` is exactly today's package.

**In Home Assistant.** The integration checks `pictures` the way it checks the rooms layer: a level whose `pictures` is malformed loses it, with a logged warning, and the home still opens. Picture files are stored and served like the plan backgrounds, and are kept or deleted with them on refresh. A refresh that changes pictures shows in the refresh preview as "Room pictures updated".

### Part C. The room view (Maxsen Home)

**Getting into a room.** Under the plan, a row of the level's rooms by name. Touching a name enters that room; so does the room's entry in the page's menu. *(Claude's call: no tap-on-the-floor, which is too easy to hit by accident.)* Back, or Android's back button in the full page, leaves the room.

**What the customer sees.**

```
┌──────────────────────────────────────────────┬─────────────────────┐
│  Living   Kitchen   Master   Study   …        │  Living room   24°  │
│ ┌──────────────────────────────────────────┐  │ ┌────────┬────────┐ │
│ │                                          │  │ │Downlights│ Cove  │ │
│ │       the room's picture, live           │  │ ├────────┼────────┤ │
│ │       ○ ○   ○        ○   tap points      │  │ │Curtains│ Aircon │ │
│ │                                          │  │ └────────┴────────┘ │
│ └──────────────────────────────────────────┘  │  Not in the picture │
│                                               │  …                  │
└──────────────────────────────────────────────┴─────────────────────┘
```

- The picture, with a tap point on each device. A tap point glows when its device is on. Touching one does what touching that device's marker does on the 2D plan; holding it opens its details, as on the plan.
- Beside it, the room's devices as tiles (the tiles designed for the live 3D view's "entering a room"). Devices of the room that have no tap point (added to the plan after the render, or in another piece of the room) are listed under "Not in the picture".
- A room with no picture shows its tiles only. In installer mode it also says why (no pictures yet; this room left out or not yet looked at; its picture is out of date).

**How the picture follows the home.**

- A light that is on shows its layer at the square of its brightness (as the website does), tinted by its colour or colour temperature. A light switched by a relay has no brightness or colour: it shows at full, warm white.
- Several light elements linked to the same Home Assistant entities always change together.
- Curtains: the picture blends between the two bases either side of the room's curtain position (the average of its curtains). Light layers blend between their open and closed versions the same way.
- Aircon on: its layer shows.
- Changes fade over about 0.9 s; with "reduce motion" they cut. Nothing is drawn while nothing changes, and nothing while the room view is hidden.
- An unavailable device counts as off in the picture; its tap point and tile show it as unavailable, as today.

**Drawing it.** The pictures are added up on the graphics chip, the way the website's page does it: base × ambient + Σ (weight × tint × layer), then the same tone curve. The code is a port of the website's compositor into this repository's page bundle. *(Claude's call: the port is published here, since the page cannot work without it. The render tool stays private.)*

- Any number of lights in a room must work. Layers whose devices are linked to the same entities may be combined into one before drawing.
- One room's pictures are in memory at a time; they are freed on leaving the room. A room must fit in 64 MB of graphics memory (about 14 pictures at full size); the page scales pictures down or combines layers to stay inside it. *(Claude's call, until a real panel is measured.)*
- Target on the wall panel: a fade stays smooth (30 frames a second or better), and a room opens within 1 second on the home network after its first visit.
- If the screen cannot draw it (no WebGL 2, the chip fails, a picture fails to load): the room shows its tiles only, with no error for the customer; installer mode says why.

**Linking stays on the 2D plan.** The room view is for using the home, not for linking devices.

**The parked 3D switch.** The page already stores an "opening view" setting (2D or 3D), and has a "3D" option that is offered only where the live 3D view can draw, which is not built. Both stay as they are: stored, not shown. The room view is not "3D" and has no setting; it is there whenever a room has a picture.

### Part D. The Maxsen theme (Maxsen Home)

The whole Maxsen Home page (plan, quick panel, tiles, room view, installer tools, and the dashboard card) takes the brand theme, replacing the dark neon look chosen on 7 Nov. Home Assistant's own menu and header are not ours and stay as the customer has them.

- **Colours,** from the website: porcelain `#FBF8F4`, ivory `#F4EEE6`, cream `#EADFD2`, champagne `#DCCBBB`, rose `#CFA594`, ink `#29221F`. Text and controls must meet AA contrast, so text accents use darker tones of rose and gold than the palette's own (the mock-up's choices are a starting point).
- **Type:** EB Garamond for headings, Lato for text, both shipped inside the integration (Latin subsets), with their licences in `THIRD_PARTY_NOTICES.md`.
- **Logo:** the Maxsen wordmark in its own dark colour in the page header.
- The room picture sits on a dark ink panel, so a night room reads well on a light page.
- One theme. No dark variant in this round. *(Claude's call.)*

A clickable picture of the result is in the design canvas "Maxsen Home dashboard vision", page "Maxsen theme, rendered rooms". Its extra pages (Energy, Security, scene summaries and so on) are a vision, not part of this design.

## Calls Claude made (the owner can override any of them)

| Call | Why | Cost if wrong |
|---|---|---|
| Rendering runs on staff's own computer, from a command | No server cost; about an hour per home; a Mac is faster | Someone has to run it; moving it to a server later is extra work |
| Pictures go through the planner, not straight into Home Assistant | Every panel paired to the project gets them, and a re-pair keeps them | More planner work than a direct upload |
| The render tool carries a copy of the website's pieces | The two repositories release separately | Two copies to keep in step |
| The compositor is published in this public repository | The page needs it; it reveals how pictures are added up, not how they are made | The technique is visible to anyone |
| Night only | It is the website's look, and lights matter most then | A dark room on the panel at noon; a day base per room can be added |
| Three curtain positions, one shared position per room | Keeps a room to a handful of renders | A room with two curtains shows them moving together |
| One layer per light element | The plan does not know which lights share a switch; Home Assistant does | More files per room (small ones) |
| Dressing (rug, plant, art) on by default | Trial rooms looked bare without it | A customer wonders about a plant they do not own; one switch turns it off |
| Rooms are entered from a row of names, not by touching the floor | Avoids accidental entry | One more row on the page |
| One light theme | Matches the website | A bright panel at night; the panel's own dimming covers it |
| A picture is used only after someone switches it on | A wrong room must not reach a customer unseen | One more step for staff per home ("Use all" exists) |
| A room whose plan changed is not sent until rendered again | Plan revisions miss moved walls and furniture | A changed room falls back to tiles until the next render |
| The first check uses invented homes, not a real plan | Real plans need the clean drawing merged and cannot be committed | Real-plan surprises show later, at step 3 |

## Left to the builder

- The tool's file layout, how the website's pieces are copied in, and whether layers come from one pass or many.
- The exact scores for the view turn, the fitting drawn for a mid-room ceiling light, the threshold mark, and the dressing rules, judged on check pictures of the sample home.
- The WebP quality, and whether the pack is scaled down for the panel.
- How layers are combined and drawn when a room has more lights than fit in one pass.
- The planner dialog's exact wording and layout, and how the pack is stored with the project.
- The theme's exact text and accent tones, within the palette and AA contrast.
- Tests: the tool on the sample home (`tests/fixtures/home-v1-3d.json`) with a pixel check that base + layers equals a full render within tolerance; the package and server checks; the room view against a small sample pack in the preview app; no customer data in any test.

## Build order and what each step shows

1. **Part A** to the point of check pictures for the sample home and for a second invented home made of the hard cases: an L-shaped living and dining room, a room with no window, a room with twelve downlights, a room in two pieces, a bathroom of 1.5 m². **The owner looks at these before anything else is built.** *(Claude's call: a real customer's plan needs the clean drawing merged and cannot be committed, so the gate uses invented homes. The owner can give a real home file at any time; its pictures stay out of the repositories.)*
2. **Part B and C** in Home Assistant with a sample pack: the room view working in the preview app.
3. **Part B** in the planner: upload, include switches, package. Needs the clean drawing merged.
4. **Part D**: the theme.

## Still the owner's

- **Two calls above that are really the owner's to make**, both taken here so the work can start: rendering runs on staff's own computer from a command (not on a server), and the page's code that adds the pictures up is published in this public repository. Approving this design approves both.
- Merging the clean drawing (`claude/clean-drawing`) into the planner, which the pictures for real homes depend on.
- Looking at the check pictures after step 1.
- Which wall panel it is (model, and whether it runs the Home Assistant app or a kiosk browser), and one to test speed and memory on.
