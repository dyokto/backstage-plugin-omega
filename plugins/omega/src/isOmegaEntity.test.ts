import { isOmegaEntity } from './isOmegaEntity';
import { webEntity } from './testUtils';

const withAnnotations = (annotations: Record<string, string>) => ({
  ...webEntity,
  metadata: { ...webEntity.metadata, annotations },
});

describe('isOmegaEntity', () => {
  it('accepts either annotation', () => {
    expect(
      isOmegaEntity(
        withAnnotations({
          'dyokto.github.io/omega-spiffe-id': 'spiffe://td/a',
        }),
      ),
    ).toBe(true);
    expect(
      isOmegaEntity(
        withAnnotations({ 'dyokto.github.io/omega-domain': 'media' }),
      ),
    ).toBe(true);
  });

  it('refuses an entity without them, or with blank values', () => {
    expect(isOmegaEntity(withAnnotations({}))).toBe(false);
    expect(
      isOmegaEntity(withAnnotations({ 'dyokto.github.io/omega-domain': '  ' })),
    ).toBe(false);
    expect(isOmegaEntity({ ...webEntity, metadata: { name: 'x' } })).toBe(
      false,
    );
  });
});
