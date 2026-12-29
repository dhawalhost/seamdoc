import { describe, expect, it } from 'vitest';
import { canPersistTemplate } from './templateStorage';

describe('canPersistTemplate', () => {
  it('accepts ordinary templates and ones saved before files were kept', () => {
    expect(canPersistTemplate({ stylesXml: 'x'.repeat(400_000), docx: 'x'.repeat(200_000) })).toBe(
      true,
    );
    expect(canPersistTemplate({ stylesXml: 'x' })).toBe(true);
  });

  it('rejects templates that would exhaust local storage', () => {
    expect(canPersistTemplate({ stylesXml: 'x', docx: 'x'.repeat(3_000_000) })).toBe(false);
  });
});
