// The three documents people and the assistant follow: what they tell them to run and open must exist.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readdir, readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {
  ACCESS, DATAPOINT_FIELDS, LABEL_ENCODINGS, MAX_UNITS, ROLE_TYPES, ROLES, SPEC_FIELDS, TIME_SYNCS, TYPES,
} from '../src/lib/spec.mjs';

const KIT = new URL('../', import.meta.url);
const REPOSITORY = new URL('../', KIT);
const read = (path, base = KIT) => readFile(new URL(path, base), 'utf8');

const {scripts, config, devDependencies} = JSON.parse(await read('package.json'));

const SKILL = '.claude/skills/add-maxsen-device/SKILL.md';
// `from` holds the folders a document's paths start at. The skill and the README run in the kit's folder,
// and the skill shows a test file, whose imports start in tests/.
const DOCUMENTS = [
  {file: 'CLAUDE.md', from: [REPOSITORY]},
  {file: SKILL, from: [KIT, new URL('tests/', KIT)]},
  {file: 'device-kit/README.md', from: [KIT]},
];

// What looks like a path and is not a file of this repository.
const ELSEWHERE = [
  /^\/add-maxsen-device$/,
  /^device-kit\/$/, // the folder the commands run in
  /^device\/(<model>)?$/, /^origin\/main$/, /^refs\/remotes\//, // branches
  /^external_converters\b/,
  /^\/config\/zigbee2mqtt\b/,
  /^configuration\.yaml$/,
  /^\/v\d\.\d\//, // a Tuya API request
  /^\.venv\b/, // made by each developer
  /^path\/to\//,
  /^<default>/, // a branch, or commits from it
];

/** Every path in a document's code and links. `<model>` stands for any device, so an example takes its place. */
function pathsIn(text) {
  const code = [
    ...[...text.matchAll(/^ *```\w*\n([\s\S]*?)^ *```/gm)].map((match) => match[1]),
    ...[...text.replace(/^ *```[\s\S]*?^ *```/gm, '').matchAll(/`([^`]+)`/g)].map((match) => match[1]),
  ];
  const words = code.flatMap((each) => each.split(/[\s'"(),;=]+/));
  const looksLikePath = (word) => /^[\w.<>/-]*\w[\w.<>/-]*$/.test(word) && (word.includes('/') || /[\w>]\.(mjs|json|md|csv|yaml)$/.test(word));
  const links = [...text.matchAll(/\]\((?!https?:|#)([^)#]+)[^)]*\)/g)].map((match) => match[1]);
  return [...new Set([...words.filter(looksLikePath), ...links])]
    .filter((path) => !ELSEWHERE.some((pattern) => pattern.test(path)))
    .map((path) => path.replaceAll('<model>', 'example-sw4-lcd'));
}

for (const {file, from} of DOCUMENTS) {
  test(`${file}: every npm script it names is in package.json`, async () => {
    const text = await read(file, REPOSITORY);
    const named = [...text.matchAll(/npm run (?:--silent )?([\w-]+(?::[\w-]+)?)/g)].map((match) => match[1]);
    assert.deepEqual(named.filter((name) => !Object.hasOwn(scripts, name)), []);
  });

  test(`${file}: every path it names exists`, async () => {
    const paths = pathsIn(await read(file, REPOSITORY));
    assert.ok(paths.length, 'no path was found, so nothing was checked');
    assert.deepEqual(paths.filter((path) => !from.some((base) => existsSync(new URL(path, base)))), []);
  });
}

test('the README names the pinned library version, and no other', async () => {
  const text = await read('README.md');
  const versions = [...text.matchAll(/zigbee-herdsman-converters`?\s+\**(\d+\.\d+\.\d+)/g)].map((match) => match[1]);
  assert.ok(versions.length, 'the README does not say which version is pinned');
  assert.deepEqual([...new Set(versions)], [devDependencies['zigbee-herdsman-converters']]);
});

test('the README names one version of Zigbee2MQTT, the one that npm run test:z2m installs', async () => {
  const versions = [...(await read('README.md')).matchAll(/Zigbee2MQTT\s+(\d+\.\d+\.\d+)/g)].map((match) => match[1]);
  assert.ok(versions.length, 'the README does not say which version is used');
  assert.deepEqual([...new Set(versions)], [config.zigbee2mqtt]);
});

/** The rows of the first table under a heading of the README, as cells. */
async function tableUnder(heading) {
  const section = (await read('README.md')).split(`\n### ${heading}\n`)[1]?.split(/^##/m)[0];
  assert.ok(section, `the README has no section "### ${heading}"`);
  const rows = section.split('\n').filter((line) => line.startsWith('| `'));
  return rows.map((row) => row.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
}
const inCode = (text) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

test('the README explains every field, role and choice that the kit knows, and no other', async () => {
  const [top, fields, roles] = await Promise.all(['The device', 'Each datapoint', 'The roles'].map(tableUnder));
  assert.deepEqual(top.map(([name]) => inCode(name)[0]), SPEC_FIELDS);
  assert.deepEqual(fields.map(([name]) => inCode(name)[0]), DATAPOINT_FIELDS);
  assert.deepEqual(roles.map(([name]) => inCode(name)[0]), ROLES);
  for (const [role, types] of roles) {
    const name = inCode(role)[0];
    if (Object.hasOwn(ROLE_TYPES, name)) assert.deepEqual(inCode(types), ROLE_TYPES[name], name);
  }
  const rows = new Map([...top, ...fields].map(([name, text]) => [inCode(name)[0], inCode(text)]));
  const choices = {type: TYPES, access: ACCESS, encoding: LABEL_ENCODINGS, maxUnit: MAX_UNITS, timeSync: TIME_SYNCS.map((each) => `"${each}"`)};
  for (const [field, values] of Object.entries(choices)) {
    assert.deepEqual(rows.get(field).filter((each) => values.includes(each)), values, field);
  }
});

test('the CSV template has every field of a datapoint that an export can give, and no spec has a field it does not explain', async () => {
  const header = (await read('templates/datapoints.csv')).trim().split(',');
  assert.deepEqual(header, DATAPOINT_FIELDS.filter((field) => field !== 'differsFromExport'));
  for (const name of (await readdir(new URL('datapoints/', KIT))).filter((file) => file.endsWith('.json'))) {
    const {datapoints = [], ...top} = JSON.parse(await read(`datapoints/${name}`));
    assert.deepEqual(Object.keys(top).filter((field) => !SPEC_FIELDS.includes(field)), [], name);
    for (const dp of datapoints) assert.deepEqual(Object.keys(dp).filter((field) => !DATAPOINT_FIELDS.includes(field)), [], name);
  }
});

test('the skill can be found, and keeps its three promises', async () => {
  const text = await read(SKILL, REPOSITORY);
  const [, frontmatter] = text.match(/^---\n([\s\S]*?)\n---\n/) ?? [];
  assert.ok(frontmatter, 'the skill needs frontmatter between two lines of ---');
  assert.match(frontmatter, /^name: add-maxsen-device$/m);
  assert.match(frontmatter, /^description: \S.+$/m);
  for (const promise of [/\bunverified\b/, /\bdo not push\b/i, /\bask\b/i]) assert.match(text, promise);
});

test('the root README leads to the kit', async () => {
  assert.match(await read('README.md', REPOSITORY), /\]\(device-kit\/README\.md\)/);
});

// A real device may be verified by a person. An example, or a page without a spec, never can be.
test('no page of an example says it is verified', async () => {
  const pages = (await readdir(new URL('docs/devices/', KIT))).filter((name) => name.endsWith('.md'));
  assert.ok(pages.length);
  for (const page of pages) {
    const spec = JSON.parse(await read(`datapoints/${page.replace(/\.md$/, '.json')}`).catch(() => 'null'));
    if (spec?.fictional === false) continue;
    assert.doesNotMatch(await read(`docs/devices/${page}`), /^Status: verified/m, page);
  }
});
