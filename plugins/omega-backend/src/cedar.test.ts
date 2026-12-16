import {
  type PrincipalSubject,
  principalScopeCovers,
  renderActionScope,
  renderScope,
  splitPolicySource,
  subjectKey,
} from './cedar';

const file = { id: 'media.cedar', kind: 'file' as const };
const stored = { id: 'block-web', kind: 'api' as const };

describe('splitPolicySource', () => {
  it('names policies by position and @id as omega does', () => {
    let text = '// header\n';
    for (let index = 0; index < 12; index++) {
      text += `permit(principal == Spiffe::"p${index}", action, resource);\n`;
    }
    text += '@id("named")\nforbid(principal, action, resource);\n';
    const policies = splitPolicySource(file, text);
    expect(policies.map(policy => policy.id)).toEqual([
      ...Array.from({ length: 12 }, (_, index) => `media::policy${index}`),
      'named',
    ]);
    expect(policies[10].text).toBe(
      'permit(principal == Spiffe::"p10", action, resource);',
    );
  });

  it('prefixes every id of a stored policy, @id included', () => {
    const policies = splitPolicySource(
      stored,
      'permit(principal, action, resource);\n@id("x") forbid(principal, action, resource);',
    );
    expect(policies.map(policy => policy.id)).toEqual([
      'api/block-web::policy0',
      'api/block-web::x',
    ]);
  });

  it('is not misled by a commented-out copy of a later policy', () => {
    const text = [
      '// permit(principal == Spiffe::"b", action, resource);',
      'permit(principal == Spiffe::"a", action, resource);',
      'permit(principal == Spiffe::"b", action, resource);',
    ].join('\n');
    const policies = splitPolicySource(file, text);
    expect(policies.map(policy => [policy.id, policy.json.principal])).toEqual([
      ['media::policy0', { op: '==', entity: { type: 'Spiffe', id: 'a' } }],
      ['media::policy1', { op: '==', entity: { type: 'Spiffe', id: 'b' } }],
    ]);
  });

  it('keeps identical policies apart', () => {
    const text =
      'permit(principal, action, resource);\npermit(principal, action, resource);';
    expect(splitPolicySource(file, text).map(policy => policy.id)).toEqual([
      'media::policy0',
      'media::policy1',
    ]);
  });

  it('places a policy whose text also occurs inside an earlier one', () => {
    const text = [
      '@id("first") permit(principal, action, resource);',
      'permit(principal, action, resource);',
    ].join('\n');
    expect(splitPolicySource(stored, text).map(policy => policy.id)).toEqual([
      'api/block-web::first',
      'api/block-web::policy1',
    ]);
  });

  it('refuses text that does not parse', () => {
    expect(() => splitPolicySource(file, 'permit(principal, action')).toThrow(
      /does not parse/,
    );
  });

  it('refuses a template', () => {
    expect(() =>
      splitPolicySource(
        file,
        'permit(principal == ?principal, action, resource);',
      ),
    ).toThrow(/template/);
  });
});

describe('principalScopeCovers', () => {
  const subject: PrincipalSubject = {
    spiffeId: 'spiffe://omega.local/media/news/web',
    ancestors: new Set([
      subjectKey('Domain', 'media.news'),
      subjectKey('Domain', 'media'),
      subjectKey('Group', 'media:oncall'),
    ]),
  };
  const scopeOf = (text: string) =>
    splitPolicySource(file, text)[0].json.principal;
  const covers = (principal: string, who = subject) =>
    principalScopeCovers(
      scopeOf(`permit(${principal}, action, resource);`),
      who,
    );

  it('covers the scopes that name the subject or an ancestor', () => {
    expect(covers('principal')).toBe(true);
    expect(
      covers('principal == Spiffe::"spiffe://omega.local/media/news/web"'),
    ).toBe(true);
    expect(
      covers('principal in Spiffe::"spiffe://omega.local/media/news/web"'),
    ).toBe(true);
    expect(covers('principal in Domain::"media"')).toBe(true);
    expect(covers('principal in Domain::"media.news"')).toBe(true);
    expect(covers('principal in Group::"media:oncall"')).toBe(true);
    expect(covers('principal is Spiffe')).toBe(true);
    expect(covers('principal is Spiffe in Domain::"media"')).toBe(true);
  });

  it('does not cover anything else', () => {
    expect(
      covers('principal == Spiffe::"spiffe://omega.local/media/news/cms"'),
    ).toBe(false);
    expect(covers('principal in Domain::"sports"')).toBe(false);
    expect(covers('principal in Group::"media:publishers"')).toBe(false);
    expect(covers('principal is User')).toBe(false);
    expect(covers('principal is Spiffe in Domain::"sports"')).toBe(false);
    expect(
      covers('principal == User::"spiffe://omega.local/media/news/web"'),
    ).toBe(false);
  });

  it('never covers a single-ID scope for a domain-only subject', () => {
    const domainOnly: PrincipalSubject = {
      ancestors: new Set([subjectKey('Domain', 'media')]),
    };
    expect(
      covers(
        'principal == Spiffe::"spiffe://omega.local/media/web"',
        domainOnly,
      ),
    ).toBe(false);
    expect(covers('principal in Domain::"media"', domainOnly)).toBe(true);
  });
});

describe('rendering', () => {
  it('renders scopes in Cedar syntax', () => {
    const [policy] = splitPolicySource(
      file,
      'permit(principal is Spiffe in Group::"media:oncall", action in [Action::"read", Action::"list"], resource == Doc::"a\\"b");',
    );
    expect(renderScope('principal', policy.json.principal)).toBe(
      'principal is Spiffe in Group::"media:oncall"',
    );
    expect(renderActionScope(policy.json.action)).toBe(
      'action in [Action::"read", Action::"list"]',
    );
    expect(renderScope('resource', policy.json.resource)).toBe(
      'resource == Doc::"a\\"b"',
    );
  });

  it('renders unconstrained and single scopes', () => {
    const [policy] = splitPolicySource(
      file,
      'permit(principal, action == Action::"read", resource in Folder::"f");',
    );
    expect(renderScope('principal', policy.json.principal)).toBe('principal');
    expect(renderActionScope(policy.json.action)).toBe(
      'action == Action::"read"',
    );
    expect(renderScope('resource', policy.json.resource)).toBe(
      'resource in Folder::"f"',
    );
  });
});
