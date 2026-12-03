import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  parseVocabularyImport,
  parseVocabularyJson,
  parseVocabularyTxt,
  pickStudyWord,
} from '../src/studyCore.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('parses the upstream vocabulary.txt category / word-group format', () => {
  const text = [
    '自然地理',
    '+++',
    'atmosphere|n.|大气层；氛围|The approaching examination created a tense atmosphere on the campus|-',
    'jeopardise/jeopardize|v.|危害；危及|Your chances may be jeopardised|jeopardise sb.\'s life 危及某人生命',
    '---',
    'oxygen|n.|氧气|Hydrogen and Oxygen are gases|',
    '===',
    '时间日期',
    '+++',
    'dawn|n./v.|黎明；开端/破晓|We set sail at dawn|-',
  ].join('\n');

  const words = parseVocabularyTxt(text);
  assert.equal(words.length, 4);
  assert.deepEqual(words[0], {
    word: 'atmosphere',
    pos: 'n.',
    phonetic: '',
    meaning: '大气层；氛围',
    example: 'The approaching examination created a tense atmosphere on the campus',
    extra: '',
    category: '自然地理',
  });
  assert.equal(words[1].word, 'jeopardise / jeopardize');
  assert.equal(words[1].extra, "jeopardise sb.'s life 危及某人生命");
  assert.equal(words[3].category, '时间日期');
});

test('tolerates BOM, CRLF, blank lines, and missing trailing separators', () => {
  const text =
    '\uFEFF自然地理\r\n+++\r\natmosphere|n.|大气层；氛围|Example\r\n\r\n===\r\n\r\n时间日期\r\n+++\r\ndawn|n.|黎明|Dawn';
  const words = parseVocabularyTxt(text);
  assert.equal(words.length, 2);
  assert.equal(words[0].word, 'atmosphere');
  assert.equal(words[1].word, 'dawn');
  assert.equal(words[1].example, 'Dawn');
});

test('parses JSON arrays and the generated category-object shape', () => {
  const arrayJson = JSON.stringify([
    { word: 'atmosphere', pos: 'n.', meaning: '大气层；氛围', example: 'Example', extra: '' },
  ]);
  assert.equal(parseVocabularyJson(arrayJson).length, 1);

  const generatedShape = JSON.stringify({
    '01_自然地理': {
      label: '01_自然地理',
      words: [
        [
          {
            word: ['jeopardise', 'jeopardize'],
            pos: 'v.',
            phonetic: '/ˈdʒepədaɪz/',
            meaning: '危害；危及',
            example: 'Example',
            extra: '-',
          },
        ],
      ],
    },
  });
  const words = parseVocabularyJson(generatedShape);
  assert.equal(words.length, 1);
  assert.equal(words[0].word, 'jeopardise / jeopardize');
  assert.equal(words[0].phonetic, '/ˈdʒepədaɪz/');
  assert.equal(words[0].category, '自然地理');
});

test('parseVocabularyImport detects JSON by filename or content', () => {
  const json = JSON.stringify([
    { word: 'dawn', pos: 'n.', meaning: '黎明', example: '', extra: '' },
  ]);
  assert.equal(parseVocabularyImport(json, 'list.txt').length, 1);
  assert.equal(parseVocabularyImport(json, 'list.json').length, 1);
  assert.equal(parseVocabularyImport('atmosphere|n.|大气层；氛围|Example', 'list.txt').length, 1);
});

test('parseVocabularyImport accepts the generated vocabulary.js wrapper', () => {
  const generated = `/**
  * pos = part of speech
  */

const vocabulary = ${JSON.stringify({
    '01_自然地理': {
      label: '01_自然地理',
      words: [[{ word: ['atmosphere'], pos: 'n.', meaning: '大气层；氛围', example: 'Example' }]],
    },
  })}

export default vocabulary
`;
  const words = parseVocabularyImport(generated, 'vocabulary.js');
  assert.equal(words.length, 1);
  assert.equal(words[0].word, 'atmosphere');
  assert.equal(words[0].category, '自然地理');
});

test('sequential picking wraps and persists the cursor', () => {
  const words = [
    { word: 'a', pos: '', meaning: '', example: '', extra: '', category: '' },
    { word: 'b', pos: '', meaning: '', example: '', extra: '', category: '' },
    { word: 'c', pos: '', meaning: '', example: '', extra: '', category: '' },
  ];
  const first = pickStudyWord(words, 'sequential', { cursor: 0, lastIndex: -1 });
  assert.equal(first.word.word, 'a');
  assert.equal(first.next.cursor, 1);
  const wrapped = pickStudyWord(words, 'sequential', { cursor: 99, lastIndex: -1 });
  assert.equal(wrapped.word.word, 'a');
  assert.equal(wrapped.index, 0);
});

test('random picking never immediately repeats when alternatives exist', () => {
  const words = ['a', 'b', 'c', 'd'].map((word) => ({
    word,
    pos: '',
    meaning: '',
    example: '',
    extra: '',
    category: '',
  }));
  const sequence = [0.8, 0.5, 0.1, 0.2];
  let call = 0;
  const rand = () => sequence[call++ % sequence.length];
  const picked = pickStudyWord(words, 'random', { cursor: 0, lastIndex: 3 }, rand);
  assert.notEqual(picked.index, 3);
  assert.ok(picked.index >= 0 && picked.index < words.length);
});

test('bundled translate/vocabulary.txt parses into all 3674 words', () => {
  const text = fs.readFileSync(path.join(repoRoot, 'translate', 'vocabulary.txt'), 'utf8');
  const words = parseVocabularyTxt(text);
  assert.equal(words.length, 3674);
  assert.equal(words[0].word, 'atmosphere');
  assert.equal(words[0].pos, 'n.');
  assert.equal(words[0].meaning, '大气层；氛围');
  assert.ok(words.every((entry) => entry.word.length > 0));
  assert.ok(words.every((entry) => entry.category.length > 0));
});
