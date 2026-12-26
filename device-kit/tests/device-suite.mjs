// The checks every device gets, run against the converter file that ships: `deviceSuite('<model>')`.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {findUpstream, isChosen, upstreamChoices} from '../scripts/check-upstream.mjs';
import {exportDifferences} from '../scripts/compare.mjs';
import {docsSection, entityFor} from '../scripts/docs-table.mjs';
import {keptExport} from '../scripts/import.mjs';
import {exposedProperties, exposesOf} from '../src/lib/reuse.mjs';
import {propertyOf} from '../src/lib/spec.mjs';
import {frame, loadConverter, mockDevice, report, resolve, set, withDefinitions} from './harness.mjs';

const kitFile = (path) => new URL(`../${path}`, import.meta.url);

/** The middle of a value DP's range, in device units and on one of its steps. */
function middleOf({min, max, step = 1}) {
  return min + Math.round((max - min) / 2 / step) * step;
}

/** A value the DP accepts: what Home Assistant would send. */
function sampleValue(dp) {
  if (dp.role === 'label' || dp.role === 'scene_label') return 'A';
  switch (dp.type) {
    case 'bool':
      return 'ON';
    case 'value':
      return middleOf(dp) / 10 ** dp.scale;
    case 'enum':
      return dp.role === 'cover_control' ? dp.values[0].toUpperCase() : dp.values[0];
    default:
      return 'A';
  }
}

/** A frame the device could send for the DP. */
function sampleReport(dp) {
  switch (dp.type) {
    case 'bool':
      return frame.bool(dp.id, true);
    case 'value':
      return frame.value(dp.id, middleOf(dp));
    case 'enum':
      return frame.enum(dp.id, 0);
    case 'raw':
      return frame.raw(dp.id, [0x41]);
    default:
      return frame.string(dp.id, dp.encoding === 'utf8-hex4' ? '0041' : 'A');
  }
}

/** The text under a second-level heading of a page, or undefined when it has no such heading. */
const sectionOf = (page, heading) => page.split(new RegExp(`^## ${heading}\\r?$`, 'm'))[1]?.split(/^## /m)[0];

/** The spec says what its raw export says, but for the differences that it gives a reason for. */
export function assertMatchesExport({model, datapoints}, raw) {
  assert.ok(
    raw,
    `There is no raw export of ${model}. Add it as datapoints/raw/${model}.json or .csv; for a spec written by hand, ` +
      "fill in a copy of templates/datapoints.csv from the product's DP list.",
  );
  const problems = exportDifferences(datapoints, raw);
  assert.ok(
    problems.length === 0,
    `${model}: the spec does not agree with its raw export:\n${problems.map((problem) => `- ${problem}`).join('\n')}\n` +
      'Correct the spec. Only where it differs on purpose, add the reason to that DP, such as ' +
      '"differsFromExport": {"max": "the device takes no more than 90"}.',
  );
}

const FICTIONAL_LINE = '**Fictional example: not a real Maxsen product.**';

/** Nothing of the template is left on the page, and only an example calls itself one. */
export function assertFilledIn(page, {model, fictional}) {
  if (fictional) {
    assert.ok(page.split(/\r?\n/)[0] === FICTIONAL_LINE, `${model}: the page must begin with "${FICTIONAL_LINE}"`);
  } else {
    assert.ok(
      !/^\W*Fictional example\b/m.test(page),
      `${model}: this is a real device. Delete the line "Fictional example" from the page.`,
    );
  }
  // A placeholder may run over several lines. An address in <...> is an ordinary link.
  const [left] = page.match(/<!--|-->|<(?!https?:)[^\s<>][^<>]*>/) ?? [];
  assert.ok(!left, `${model}: the page still has the template's ${left}. Fill it in, or delete it.`);
}

export const CLOSING_SENTENCE = 'Only a person who has done every line may change Status to verified.';

/** The checklist is all that stands between "unverified" and "verified". */
export function assertChecklist(page, {model}) {
  const section = sectionOf(page, 'Hardware checklist');
  assert.ok(section !== undefined, `${model}: the page needs a section "## Hardware checklist", as the template has.`);
  // Also "[]" and "[-]", which a person may write for a box.
  const boxes = section.split(/\r?\n/).filter((line) => /^\s*[-*+]\s+\[.?\](?!\()/.test(line));
  assert.ok(
    boxes.some((line) => /\[[ xX]\] \S/.test(line)),
    `${model}: the hardware checklist needs at least one line that starts with "- [ ]" and says what to check.`,
  );
  assert.ok(
    section.trimEnd().endsWith(CLOSING_SENTENCE),
    `${model}: the hardware checklist must end with the sentence "${CLOSING_SENTENCE}"`,
  );
  const open = boxes.filter((line) => !/\[[xX]\]/.test(line));
  assert.ok(
    open.length === 0 || !/^Status: verified\r?$/m.test(page),
    `${model}: the page says "Status: verified", but these boxes are not ticked:\n${open.join('\n')}`,
  );
}

/** A person writes "verified" after the hardware checklist; an example has no hardware to check. */
export function assertStatus(page, spec) {
  const lines = page.match(/^Status:.*$/gm) ?? [];
  assert.ok(
    lines.length === 1 && /^Status: (unverified|verified)\r?$/.test(lines[0]),
    `${spec.model}: the page needs one line "Status: unverified" or "Status: verified".`,
  );
  assert.ok(
    !(spec.fictional && lines[0].trim() === 'Status: verified'),
    `${spec.model} is fictional, so its page can never say "Status: verified". Write "Status: unverified".`,
  );
}

/** A DP can have a working converter and still nothing in Home Assistant: that needs an expose. */
export function assertExposed(spec, exposes) {
  for (const dp of spec.datapoints) {
    if (propertyOf(dp) !== null) {
      assert.ok(entityFor(dp, exposes), `DP ${dp.id} (${dp.code}) has no entity: nothing exposes ${propertyOf(dp)}.`);
    }
  }
}

/** The page has exactly what `npm run docs-table` prints: the DP table, or what a reuse model inherits. */
export function assertTable(page, spec, exposes) {
  const {heading, lines} = docsSection(spec, exposes);
  const section = sectionOf(page, heading) ?? '';
  const isGenerated = (line) => line.startsWith('|') || line.startsWith('Upstream device:');
  const found = section.split('\n').map((line) => line.trim()).filter(isGenerated);
  assert.deepEqual(
    found,
    lines.filter(isGenerated),
    `${spec.model}: replace the table under "## ${heading}" with the output of ` +
      `npm run docs-table -- --model ${spec.model}`,
  );
}

/** The upstream device "reuse" names, which must be one that the device can be. */
export function assertReuse(spec, found) {
  const chosen = upstreamChoices(found).find((each) => isChosen(spec, each));
  assert.ok(
    chosen,
    `${spec.model} says "reuse" ${spec.reuse.vendor} ${spec.reuse.model}, which upstream does not give for its ` +
      `fingerprint. Run npm run check-upstream -- --model ${spec.model}`,
  );
  return chosen;
}

/** A reuse model gives everything the upstream device gives, whatever it adds. */
export function assertInherits(spec, properties, upstream) {
  const missing = upstream.filter((property) => !properties.includes(property));
  assert.deepEqual(missing, [], `${spec.model} lacks what ${spec.reuse.vendor} ${spec.reuse.model} exposes`);
}

/**
 * @param {string} model names converters/<model>.mjs, datapoints/<model>.json and docs/devices/<model>.md
 * @param {(ctx: {spec: object, open: () => Promise<{definition: object, device: object,
 *   set: (values: object) => Promise<object[]>, report: (...dps: object[]) => Promise<object>}>}) => void} [extra]
 *   registers the device's own cases. Each `open()` gives a new mock device with nothing sent to it yet.
 */
export function deviceSuite(model, extra) {
  const spec = JSON.parse(readFileSync(kitFile(`datapoints/${model}.json`), 'utf8'));
  let loaded;
  const load = () => (loaded ??= loadConverter(fileURLToPath(kitFile(`converters/${model}.mjs`))));

  async function open(manufacturerName = spec.manufacturerNames[0]) {
    const definitions = await load();
    const device = mockDevice({modelID: spec.zigbeeModel, manufacturerName});
    const definition = await withDefinitions(definitions, () => resolve(device));
    return {
      definition,
      device,
      set: (values) => set(definition, device, values),
      report: (...dps) => report(definition, device, dps),
    };
  }

  // A reuse model has no DPs of its own: any still in its spec are not in the converter.
  const datapoints = spec.reuse ? [] : spec.datapoints;
  // A DP without a property (an icon, or raw or bitmap without a role) is not supported yet.
  const supported = datapoints.filter((dp) => propertyOf(dp) !== null);

  test(`${model}: the shipped converter loads`, async () => {
    assert.equal((await load()).length, 1);
  });

  for (const manufacturerName of spec.manufacturerNames) {
    test(`${model}: a ${spec.zigbeeModel} from ${manufacturerName} is a Maxsen ${model}`, async () => {
      const {definition} = await open(manufacturerName);
      assert.equal(definition.model, model);
      assert.equal(definition.vendor, 'Maxsen');
    });
  }

  // A scene button only reports, whatever access the export gave it.
  for (const dp of supported.filter(({access, role}) => access !== 'ro' && role !== 'scene')) {
    test(`${model}: DP ${dp.id} (${dp.code}) can be set as ${propertyOf(dp)}`, async () => {
      const sent = await (await open()).set({[propertyOf(dp)]: sampleValue(dp)});
      assert.deepEqual(sent.map(({dp: id, datatype}) => ({id, datatype})), [{id: dp.id, datatype: dp.type}]);
    });
  }

  // A cover position and a scene are read even where the export says write-only.
  const reports = ({access, role}) => access !== 'wo' || role === 'scene' || role === 'cover_position';
  for (const dp of supported.filter(reports)) {
    test(`${model}: a report of DP ${dp.id} (${dp.code}) gives ${propertyOf(dp)}`, async () => {
      const state = await (await open()).report(sampleReport(dp));
      assert.notEqual(state[propertyOf(dp)], undefined, `the state was ${JSON.stringify(state)}`);
    });
  }

  if (spec.reuse) {
    for (const manufacturerName of spec.manufacturerNames) {
      test(`${model}: ${manufacturerName} has everything ${spec.reuse.vendor} ${spec.reuse.model} exposes`, async () => {
        const upstream = assertReuse(spec, await findUpstream(spec.zigbeeModel, manufacturerName));
        const {definition, device} = await open(manufacturerName);
        assertInherits(spec, exposedProperties(definition, device), upstream.exposes);
      });
    }
  } else {
    test(`${model}: every supported DP has an entity`, async () => {
      assertExposed(spec, (await open()).definition.exposes);
    });
  }

  if (!spec.reuse) {
    test(`${model}: the spec agrees with the raw export`, async () => {
      assertMatchesExport(spec, await keptExport(fileURLToPath(kitFile('')), model));
    });
  }

  test(`${model}: the docs page is filled in, with its status, table and checklist`, async () => {
    const page = await readFile(kitFile(`docs/devices/${model}.md`), 'utf8');
    assertFilledIn(page, spec);
    assertStatus(page, spec);
    assertChecklist(page, spec);
    const {definition, device} = await open();
    assertTable(page, spec, exposesOf(definition, device));
    if (spec.fingerprintPlaceholder) {
      assert.match(page, /^Placeholder\. /m, 'under "## Fingerprint", start a line with "Placeholder.", as the template does');
    }
    if (spec.reuse) return;
    const notSupported = page.match(/^## Not yet supported$([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1];
    assert.ok(notSupported, 'the page needs a "## Not yet supported" section');
    for (const dp of spec.datapoints.filter((each) => propertyOf(each) === null)) {
      assert.match(notSupported, new RegExp(`\\bDP ${dp.id}\\b`), `DP ${dp.id} is not listed as not yet supported`);
    }
  });

  extra?.({spec, open});
}
