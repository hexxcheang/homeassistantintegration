// Datapoints that are each well formed but cannot become a definition, with the one problem to report.
const bool = (id, code, more) => ({id, code, name: code, type: 'bool', access: 'rw', ...more});

export const UNUSABLE = [
  {
    what: 'a role on a DP type it does not fit',
    datapoints: [bool(4, 'power', {role: 'power'})],
    problem: 'DP 4 has role power, which needs a DP of type value, not bool.',
  },
  {
    what: 'a cover control without open, stop and close',
    datapoints: [
      {id: 1, code: 'control', name: 'control', type: 'enum', access: 'rw', values: ['up', 'stop', 'down'], role: 'cover_control'},
    ],
    problem:
      "DP 1 has role cover_control and needs the values open, stop and close. Name them so, in the DP's own order.",
  },
  {
    what: 'two DPs that share a property',
    datapoints: [bool(1, 'main', {role: 'switch'}), bool(4, 'state')],
    problem: "DP 1 and DP 4 would both be the property 'state'. Give one another role or property.",
  },
  {
    what: 'a property that ZHC handles itself',
    datapoints: [bool(5, 'reset')],
    problem:
      "DP 5 would be the property 'reset', which Zigbee2MQTT keeps for itself. " +
      'Give it another "property", or another code where the export has no property.',
  },
];
