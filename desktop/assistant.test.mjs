import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askQuestion, findSources } from './assistant.mjs';
import { createQuiz, gradeAnswer } from './public/quiz.mjs';

test('matches fraction examples and rejects unrelated questions before calling the model', async () => {
  assert.equal(findSources('Paydalar eşitse 3/8 ile 5/8 nasıl karşılaştırılır?')[0].id, 'same-denominator');
  assert.equal(findSources('Ortak payda nasıl bulunur?')[0].id, 'equivalent-fractions');
  assert.equal(findSources('2/5 ve 2/7 hangisi?')[0].id, 'same-numerator');
  const result = await askQuestion('Merkür Güneş’e ne kadar uzak?', {
    modelPort: 1,
    signal: AbortSignal.abort(),
  });
  assert.deepEqual(result, { kind: 'insufficient' });
});

test('only displays sources supplied to the model', async (context) => {
  let sourceId = 'same-denominator';
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:8080/v1/chat/completions');
    const request = JSON.parse(options.body);
    assert.equal(request.chat_template_kwargs.enable_thinking, false);
    return Response.json({
      choices: [{
        finish_reason: 'stop',
        message: { content: JSON.stringify({ id: sourceId }) },
      }],
    });
  });
  const config = { modelPort: 8080, signal: new AbortController().signal };
  const question = 'Paydalar eşitse hangi kesir daha büyük olur?';
  const answer = await askQuestion(question, config);
  assert.equal(answer.source.id, 'same-denominator');
  assert.match(answer.answer, /payı büyük olan kesir daha büyüktür/);
  sourceId = 'invented-source';
  await assert.rejects(askQuestion(question, config), /doğrulanamadı/);
});

test('grades fraction comparisons exactly and chooses the relevant next step', () => {
  assert.deepEqual(gradeAnswer({ left: [2, 4], right: [6, 12], answer: '=' }), {
    correct: true,
    expected: '=',
    sourceId: 'equivalent-fractions',
    hint: 'İki kesri 48 paydasına genişlet. Ortak paydada payları karşılaştır.',
  });
  const wrong = gradeAnswer({ left: [2, 5], right: [2, 7], answer: '<' });
  assert.equal(wrong.correct, false);
  assert.equal(wrong.expected, '>');
  assert.equal(wrong.sourceId, 'same-numerator');
  assert.throws(() => gradeAnswer({ left: [1, 0], right: [1, 2], answer: '<' }), TypeError);
});

test('generates the three practice types within grading limits', () => {
  for (const random of [() => 0, () => 0.49, () => 0.99]) {
    assert.deepEqual(createQuiz(random).map((question) =>
      gradeAnswer({ ...question, answer: '=' }).sourceId,
    ), ['same-denominator', 'same-numerator', 'equivalent-fractions']);
  }
});
