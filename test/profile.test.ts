import { describe, it, expect } from 'vitest';
import { parseProfile, buildProfileMd, resultItems, tagItems, richSafe, profileMissing } from '../src/lib/profileDoc';
import { readProfileForm } from '../src/modules/profile/form';

const MD = `# Ana Test
Belgrade, Serbia (CET) · ana@example.com

## Headline
Implementation Manager

## Summary
Ten years of SaaS delivery. Cut onboarding time by 40%.

## Experience
- **Acme** (2019 – 2026)
  - Manager (2021 – 2026)

## Results
- Cut onboarding time by 40%.
- Led 3 teams (25 people).

## Key competencies
SaaS Implementation; Team Leadership; Stakeholder Management

## Tools
Jira, Microsoft 365 (Excel, Teams), SQL
AI: Claude, ChatGPT

## Rules
- Do not invent experience.
`;

describe('profileDoc', () => {
  it('parses fixed and other sections and rebuilds every section', () => {
    const d = parseProfile(MD);
    expect(d.name).toBe('Ana Test');
    expect(d.intro).toMatch(/Belgrade/);
    expect(d.fixed.headline.body).toBe('Implementation Manager');
    expect(resultItems(d.fixed.results.body)).toEqual(['Cut onboarding time by 40%.', 'Led 3 teams (25 people).']);
    expect(tagItems(d.fixed.competencies.body)).toEqual(['SaaS Implementation', 'Team Leadership', 'Stakeholder Management']);
    expect(d.other.map((x) => x.title)).toEqual(['Experience', 'Rules']);
    const back = parseProfile(buildProfileMd(d));
    expect(back.fixed.tools.body).toBe(d.fixed.tools.body);
    expect(back.other).toEqual(d.other);
    expect(profileMissing(d)).toEqual([]);
  });
  it('keeps Serbian section titles (onboarding profile)', () => {
    const d = parseProfile('# Andy\nBelgrade\n## Ukratko\nText text text text text text text text text text.\n## Ključni rezultati (piši ih tačno ovako)\n- A 50%\n## Veštine i alati\nSalesforce, ITIL\n## Jezici\nEnglish');
    expect(d.fixed.summary.title).toBe('Ukratko');
    expect(d.fixed.results.title).toMatch(/Ključni/);
    expect(d.fixed.tools.body).toBe('Salesforce, ITIL');
    expect(d.other[0].title).toBe('Jezici');
    expect(profileMissing(d).map((m) => m.key)).toEqual(['headline', 'results']);
  });
  it('nested lists and headings are not rich-safe (plain text editor keeps them)', () => {
    expect(richSafe('- a\n  - b')).toBe(false);
    expect(richSafe('### Group\n- a')).toBe(false);
    expect(richSafe('Plain **bold** and a list:\n- a\n- b')).toBe(true);
  });
  it('form → markdown keeps titles, results as bullets, competencies with ;', () => {
    const prev = parseProfile(MD);
    const { md, facts } = readProfileForm({
      name: 'Ana Test', intro: 'Belgrade', headline: 'Implementation Manager', t_headline: 'Headline', summary: 'Ten years of SaaS delivery and teams.', t_summary: 'Summary',
      results: ['Cut onboarding time by 40%.', '', 'Led 3 teams.'], t_results: 'Results', competencies: 'A; B (x, y)', t_competencies: 'Key competencies', tools: 'Jira', t_tools: 'Tools',
      sec_title: ['Experience', 'Empty'], sec_body: ['- Acme', ''], f_location: 'Serbia', f_years: '12',
    }, prev);
    expect(md).toContain('## Results\n- Cut onboarding time by 40%.\n- Led 3 teams.');
    expect(md).toContain('## Key competencies\nA; B (x, y)');
    expect(md).toContain('## Experience\n- Acme');
    expect(md).not.toContain('Empty');
    expect(facts).toEqual({ location: 'Serbia', years: 12 });
  });
});
