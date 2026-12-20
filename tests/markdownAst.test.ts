import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdownAst, sanitizeHref } from '../src/lib/utils/markdownAst';

test('parseMarkdownAst parses headings, lists, blockquotes, tables, and fenced code blocks', () => {
  const md = [
    '# Analisis BTC',
    '',
    'Paragraf dengan **tebal**, *miring*, ~~coret~~, dan `EMA20`.',
    '',
    '> Catatan risiko wajib',
    '',
    '- Entry 1: 95000',
    '- Entry 2: 94200',
    '',
    '1. Cek BOS',
    '2. Cek FVG',
    '',
    '| Level | Harga |',
    '| :--- | ---: |',
    '| SL | 93000 |',
    '| TP1 | 98000 |',
    '',
    '```pine',
    '//@version=6',
    'plot(close)',
    '```',
  ].join('\n');

  const ast = parseMarkdownAst(md);
  assert.equal(ast[0].type, 'heading');
  assert.equal(ast[1].type, 'paragraph');
  assert.equal(ast[2].type, 'blockquote');
  assert.equal(ast[3].type, 'list');
  assert.equal(ast[3].ordered, false);
  assert.equal(ast[4].type, 'list');
  assert.equal(ast[4].ordered, true);
  assert.equal(ast[5].type, 'table');
  if (ast[5].type === 'table') {
    assert.equal(ast[5].headers.length, 2);
    assert.equal(ast[5].rows.length, 2);
  }
  assert.equal(ast[6].type, 'code');
  if (ast[6].type === 'code') {
    assert.equal(ast[6].lang, 'pine');
    assert.match(ast[6].value, /plot\(close\)/);
  }
});

test('sanitizeHref rejects dangerous javascript: and data: links', () => {
  assert.equal(sanitizeHref('https://example.com'), 'https://example.com');
  assert.equal(sanitizeHref('http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.equal(sanitizeHref('javascript:alert(1)'), null);
  assert.equal(sanitizeHref('data:text/html,<script>alert(1)</script>'), null);
});

test('parseMarkdownAst neutralizes XSS payloads as plain text nodes', () => {
  const ast = parseMarkdownAst('Halo [klik](javascript:alert(1)) <script>alert(1)</script>');
  assert.equal(ast.length, 1);
  assert.equal(ast[0].type, 'paragraph');
  if (ast[0].type === 'paragraph') {
    const hasLink = ast[0].children.some((n) => n.type === 'link');
    assert.equal(hasLink, false);
  }
});
