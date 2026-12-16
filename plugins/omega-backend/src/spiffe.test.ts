import { domainChain, parseSpiffeId, placeSpiffeId } from './spiffe';

const domains = new Map([
  ['media', ''],
  ['media.news', 'media'],
  ['sports', ''],
]);

describe('parseSpiffeId', () => {
  it('splits a canonical ID', () => {
    expect(parseSpiffeId('spiffe://omega.local/media/news/web')).toEqual({
      trustDomain: 'omega.local',
      segments: ['media', 'news', 'web'],
    });
    expect(parseSpiffeId('spiffe://omega.local')).toEqual({
      trustDomain: 'omega.local',
      segments: [],
    });
  });

  it('accepts a long ID, as go-spiffe does', () => {
    expect(
      parseSpiffeId(`spiffe://omega.local/${'a'.repeat(4096)}`),
    ).toBeDefined();
  });

  it.each([
    'https://omega.local/media',
    'SPIFFE://omega.local/media',
    'spiffe://Omega.local/media',
    'spiffe://omega.local/media/',
    'spiffe://omega.local//media',
    'spiffe://omega.local/media/../sports',
    'spiffe://omega.local/./media',
    'spiffe://omega.local/media?x=1',
    'spiffe://omega.local:8080/media',
    'spiffe://user@omega.local/media',
    'spiffe:///media',
  ])('rejects %s', raw => {
    expect(parseSpiffeId(raw)).toBeUndefined();
  });
});

describe('placeSpiffeId', () => {
  const place = (raw: string) => placeSpiffeId(parseSpiffeId(raw)!, domains);

  it('picks the deepest domain whose labels prefix the path', () => {
    expect(place('spiffe://omega.local/media/news/web')).toBe('media.news');
    expect(place('spiffe://omega.local/media/sports/web')).toBe('media');
    expect(place('spiffe://omega.local/media')).toBe('media');
  });

  it('places nothing when no domain matches', () => {
    expect(place('spiffe://omega.local/payments/api')).toBeUndefined();
    expect(place('spiffe://omega.local')).toBeUndefined();
  });

  it('stops at a segment holding a dot, as omega does', () => {
    expect(place('spiffe://omega.local/media.news/web')).toBeUndefined();
    expect(place('spiffe://omega.local/media/news.v2/web')).toBe('media');
  });
});

describe('domainChain', () => {
  it('walks up to the top level', () => {
    expect(domainChain('media.news', domains)).toEqual(['media.news', 'media']);
    expect(domainChain('sports', domains)).toEqual(['sports']);
  });

  it('refuses a parent omega did not list', () => {
    expect(() => domainChain('a.b', new Map([['a.b', 'a']]))).toThrow(
      /no domain named "a"/,
    );
  });

  it('refuses a cycle', () => {
    expect(() =>
      domainChain(
        'a',
        new Map([
          ['a', 'b'],
          ['b', 'a'],
        ]),
      ),
    ).toThrow(/cycle/);
  });
});
