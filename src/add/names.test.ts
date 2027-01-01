import { expect, test } from 'vitest';
import { findProblems, freeName, kindOf, nameFromFile, type Checked } from './names';

test('a file name becomes a name in lower case by Turkish rules', () => {
  expect(nameFromFile('IŞIK_Hızı.mp3')).toBe('ışık hızı');
  expect(nameFromFile('İzmir  Marşı .M4A')).toBe('izmir marşı');
  expect(nameFromFile('ne var? "yok": *.opus')).toBe('ne var yok');
  expect(nameFromFile('no extension v1.2')).toBe('no extension v1.2');
  expect(nameFromFile('bir.iki.üç.wav')).toBe('bir.iki.üç');
});

test('letters of a Mac become one character', () => {
  expect(nameFromFile('ışık çay'.normalize('NFD') + '.mp3')).toBe('ışık çay');
});

test('files are sorted by what can be done with them', () => {
  const kind = (name: string, type = '') => kindOf({ name, type });
  expect(kind('a.mp3', 'audio/mpeg')).toBe('sound');
  expect(kind('a.mov', 'video/quicktime')).toBe('sound');
  expect(kind('recording')).toBe('sound');
  expect(kind('a.ZIP', 'application/x-zip-compressed')).toBe('zip');
  expect(kind('a.7z')).toBe('archive');
  expect(kind('a.rar', 'application/octet-stream')).toBe('archive');
  expect(kind('a.jpg', 'image/jpeg')).toBe('other');
});

test('a copy gets a free name', () => {
  expect(freeName('abi', new Set(['alo']))).toBe('abi');
  expect(freeName('abi', new Set(['abi', 'abi 2']))).toBe('abi 3');
});

const row = (id: number, name: string, more: Partial<Checked> = {}): Checked =>
  ({ id, name, aliases: [], bytes: 1000, seconds: 2, isEdited: false, onlyFades: false, isWithoutFades: false, isUnreadable: false, ...more });
const check = (rows: Checked[], taken: string[] = []) => {
  const problems = findProblems(rows, new Set(taken));
  return rows.map(({ id }) => problems.get(id)?.map(problem => `${problem.field}${problem.isBlocking ? '!' : ''}`).join(' ') ?? '');
};

test('names are checked in the form in which they are stored', () => {
  expect(check([row(1, 'ISPARTA'), row(2, '  '), row(3, 'a?b'), row(4, 'x'.repeat(101)), row(5, 'x'.repeat(100))], ['ısparta'])).toEqual(['name!', 'name!', 'name!', 'name!', '']);
  expect(check([row(1, 'Alo'), row(2, 'alo '), row(3, 'yok')])).toEqual(['name!', 'name!', '']);
  expect(check([row(1, 'a', { aliases: ['abi'] })], ['abi'])).toEqual(['aliases!']);
});

test('size and length count after the cut', () => {
  expect(check([row(1, 'a', { bytes: 60_000_000 }), row(2, 'b', { seconds: 601 }), row(3, 'c', { seconds: 600 }), row(4, 'd', { seconds: 5000 })])).toEqual(['sound!', 'sound!', '', 'sound!']);
});

test('a file that the browser can not read may still be added', () => {
  expect(check([row(1, 'a', { isUnreadable: true, seconds: null })])).toEqual(['sound']);
});

test('a long file that is only too large because of the fades can go as it is', () => {
  const text = (onlyFades: boolean) => findProblems([row(1, 'a', { bytes: 60_000_000, isEdited: true, onlyFades })], new Set()).get(1)![0].text;
  expect(text(true)).toContain('set both fades to 0');
  expect(text(false)).not.toContain('fades');
});
