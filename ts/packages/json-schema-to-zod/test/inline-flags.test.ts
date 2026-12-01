import { describe, expect, it } from 'vitest';

import { InvalidPatternError } from '../src/index';
import { MAX_PATTERN_LENGTH, compilePattern } from '../src/utils/compile-pattern';
import { expandLeadingInlineFlags } from '../src/utils/inline-flags';
import { builders } from './support/builders';

const compile = (pattern: string) => compilePattern('pattern', pattern, { path: [] });

describe('expandLeadingInlineFlags', () => {
  it('leaves patterns without a leading flag group unchanged', () => {
    for (const pattern of ['^[a-z]+$', '(?:a|b)', '(?<year>\\d{4})', '^(?i)a', 'a(?i)']) {
      expect(expandLeadingInlineFlags(pattern)).toBe(pattern);
    }
  });

  it('leaves flags it cannot express unchanged, so they still fail at compile time', () => {
    for (const pattern of ['(?x)a b', '(?m)^a$', '(?im)a', '(?a)\\w', '(?L)a']) {
      expect(expandLeadingInlineFlags(pattern)).toBe(pattern);
    }
  });

  it('spells (?i) as explicit case classes', () => {
    expect(expandLeadingInlineFlags('(?i)^(asc|desc)$')).toBe('^([aA][sS][cC]|[dD][eE][sS][cC])$');
  });

  it('adds the other case to class members and same-case letter ranges', () => {
    expect(expandLeadingInlineFlags('(?i)[a-cx_0-9]')).toBe('[a-cx_0-9A-CX]');
    expect(expandLeadingInlineFlags('(?i)[^A-Z]')).toBe('[^A-Za-z]');
  });

  it('spells (?s) as a dot that also matches line terminators', () => {
    expect(expandLeadingInlineFlags('(?s)^a.b$')).toBe('^a[\\s\\S]b$');
    expect(expandLeadingInlineFlags('(?s)[.]')).toBe('[.]');
  });

  it('does not touch escapes, group names or quantifiers', () => {
    expect(expandLeadingInlineFlags('(?i)\\d\\w\\x4F\\u00e9\\u{1F600}\\p{L}\\k<n>')).toBe(
      '\\d\\w\\x4F\\u00e9\\u{1F600}\\p{L}\\k<n>'
    );
    expect(expandLeadingInlineFlags('(?i)(?<name>a){2,3}(?=b)(?<!c)')).toBe(
      '(?<name>[aA]){2,3}(?=[bB])(?<![cC])'
    );
  });
});

describe('compilePattern with a leading inline flag group', () => {
  it('matches case-insensitively under (?i)', () => {
    const regex = compile('(?i)^(asc|desc)$');
    expect(['asc', 'ASC', 'Desc'].map(input => regex.test(input))).toEqual([true, true, true]);
    expect(regex.test('ascending')).toBe(false);
  });

  it('lets . cross newlines under (?s)', () => {
    const regex = compile('(?s)^\\s*(\\S.*\\S|\\S)\\s*$');
    expect(regex.test('first line\nsecond line')).toBe(true);
    expect(regex.test('   ')).toBe(false);
  });

  it('applies both flags from one group', () => {
    const regex = compile('(?is)^a.b$');
    expect(regex.test('A\nB')).toBe(true);
  });

  it('keeps the linear-time matcher for the rewritten pattern', () => {
    expect(compile('(?i)^(seed|series a)$').matcher.kind).toBe('linear');
  });

  it('applies the length cap to the pattern as written, not the expansion', () => {
    const pattern = `(?i)^${'a'.repeat(MAX_PATTERN_LENGTH - 10)}$`;
    expect(() => compile(pattern)).not.toThrow();
  });

  it('reports the pattern as written when the rest of it is invalid', () => {
    try {
      compile('(?i)(');
      throw new Error('expected conversion to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidPatternError);
      expect((error as InvalidPatternError).pattern).toBe('(?i)(');
    }
  });

  it('still rejects a flag group that is not at the start', () => {
    expect(() => compile('^(?i)(subscribed|pending)$')).toThrow(InvalidPatternError);
  });
});

describe.each(builders)('jsonSchemaToZod with inline regex flags ($name)', builder => {
  it('converts a tool schema whose pattern starts with (?i)', () => {
    const schema = builder.convert({
      type: 'object',
      properties: { order: { type: 'string', pattern: '(?i)^(asc|desc)$' } },
      required: ['order'],
    });
    expect(schema.safeParse({ order: 'DESC' }).success).toBe(true);
    expect(schema.safeParse({ order: 'sideways' }).success).toBe(false);
  });
});
