import { describe, it, expect } from 'vitest';
import { bigNumber, parseTalk, rolesFromCv, setTalkSection, shorten, talkForAgent, talkView, TALK_PART } from '../src/lib/talkTrack';
import { toLatin } from '../src/lib/latin';

const CV = `# A B

## Experience

**NCR Voyix · Aug 2017 – Feb 2026**

### Head of Deployments – Project/Program Management — Sep 2021 – Feb 2026

- Owned strategy
- Led 4 teams (50+ employees)
- Cut standard implementation time by 50%
- Something else

### Manager, Project/Program Management – NCR Aloha — Dec 2019 – Sep 2021

**Aloha Cloud Enablement**

- Led 4 project teams

### Personal Project: X — Nov 2026 – Present

- Built it

## Education

- Faculty, 2005 – 2010`;
const ST = [{ id: 3, title: 'War room', tags: null, situation: 'A big chain had no data ready. It was late.', task: 'Save the go-live.', action: 'I ran a war room.', result: 'No downtime. [number of locations]' }];

describe('talk track', () => {
  it('pozicije iz CV-a: firma, period, najviše 3 buleta, prvo oni sa brojem', () => {
    const r = rolesFromCv(CV);
    expect(r.map((x) => [x.title, x.company, x.period])).toEqual([
      ['Head of Deployments – Project/Program Management', 'NCR Voyix', 'Sep 2021 – Feb 2026'],
      ['Manager, Project/Program Management – NCR Aloha', 'NCR Voyix', 'Dec 2019 – Sep 2021'],
    ]);
    expect(r[0].wins).toEqual(['Led 4 teams (50+ employees)', 'Cut standard implementation time by 50%', 'Owned strategy']);
  });
  it('pozicije kad je sve u jednom redu', () => {
    const r = rolesFromCv('## Radno iskustvo\n\n**Project Manager, Gama doo, 2019 - danas**\n\n- Vodila 12 projekata\n\n### Koordinator — Primer d.o.o. — 2016 – 2019\n\n- X');
    expect(r.map((x) => [x.title, x.company, x.period])).toEqual([['Project Manager', 'Gama doo', '2019 – danas'], ['Koordinator', 'Primer d.o.o.', '2016 – 2019']]);
  });
  it('upis menja samo jedan deo i čita se nazad', () => {
    let md = setTalkSection('', 'Uvod', '- 12 years in SaaS delivery');
    md = setTalkSection(md, 'Priča 3', '- S: Big chain, data not ready\n- T: Save go-live\n- A: Ran the war room\n- R: No downtime\n- R: [locations]');
    md = setTalkSection(md, 'Uvod', '- Led 50+ people');
    const d = parseTalk(md);
    expect(d.intro).toEqual(['Led 50+ people']);
    expect(d.stories.get(3)).toEqual({ s: ['Big chain, data not ready'], t: ['Save go-live'], a: ['Ran the war room'], r: ['No downtime', '[locations]'] });
    expect(TALK_PART.test('Priča 3') && TALK_PART.test('Karijera') && !TALK_PART.test('Bilo šta')).toBe(true);
  });
  it('strana nikad nije prazna, a praznine se broje', () => {
    const v = talkView('', '# A\n\n## Summary\n12 years in delivery. Led teams.\n\n## Results\n- Improved satisfaction by more than 20 points.\n- Cut time by 50%.', CV, ST);
    expect(v.written).toBe(false);
    expect(v.numbers.map((x) => x.n)).toEqual(['20+', '50%']);
    expect(v.stories[0]).toMatchObject({ own: false, gaps: 1, b: { t: ['Save the go-live'] } });
  });
  it('brojevi i skraćivanje', () => {
    expect(bigNumber('grew from 0 to 50+ people')).toBe('0 → 50+');
    expect(bigNumber('No downtime')).toBeNull();
    expect(shorten('one two three four five six seven eight nine ten eleven twelve thirteen').split(' ').length).toBeLessThanOrEqual(12);
  });
  it('AI dobija pravila i priče u jednom pozivu', () => expect(talkForAgent('', '', CV, ST)).toMatch(/najviše 8 reči[\s\S]*Priča 3: War room/));
  it('ćirilica iz prepoznavanja govora postaje latinica', () => expect(toLatin('Љубав и Џез, ok')).toBe('Ljubav i Džez, ok'));
});
