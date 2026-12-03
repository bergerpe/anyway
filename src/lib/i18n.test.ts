import { afterEach, describe, expect, it } from 'vitest';
import { i18n, opt, setLang, tr } from './i18n.svelte';
import { tgName } from './talkgroups';

describe('Sprachen', () => {
  afterEach(() => setLang('de'));

  it('ist ohne Browser Deutsch und schaltet auf Englisch um', () => {
    expect(i18n.lang).toBe('de');
    expect(tr('Kanäle', 'Channels')).toBe('Kanäle');
    setLang('en');
    expect(tr('Kanäle', 'Channels')).toBe('Channels');
  });

  it('übersetzt feste Auswahlwerte, Zeitzonen und Dezimalkomma', () => {
    setLang('en');
    expect(opt('Türkis')).toBe('Cyan');
    expect(opt('UTC+01:00 (Mitteleuropa Winter)')).toBe('UTC+01:00 (Central Europe winter)');
    expect(opt('55,2 Hz')).toBe('55.2 Hz');
    expect(opt('VOX')).toBe('VOX');
  });

  it('benennt Sprechgruppen fürs Funkgerät in der gewählten Sprache', () => {
    expect([tgName(4000, ['bm']), tgName(232, ['bm'])]).toEqual(['Trennen', 'Österreich']);
    setLang('en');
    expect([tgName(4000, ['bm']), tgName(232, ['bm']), tgName(2322, ['bm'])]).toEqual(['Disconnect', 'Austria', 'Salzburg']);
  });
});
