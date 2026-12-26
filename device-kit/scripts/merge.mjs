// Puts a newer export into a spec a developer has worked on, without throwing that work away.
import {isDeepStrictEqual as same} from 'node:util';
import {idsAsked} from './questions.mjs';

/** What only a developer says about a DP, beside its name. */
export const HAND_FIELDS = ['role', 'gang', 'property', 'encoding', 'maxLength', 'maxUnit'];
// What the export says, and a developer may have answered or corrected.
const EXPORT_FIELDS = ['min', 'max', 'scale', 'unit', 'values'];
const RANGE_FIELDS = ['min', 'max', 'scale', 'values'];

/**
 * @param {object} old the DP in the spec
 * @param {object} next the DP in the newer export
 * @param {object|undefined} prev the DP in the export the spec was made from, where that is still known
 * @param {Set<string>} left the fields the newer export leaves open, for this DP
 * @returns the DP to write, or null when its code, type or range changed
 */
function carryOver(old, next, prev, left) {
  // Export against export where possible, so that a hand-corrected range is not taken for a changed one.
  const before = prev ?? old;
  const rangeChanged = RANGE_FIELDS.some((field) => !(!prev && left.has(field)) && !same(before[field], next[field]));
  if (old.code !== next.code || old.type !== next.type || rangeChanged) return null;

  const dp = {...next};
  if (prev ? old.name !== prev.name : old.name !== old.code) dp.name = old.name;
  for (const field of HAND_FIELDS) {
    // A field that is as the export had it is the export's own, so the newer export decides it.
    if (old[field] !== undefined && !(prev && same(old[field], prev[field]))) dp[field] = old[field];
  }
  for (const field of EXPORT_FIELDS) {
    if (prev ? !same(old[field], prev[field]) : left.has(field)) {
      if (old[field] !== undefined) dp[field] = old[field];
    }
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
  const [before, earlier] = [byId(old), byId(prev)];
  const added = [];
  const changed = [];
  const datapoints = next.map((dp) => {
    const mine = before.get(dp.id);
    if (!mine) {
      added.push(dp);
      return dp;
    }
    const left = new Set(gaps.filter((gap) => gap.dp.id === dp.id).map(({missing}) => missing));
    const carried = carryOver(mine, dp, earlier.get(dp.id), left);
    if (!carried) changed.push(dp);
    return carried ?? dp;
  });
  const kept = byId(next);
  const removed = old.filter(({id}) => !kept.has(id));

  const changes = [
    added.length && `DPs added: ${listed(added)}.`,
    removed.length && `DPs removed: ${listed(removed)}.`,
    changed.length && `DPs whose code, type or range changed, so their hand-set fields are dropped: ${listed(changed)}.`,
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
