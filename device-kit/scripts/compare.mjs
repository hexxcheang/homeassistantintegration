// Compares a spec with the raw export it was made from.
import {isDeepStrictEqual as same} from 'node:util';
import {COMPARED_FIELDS} from '../src/lib/spec.mjs';
import {shown} from './merge.mjs';

const label = ({id, code}) => `DP ${id} (${code})`;

/** Pairs each DP of the spec with its DP in the export: by code, and those left over by number. */
function pairUp(ours, theirs) {
  const pairs = new Map();
  const free = new Set(theirs);
  for (const key of ['code', 'id']) {
    for (const dp of ours.filter((each) => !pairs.has(each))) {
      const twin = [...free].find((each) => each[key] === dp[key]);
      if (!twin) continue;
      pairs.set(dp, twin);
      free.delete(twin);
    }
  }
  return {pairs, free};
}

/**
 * What a spec says otherwise than its raw export without giving a reason in "differsFromExport".
 * @param {object[]} datapoints the spec's
 * @param {{datapoints: object[], gaps: {dp: {id: number}, missing: string}[]}} raw what the importer reads in the
 *   export. A field in `gaps` is one the export leaves open and the developer was asked for, so it is not compared.
 * @returns {string[]} one sentence for each problem
 */
export function exportDifferences(datapoints, raw) {
  const {pairs, free} = pairUp(datapoints, raw.datapoints);
  const problems = datapoints.flatMap((dp) => {
    const twin = pairs.get(dp);
    if (!twin) return [`${label(dp)} is in the spec and not in the export.`];
    return COMPARED_FIELDS.flatMap((field) => {
      const open = raw.gaps.some((gap) => gap.dp.id === twin.id && gap.missing === field);
      const differs = !open && !same(dp[field], twin[field]);
      const declared = dp.differsFromExport?.[field] !== undefined;
      if (differs === declared) return [];
      if (differs) return [`${label(dp)} has ${field} ${shown(dp[field])}; the export says ${shown(twin[field])}.`];
      const why = open ? 'the export has none' : 'it does not';
      return [`${label(dp)} says in "differsFromExport" that its ${field} differs, and ${why}. Remove that entry.`];
    });
  });
  return [...problems, ...[...free].map((dp) => `${label(dp)} is in the export and not in the spec.`)];
}
