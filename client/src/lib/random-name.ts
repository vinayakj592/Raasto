const ADJECTIVES = [
  'calm', 'brisk', 'quiet', 'swift', 'sunny', 'misty', 'bold', 'gentle',
  'lucky', 'merry', 'nimble', 'proud', 'shiny', 'witty', 'cosmic', 'mellow',
];

const NOUNS = [
  'otter', 'falcon', 'harbor', 'meadow', 'comet', 'cedar', 'lantern', 'ridge',
  'pebble', 'breeze', 'ember', 'fjord', 'willow', 'summit', 'drift', 'cove',
];

export function randomRaastoName(): string {
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)]!;
  const n = Math.floor(Math.random() * 90) + 10;
  return `${pick(ADJECTIVES)}-${pick(NOUNS)}-${n}`;
}
