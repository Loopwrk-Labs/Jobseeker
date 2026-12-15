import { describe, it, expect } from 'vitest';
import { workFilter, cleanModes, allowedModes } from '../src/lib/workmode';
import { cleanFacts, factsMarkdown } from '../src/lib/gaps';

const ALL = ['remote', 'hybrid', 'onsite', 'relocation', 'visa'];
const ok = (c: object, m?: unknown) => workFilter(c, m).reject;

describe('workFilter', () => {
  it('without settings = only remote (Alex): same results as before', () => {
    expect(ok({ fully_remote: true, serbia: 'allowed' })).toBeNull();
    expect(ok({ fully_remote: false })).toMatch(/nije potpuno remote/);
    expect(ok({ work_mode: 'remote', serbia: 'excluded' })).toMatch(/isključena/);
    expect(ok({ work_mode: 'hybrid', local: true })).toMatch(/hibrid nije među uslovima/);
    expect(ok({ work_mode: 'onsite', relocation: true })).toMatch(/kancelarija van/);
  });
  it('Andreas (all modes): local hybrid/onsite, relocation and visa pass', () => {
    expect(ok({ work_mode: 'hybrid', local: true, serbia: 'allowed' }, ALL)).toBeNull();
    expect(ok({ work_mode: 'onsite', local: true }, ALL)).toBeNull();
    expect(ok({ work_mode: 'onsite', local: false, relocation: true }, ALL)).toBeNull();
    expect(ok({ work_mode: 'hybrid', local: false, visa_sponsorship: true }, ALL)).toBeNull();
    expect(ok({ work_mode: 'remote', serbia: 'excluded', relocation: true }, ALL)).toBeNull();
    expect(workFilter({ work_mode: 'onsite', relocation: true }, ALL).note).toMatch(/Relokacija/);
  });
  it('rejects what the user does not accept', () => {
    expect(ok({ work_mode: 'hybrid', local: false }, ALL)).toMatch(/van korisnikove zemlje/);
    expect(ok({ work_mode: 'onsite', local: true }, ['remote', 'hybrid'])).toMatch(/kancelarija nije/);
    expect(ok({ work_mode: 'onsite', relocation: true }, ['remote', 'hybrid'])).toMatch(/bez relokacije/);
    expect(ok({ work_mode: 'remote', serbia: 'excluded' }, ALL)).toMatch(/isključena/);
    expect(ok({}, ALL)).toMatch(/work_mode/);
    expect(ok({ fully_remote: false }, ALL)).toMatch(/nedostaju/);
  });
  it('cleans modes and stores them in facts', () => {
    expect(cleanModes('remote, hybrid, bogus')).toEqual(['remote', 'hybrid']);
    expect([...allowedModes([])]).toEqual(['remote']);
    expect(cleanFacts({ work_modes: ['visa', 'x'] })).toEqual({ work_modes: ['visa'] });
    expect(factsMarkdown({})).toMatch(/Način rada koji prihvatam: Remote/);
  });
});
