// Puts a newer export into a spec a developer has worked on, without throwing that work away.
import {isDeepStrictEqual as same} from 'node:util';
import {idsAsked} from './questions.mjs';

/** What only a developer says about a DP, beside its name. */
export const HAND_FIELDS = ['role', 'gang', 'property', 'encoding', 'maxLength', 'maxUnit'];
// These three say together what a DP is, so they are never taken from two places.
const PLACE_FIELDS = ['role', 'gang', 'property'];
// What the export says, and a developer may have answered or corrected.
const EXPORT_FIELDS = ['min', 'max', 'scale', 'step', 'unit', 'values'];
const RANGE_FIELDS = ['min', 'max', 'scale', 'step', 'values'];

/**
 * @param {object} old the DP in the spec
 * @param {object} next the DP in the newer export
 * @param {object|undefined} prev the DP in the export the spec was made from, where that is still known
 * @param {Set<string>} left the fields the newer export leaves open, for this DP
 * @returns the DP to write, for a DP whose code and type are unchanged
 */
function carryOver(old, next, prev, left) {
  const dp = {...next};
  if (prev ? old.name !== prev.name : old.name !== old.code) dp.name = old.name;

  // Fields that are as the export had them are the export's own, so the newer export decides them.
  const byHand = (fields) =>
    prev ? fields.some((field) => !same(old[field], prev[field])) : fields.some((field) => old[field] !== undefined);
  if (byHand(PLACE_FIELDS)) {
    for (const field of PLACE_FIELDS) {
      delete dp[field];
      if (old[field] !== undefined) dp[field] = old[field];
    }
  }
  for (const field of HAND_FIELDS.filter((each) => !PLACE_FIELDS.includes(each))) {
    if (old[field] !== undefined && byHand([field])) dp[field] = old[field];
  }

  // A range or values list the export changed is taken. A correction stands while the export says the same.
  for (const field of EXPORT_FIELDS) {
    const corrected = prev && same(prev[field], next[field]) && !same(old[field], prev[field]);
    if ((left.has(field) || corrected) && old[field] !== undefined) dp[field] = old[field];
  }
  return dp;
}

export const shown = (value) => (Array.isArray(value) ? `[${value.join(', ')}]` : (value ?? 'none'));

/** What the newer export says differently about a DP's range or values, as "max 100 → 200". */
function rangeChanges(old, next, prev, left) {
  const before = prev ?? old;
  return RANGE_FIELDS.filter((field) => !left.has(field) && !same(before[field], next[field])).map(
    (field) => `${field} ${shown(before[field])} → ${shown(next[field])}`,
  );
}

/**
 * The newer export's DP with the differences that the spec declares put back. A declared difference stands while the
 * export still says what it said; what the export changed is taken from it, and the declaration goes.
 */
function withDeclared(old, next, prev) {
  const standing = Object.entries(old.differsFromExport ?? {}).filter(([field]) => prev && same(prev[field], next[field]));
  if (!standing.length) return next;
  const dp = {...next, differsFromExport: Object.fromEntries(standing)};
  for (const [field] of standing) {
    if (old[field] === undefined) delete dp[field];
    else dp[field] = old[field];
  }
  return dp;
}

const listed = (dps) => dps.map(({id, code}) => `${id} (${code})`).join(', ');

/**
 * @param {object[]} old the spec's datapoints
 * @param {object[]} next the newer export's, in id order
 * @param {object[]} prev the earlier export's, or none
 * @param {{dp: {id: number}, missing: string}[]} gaps what the newer export leaves open
 * @returns {{datapoints: object[], asked: Set<number>, unchanged: Set<number>, changes: string[]}} `asked` holds the ids of
 *   the added and changed DPs, `unchanged` those of the rest
 */
export function mergeDatapoints(old, next, prev, gaps) {
  const byId = (dps) => new Map(dps.map((dp) => [dp.id, dp]));
  const earlier = byId(prev);
  // The number a DP of the spec has in the exports, where the spec declares another one.
  const exportId = (dp) => (dp.differsFromExport?.id && prev.find(({code}) => code === dp.code)?.id) || dp.id;
  const before = new Map(old.map((dp) => [exportId(dp), dp]));
  const added = [];
  const changed = [];
  const ranges = [];
  const datapoints = next.map((given) => {
    const mine = before.get(given.id);
    if (!mine) {
      added.push(given);
      return given;
    }
    const dp = withDeclared(mine, given, earlier.get(given.id));
    if (mine.code !== dp.code || mine.type !== dp.type) {
      changed.push(given);
      return given;
    }
    const left = new Set(gaps.filter((gap) => gap.dp.id === given.id).map(({missing}) => missing));
    const differences = rangeChanges(mine, given, earlier.get(given.id), left);
    if (differences.length) ranges.push(`DP ${dp.id} (${dp.code}): ${differences.join(', ')}.`);
    return carryOver(mine, dp, earlier.get(given.id), left);
  });
  const kept = byId(next);
  const removed = old.filter((dp) => !kept.has(exportId(dp)));

  const changes = [
    added.length && `DPs added: ${listed(added)}.`,
    removed.length && `DPs removed: ${listed(removed)}.`,
    changed.length && `DPs whose code or type changed, so their hand-set fields are dropped: ${listed(changed)}.`,
    ...ranges,
  ].filter(Boolean);
  return {
    datapoints,
    asked: new Set([...added, ...changed].map(({id}) => id)),
    unchanged: new Set(datapoints.filter((dp) => !added.includes(dp) && !changed.includes(dp)).map(({id}) => id)),
    changes: changes.length ? changes : ['No DP was added, removed or changed.'],
  };
}

/**
 * Which of the spec's open questions still stand as written, and which DPs need asking again. An
 * answered question was deleted, so it does not come back for a DP that did not change.
 * @param {string[]} open the spec's openQuestions
 * @param {Set<number>} unchanged the ids of the DPs that stayed as they were
 */
export function stillOpen(open, unchanged, {notes, prevNotes}) {
  const kept = [];
  const askAgain = new Set();
  for (const question of open) {
    const ids = idsAsked(question);
    if (!ids.length) {
      // A note about the export as a whole goes when the export no longer says it.
      if (!prevNotes.includes(question) || notes.includes(question)) kept.push(question);
    } else if (ids.every((id) => unchanged.has(id))) kept.push(question);
    else for (const id of ids) if (unchanged.has(id)) askAgain.add(id);
  }
  // A note the earlier export already gave was either kept above or answered.
  return {kept: [...kept, ...notes.filter((note) => !prevNotes.includes(note) && !kept.includes(note))], askAgain};
}
