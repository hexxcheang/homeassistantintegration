# Notes for Claude

This repository has two separate parts:

| Part | What it is | Its tests |
| --- | --- | --- |
| `custom_components/` and `frontend/` | Maxsen Home, a Home Assistant integration and its panel | `.venv/bin/pytest -q` at the root; `cd frontend && npm test` |
| `device-kit/` | Definitions that teach Zigbee2MQTT the Maxsen Zigbee devices | `cd device-kit && npm test` |

Work on one part does not change the other.

## Device work

To add or update a device, use the `/add-maxsen-device` skill. `device-kit/README.md` is the guide for people.

These rules always hold:

- Every device stays `unverified` until a person has completed its hardware checklist. Never mark a
  device verified, and never merge device work.
- Never guess a label encoding or length, a role or a fingerprint. Ask the developer.
- **This repository is public.** Do not push a real device's export, spec, converter, test or docs page
  unless the owner has said that this model may be public. Commit it on a local branch and tell the developer.
- The model name of a fictional example starts with `example-`; no real device's name does.
