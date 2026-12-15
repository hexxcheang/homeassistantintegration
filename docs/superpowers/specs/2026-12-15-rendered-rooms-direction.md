# 3D rooms: rendered pictures first, in the Maxsen theme

Date: 15 Dec 2026. Status: direction set by the owner; the design itself is still to be written after the trial below.

This note changes the direction of `2026-11-07-maxsen-3d-view-design.md`. It does not replace that design.

## What the owner decided (15 Dec 2026)

- "Can we build it like how we build this for our website" (maxsen.sg/smart-home-ideas), then: "Let's try this template first but don't throw away the previous one, also I would like the UI to be in our branding theme."
- So: the 3D rooms in Maxsen Home are tried first as **rendered room pictures**, the way the website's miniature rooms are made.
- The **live 3D view** (the 7 Nov design and its plan of 14 Nov) is kept, not deleted. Its drawing tasks (5 to 10) are parked.
- The page takes the **Maxsen brand theme** in place of the neon look chosen on 7 Nov.

## How the website makes its rooms (read from `hexxcheang/maxsen_website`, `tools/miniature/`)

- Each room is built in Blender and rendered with Cycles as separate pictures: a base with every smart light off (at night; five curtain positions where the room has smart curtains) and one picture per light device, lit by that device alone on black.
- The page adds them up in a small WebGL2 shader: base × ambient + Σ (level² × tint × layer), then a neutral tone map. Light adds up, so any mix of lights, dimming and colour is right.
- The camera is fixed. Tap points over the picture (positions exported by the render) switch each device.
- The website's seven rooms are written by hand in the render script from a library of pieces (shell, ledge with cove, windows, curtains, downlights, strips, furniture).

Measured on a 4-core machine with no graphics card, with the website's own script and its living room: 89 s for a base, 135 s for a light layer; about 30 minutes for the whole living room and about 2.5 hours for the seven rooms (74 renders).

## What stays from the work already done

Tasks 1 to 4 of the 14 Nov plan are built, reviewed and pushed, and serve both ways of drawing:

- the server's check of the rooms layer and the "open in 3D" setting;
- the house model: rooms, walls with door and window openings, furniture;
- devices at their heights and on their walls, their live state, and each room's light.

## What is new for customers' homes

- **Rooms built from the plan.** A customer's rooms come from the planner as data, so the render script must build each room from that data instead of by hand.
- **A render step per home**, run after the plan is final. Where it runs (the owner's Mac, or a rented machine, which costs money) is the owner's decision and is not made yet.
- **The pictures travel with the home.** The home package (or a file beside it) has to carry each room's pictures and tap points to Home Assistant.
- **A compositor in Maxsen Home** that adds the pictures up from live Home Assistant state, with the 2D plan or the live 3D as the way to pick a room and as the fallback when a home has no pictures yet.

## Trial under way (15 Dec 2026)

One room of the sample home (`tests/fixtures/home-v1-3d.json`, invented data) is being built automatically from its plan data and rendered with the website's pieces. The result decides how much of the website's look survives automatic building, and what the real design has to solve (rooms that are not rectangles, which walls to cut away, rooms with no window).

## Calls made by Claude while setting this up (the owner can override)

- The render tool belongs with the planner (a private repository), not in this public one, because it reuses the website's private render code. Cost if wrong: the tool has to move.
- The neon look is dropped for the product and kept only in the first mock-up. Cost if wrong: the dark-look task (Task 9 of the 14 Nov plan) comes back.
- Brand theme taken from the website: porcelain `#FBF8F4`, ivory `#F4EEE6`, cream `#EADFD2`, champagne `#DCCBBB`, rose `#CFA594`, ink `#29221F`; EB Garamond for headings and Lato for text. Cost if wrong: a palette change.

## Open, for the design that follows the trial

- Where the render runs, and who starts it.
- Whether a home without pictures shows the live 3D or only the 2D plan.
- Whether publishing the compositor (a port of the website's shader) in this public repository is acceptable to the owner.
- How many light layers a wall panel can add up smoothly (the website allows six per room).
