/**
 * Tool schemas generated from Python code often start a `pattern` with a
 * global inline flag group such as `(?i)` or `(?s)`. Python accepts it, but
 * ECMAScript has no such syntax, so `new RegExp` throws and the whole tool
 * fails to convert.
 *
 * A leading group made of `i` and `s` is rewritten into an equivalent pattern
 * with no flags: a cased letter becomes a class of both cases and `.` becomes
 * `[\s\S]`. The result is plain ECMAScript, so it compiles on every supported
 * Node version and still translates to RE2. The scoped form `(?i:...)` would
 * be shorter, but Node 22 rejects it and the RE2 translator does not read it.
 *
 * Only a group at the very start is read, which is also the only place
 * Python 3.11+ accepts a global flag. Any other position or flag is left as
 * written and fails at conversion exactly as before.
 *
 * Case folding is simple folding: letters whose other case is one character,
 * and class ranges whose ends are ASCII letters of the same case. Letters
 * written as escapes (`\x41`) keep their exact case.
 */
const LEADING_FLAGS = /^\(\?([is]+)\)/;
const ASCII_LETTER = /^[A-Za-z]$/;
const HEX = /^[0-9A-Fa-f]+$/;

const otherCase = (char: string): string | undefined => {
  const lower = char.toLowerCase();
  const upper = char.toUpperCase();
  if (lower === upper || lower.length !== 1 || upper.length !== 1) {
    return undefined;
  }
  return char === lower ? upper : lower;
};

/** Length of the escape at `pattern[index] === '\\'`, backslash included. */
const escapeLength = (pattern: string, index: number): number => {
  const kind = pattern[index + 1];
  const closer = { p: '}', P: '}', u: '}', k: '>' }[kind ?? ''];
  const opener = kind === 'k' ? '<' : '{';
  if (closer !== undefined && pattern[index + 2] === opener) {
    const end = pattern.indexOf(closer, index + 3);
    return end === -1 ? 2 : end - index + 1;
  }
  if (kind === 'x' && HEX.test(pattern.slice(index + 2, index + 4))) {
    return 4;
  }
  if (kind === 'u' && HEX.test(pattern.slice(index + 2, index + 6))) {
    return 6;
  }
  if (kind === 'c' && ASCII_LETTER.test(pattern[index + 2] ?? '')) {
    return 3;
  }
  return 2;
};

/**
 * Rewrites the class at `pattern[index] === '['`. Under `(?i)` the other case
 * of each letter and same-case letter range is appended; `.` is already
 * literal inside a class. An unterminated class is returned as written so the
 * pattern still fails to compile.
 */
const readClass = (pattern: string, index: number, caseless: boolean): [string, number] => {
  let cursor = index + 1;
  const head = pattern[cursor] === '^' ? '[^' : '[';
  cursor += head.length - 1;

  let body = '';
  let added = '';
  while (cursor < pattern.length && pattern[cursor] !== ']') {
    const char = pattern[cursor];
    if (char === '\\') {
      const length = escapeLength(pattern, cursor);
      body += pattern.slice(cursor, cursor + length);
      cursor += length;
      continue;
    }
    const end = pattern[cursor + 2];
    if (pattern[cursor + 1] === '-' && end !== undefined && end !== ']' && end !== '\\') {
      body += pattern.slice(cursor, cursor + 3);
      const [from, to] = [otherCase(char), otherCase(end)];
      const sameCase = (char === char.toLowerCase()) === (end === end.toLowerCase());
      if (caseless && ASCII_LETTER.test(char) && ASCII_LETTER.test(end) && sameCase) {
        added += `${from}-${to}`;
      }
      cursor += 3;
      continue;
    }
    body += char;
    added += (caseless && otherCase(char)) || '';
    cursor++;
  }

  if (cursor >= pattern.length) {
    return [pattern.slice(index), pattern.length];
  }
  // A trailing unescaped `-` is a literal; appending after it would form a range.
  const trailingDash = body.endsWith('-') && !body.endsWith('\\-');
  const spelled = trailingDash ? `${body.slice(0, -1)}${added}-` : `${body}${added}`;
  return [`${head}${spelled}]`, cursor + 1];
};

/** Length of the group opener at `pattern[index] === '('` that must be copied as is. */
const groupOpenerLength = (pattern: string, index: number): number => {
  if (pattern[index + 1] !== '?') {
    return 1;
  }
  if (pattern[index + 2] === '<' && !'=!'.includes(pattern[index + 3] ?? '=')) {
    const end = pattern.indexOf('>', index + 3);
    return end === -1 ? 1 : end - index + 1; // a group name is not matched text
  }
  return pattern[index + 2] === '<' ? 4 : 3;
};

export const expandLeadingInlineFlags = (pattern: string): string => {
  const flags = LEADING_FLAGS.exec(pattern);
  if (flags === null) {
    return pattern;
  }
  const caseless = flags[1].includes('i');
  const dotAll = flags[1].includes('s');

  let result = '';
  let index = flags[0].length;
  while (index < pattern.length) {
    const char = pattern[index];
    if (char === '\\') {
      const length = escapeLength(pattern, index);
      result += pattern.slice(index, index + length);
      index += length;
    } else if (char === '[') {
      const [spelled, next] = readClass(pattern, index, caseless);
      result += spelled;
      index = next;
    } else if (char === '(') {
      const length = groupOpenerLength(pattern, index);
      result += pattern.slice(index, index + length);
      index += length;
    } else {
      const swapped = caseless ? otherCase(char) : undefined;
      result += char === '.' && dotAll ? '[\\s\\S]' : swapped ? `[${char}${swapped}]` : char;
      index++;
    }
  }
  return result;
};
