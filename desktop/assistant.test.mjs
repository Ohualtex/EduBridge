import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { askQuestion, getFeedback } from './assistant.mjs';
import { chatReply, explainTestAnswer, generateTestQuestion } from './chat.mjs';
import { getLesson, lessonCatalog } from './lessons.mjs';
import { createPractice, createQuiz, gradeAnswer, gradePractice } from './public/quiz.mjs';

const offline = { modelPort: 1, signal: AbortSignal.abort() };

test('answers two questions using their own fractions even when the source is the same', async () => {
  const first = await askQuestion('3/8 ve 5/8 hangisi daha büyük?', offline);
  const second = await askQuestion('2/9 ve 7/9 hangisi daha büyük?', offline);
  assert.equal(first.source.id, 'same-denominator');
  assert.deepEqual(second.source, first.source);
  assert.match(first.answer, /^5\/8 daha büyüktür\. 3\/8 < 5\/8\./);
  assert.match(second.answer, /^7\/9 daha büyüktür\. 2\/9 < 7\/9\./);
  assert.match((await askQuestion('2/5 ile 2/7 hangisi daha küçük?', offline)).answer, /^2\/7 daha küçüktür/);
  assert.match((await askQuestion('2/3 ve 4/6 eşit mi?', offline)).answer, /^İki kesir eşittir/);
});

test('rejects unrelated and unsupported numeric questions before calling the model', async () => {
  const result = await askQuestion('Merkür Güneş’e ne kadar uzak?', offline);
  assert.deepEqual(result, { kind: 'insufficient' });
  for (const question of ['1/0 ile 2/3 hangisi büyük?', '1/2 ile 1/3 topla', '-1/2 ile 2/3 hangisi büyük?']) {
    assert.deepEqual(await askQuestion(question, offline), { kind: 'insufficient' });
  }
  assert.deepEqual(await askQuestion('Gölge neden oluşur?', offline), { kind: 'insufficient' });
});

test('returns a concise answer card and a source from the selected lesson', async (context) => {
  let answerId = 'compare-same-denominator';
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:8080/v1/chat/completions');
    const request = JSON.parse(options.body);
    assert.equal(request.chat_template_kwargs.enable_thinking, false);
    return Response.json({
      choices: [{
        finish_reason: 'stop',
        message: { content: JSON.stringify({ id: answerId }) },
      }],
    });
  });
  const config = { modelPort: 8080, signal: new AbortController().signal };
  const question = 'Paydalar eşitse hangi kesir daha büyük olur?';
  const answer = await askQuestion(question, config);
  assert.equal(answer.source.id, 'same-denominator');
  assert.match(answer.answer, /payı büyük olan kesir daha büyüktür/);
  assert.doesNotMatch(answer.answer, /Örneğin 5\/8/);
  answerId = 'why-shadows-form';
  const science = await askQuestion('Gölge neden oluşur?', { ...config, lesson: getLesson('light-and-shadows') });
  assert.equal(science.source.id, 'shadow-formation');
  assert.match(science.answer, /ışığı engeller/);
  await assert.rejects(askQuestion(question, config), /unknown option/);
});

test('loads each subject and grades authored science and Turkish exercises', async () => {
  const subjects = new Set(lessonCatalog.map(({ subject }) => subject));
  assert.deepEqual([...subjects].sort(), ['Fen bilimleri', 'Matematik', 'Türkçe']);
  assert.ok(lessonCatalog.every((item) => typeof item.exampleQuestion === 'string' && item.exampleQuestion.length > 0));
  for (const id of ['light-and-shadows', 'main-idea']) {
    const lesson = getLesson(id);
    const [question] = createPractice(lesson);
    const result = gradePractice(lesson, { ...question.attempt, answer: 0 });
    assert.equal(result.correct, true);
    assert.equal(result.solution, question.options[0].text);
    assert.deepEqual(await getFeedback({ ...question.attempt, answer: 0 }, { ...offline, lesson }),
      { kind: 'unnecessary' });
  }
  assert.equal((await getFeedback({ questionId: 'identify-topic', answer: 0 },
    { ...offline, lesson: getLesson('light-and-shadows') })).kind, 'invalid');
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

const shadow = { lessonId: 'light-and-shadows', id: 'shadow-size' };
const shadowQuote = 'Cisim perdeye yaklaştırılırsa gölgesi küçülür.';
const localModel = { modelPort: 8080, signal: new AbortController().signal };

function stubModel(context, reply) {
  context.mock.method(globalThis, 'fetch', async (_url, options) => Response.json({
    choices: [{
      finish_reason: 'stop',
      message: { content: JSON.stringify(reply(JSON.parse(options.body))) },
    }],
  }));
}

test('routes a question across lessons and includes the matching recent turn for a follow-up', async (context) => {
  stubModel(context, ({ messages }) => {
    assert.match(messages[0].content, /light-and-shadows\/shadow-size/);
    assert.deepEqual(messages.slice(1).map(({ role }) => role), ['user', 'assistant', 'user']);
    return { answer: 'Bu kez gölge küçülür.', source: 'light-and-shadows/shadow-size', quote: shadowQuote };
  });
  const reply = await chatReply({ question: 'Peki perdeye yaklaştırırsam?', previous: {
    question: 'Cismi fenere yaklaştırırsam gölgeye ne olur?', answer: 'Gölge büyür.', source: shadow,
  } }, localModel);
  assert.equal(reply.kind, 'answer');
  assert.equal(reply.source.lessonId, shadow.lessonId);
  assert.equal(reply.source.id, shadow.id);
  assert.deepEqual(await chatReply({ question: 'Merkür Güneş’e ne kadar uzak?' }, offline), { kind: 'insufficient' });
});

test('rejects a completion whose cited quote does not occur in the provided source', async (context) => {
  stubModel(context, () => ({ answer: 'Gölge kaybolur.', source: 'light-and-shadows/shadow-size', quote: 'Gölge tamamen kaybolur.' }));
  assert.equal((await chatReply({ question: 'Cismi perdeye yaklaştırırsam gölge ne olur?' }, localModel)).kind,
    'invalid-generation');
});

test('validates generated questions and retains the selected wrong answer in the feedback prompt', async (context) => {
  const question = { prompt: 'Kitap perdeye yaklaşırsa gölgesi nasıl değişir?', options: ['Büyür', 'Küçülür', 'Değişmez'],
    answer: 1, reason: 'Perdeye yaklaştıkça gölge küçülür.', quote: shadowQuote };
  let result = question;
  stubModel(context, ({ messages }) => {
    if (result === null) {
      const input = JSON.parse(messages.at(-1).content);
      assert.equal(input.chosen, 'Büyür');
      assert.equal(input.expected, 'Küçülür');
      return { answer: 'Perdeye yaklaştığında gölge daha küçük olur.', quote: shadowQuote };
    }
    return result;
  });
  const input = { topic: 'Gölgenin boyutu', source: shadow };
  assert.equal((await generateTestQuestion(input, localModel)).question.answer, 1);
  assert.equal((await generateTestQuestion({ ...input, previousQuestion: question.prompt }, localModel)).kind,
    'invalid-generation');
  result = { ...question, options: ['Büyür', 'büyür', 'Değişmez'] };
  assert.equal((await generateTestQuestion(input, localModel)).kind, 'invalid-generation');
  result = { ...question, options: ['Büyür', ' ', 'Değişmez'] };
  assert.equal((await generateTestQuestion(input, localModel)).kind, 'invalid-generation');
  result = null;
  assert.equal((await explainTestAnswer({ source: shadow, question: question.prompt,
    chosen: 'Büyür', expected: 'Küçülür' }, localModel)).kind, 'answer');
});

test('normalizes quoted excerpts, strips option labels, and retries quiz generation once', async (context) => {
  let calls = 0;
  stubModel(context, ({ temperature }) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(temperature, 0);
      return { prompt: 'Gölgenin boyutu', options: ['A) Aynı', 'B) Aynı', 'C) Farklı'], answer: 0, reason: 'Geçersiz.', quote: shadowQuote };
    }
    assert.equal(temperature, 0.25);
    return {
      prompt: 'Kitap perdeye yaklaşırsa gölge nasıl değişir?',
      options: ['A) Büyür', 'B. Küçülür', 'C) Değişmez'],
      answer: 1,
      reason: 'Perdeye yaklaşınca gölge küçülür.',
      quote: `Ders notu: “${shadowQuote}”`,
    };
  });
  const res = await generateTestQuestion({ topic: 'Gölgenin boyutu', source: shadow }, localModel);
  assert.equal(calls, 2);
  assert.equal(res.kind, 'question');
  assert.deepEqual(res.question.options, ['Büyür', 'Küçülür', 'Değişmez']);
  context.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ finish_reason: 'length', message: { content: '{}' } }],
  }));
  assert.equal((await generateTestQuestion({ topic: 'Gölgenin boyutu', source: shadow }, localModel)).kind,
    'invalid-generation');
});

test('matches section text beyond answer terms and answers general questions when online', async (context) => {
  stubModel(context, ({ messages }) => {
    if (messages[0].content.includes('Ders kaynakları:')) {
      assert.match(messages[0].content, /light-and-shadows\/shadow-size/);
      return { answer: 'Opak cisim kaynağı yaklaştıkça gölge büyür.', source: 'light-and-shadows/shadow-size', quote: 'opak cisim ışık kaynağına yaklaştırılırsa gölgesi büyür' };
    }
    return { answer: 'Hücre, canlıların temel yapı birimidir.' };
  });
  const grounded = await chatReply({ question: 'Opak cisim ışık kaynağına yaklaşınca ne olur?' }, localModel);
  assert.equal(grounded.kind, 'answer');
  assert.equal(grounded.source.id, 'shadow-size');

  const general = await chatReply({ question: 'Canlıların en küçük yapı birimi nedir?' }, localModel);
  assert.equal(general.kind, 'answer');
  assert.equal(general.general, true);
  assert.equal(general.source, undefined);
  assert.match(general.answer, /yapı birimidir/);
});

test('allows a question-shaped topic as the quiz prompt while still blocking repeats', async (context) => {
  const questionTopic = '3/8 ile 5/8 arasında hangisi daha büyük?';
  stubModel(context, () => ({
    prompt: questionTopic,
    options: ['3/8', '5/8', '4/8'],
    answer: 1,
    reason: 'Paydalar eşitken payı büyük olan kesir daha büyüktür.',
    quote: 'Paydalar eşitse parçalar aynı büyüklüktedir.',
  }));
  const first = await generateTestQuestion({
    topic: questionTopic,
    source: { lessonId: 'fraction-comparisons', id: 'same-denominator' },
  }, localModel);
  assert.equal(first.kind, 'question');
  const repeated = await generateTestQuestion({
    topic: questionTopic,
    previousQuestion: questionTopic,
    source: { lessonId: 'fraction-comparisons', id: 'same-denominator' },
  }, localModel);
  assert.equal(repeated.kind, 'invalid-generation');
});

test('resolves a lesson-level source reference without section id during quiz generation', async (context) => {
  stubModel(context, () => ({
    prompt: 'Sabit hızla 2 saatte 140 km giden araç 5 saatte kaç km gider?',
    options: ['280 km', '350 km', '420 km'],
    answer: 1,
    reason: 'Saatte 70 km hızla 5 saatte 350 km yol alınır.',
    quote: 'Doğru orantılı iki çokluktan biri artarken diğeri de aynı oranda artar.',
  }));
  const res = await generateTestQuestion({
    topic: 'Doğru orantı',
    source: { lessonId: 'linear-equations' },
  }, localModel);
  assert.equal(res.kind, 'question');
  assert.equal(res.question.source.id, 'direct-proportion');
});

test('retries explainTestAnswer once when the first explanation fails quote validation', async (context) => {
  let calls = 0;
  stubModel(context, ({ temperature }) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(temperature, 0);
      return { answer: 'Yanlış.', quote: 'Ders notunda olmayan sahte alıntı.' };
    }
    assert.equal(temperature, 0.25);
    return { answer: 'Büyür seçeneği fener için geçerlidir; perdeye yaklaşınca gölge küçülür.', quote: shadowQuote };
  });
  const res = await explainTestAnswer({
    source: shadow,
    question: 'Kitap perdeye yaklaşırsa gölge nasıl değişir?',
    chosen: 'Büyür',
    expected: 'Küçülür',
  }, localModel);
  assert.equal(calls, 2);
  assert.equal(res.kind, 'answer');
});

test('allows single-character numeric options in generated test questions', async (context) => {
  stubModel(context, () => ({
    prompt: 'Tabanları aynı üslü ifadeler çarpılırken 2 üssü 3 ile 2 üssü 2’nin yeni üssü kaç olur?',
    options: ['A) 5', 'B) 6', 'C) 8'],
    answer: 0,
    reason: 'Üsler toplanır: 3 + 2 = 5.',
    quote: 'Tabanları aynı olan üslü ifadeler çarpılırken üsler toplanır ve ortak tabana üs olarak yazılır.',
  }));
  const res = await generateTestQuestion({ topic: 'Üslü ifadeler' }, localModel);
  assert.equal(res.kind, 'question');
  assert.deepEqual(res.question.options, ['5', '6', '8']);
});

test('routes every lesson exampleQuestion to its own lesson and grades all multiple-choice lessons', async (context) => {
  assert.equal(lessonCatalog.length, 24);
  for (const meta of lessonCatalog) {
    const lesson = getLesson(meta.id);
    if (lesson.practice.type === 'multiple-choice') {
      const [practice] = createPractice(lesson);
      const graded = gradePractice(lesson, { ...practice.attempt, answer: practice.options[0].value });
      assert.equal(typeof graded.correct, 'boolean', `Expected grading result for ${meta.id}`);
    }
    let routedToOwn = false;
    context.mock.method(globalThis, 'fetch', async (_url, options) => {
      const { messages } = JSON.parse(options.body);
      const match = messages[0].content.match(/Ders kaynakları: (\[.*\])/);
      assert.ok(match, `Expected grounded sources for ${meta.id} (${meta.exampleQuestion})`);
      const candidates = JSON.parse(match[1]);
      const own = candidates.find((entry) => entry.id.startsWith(`${meta.id}/`));
      assert.ok(own, `Expected ${meta.id} in candidates for "${meta.exampleQuestion}", got ${candidates.map((c) => c.id)}`);
      routedToOwn = true;
      const [, sectionId] = own.id.split('/');
      const section = lesson.sections.find(({ id }) => id === sectionId);
      return Response.json({
        choices: [{
          finish_reason: 'stop',
          message: { content: JSON.stringify({ answer: 'Örnek yanıt.', source: own.id, quote: section.text.slice(0, 48) }) },
        }],
      });
    });
    const reply = await chatReply({ question: meta.exampleQuestion }, localModel);
    assert.equal(reply.kind, 'answer');
    assert.equal(reply.source?.lessonId, meta.id);
    if (meta.id !== 'fraction-comparisons') assert.equal(routedToOwn, true);
  }
});

test('rejects malformed chat, quiz, and feedback inputs before calling the model', async () => {
  assert.equal((await chatReply({ question: ' ' }, offline)).kind, 'invalid');
  assert.equal((await generateTestQuestion({ topic: 'a' }, offline)).kind, 'invalid');
  assert.equal((await explainTestAnswer({
    source: shadow,
    question: 'Soru?',
    chosen: 'Aynı',
    expected: 'aynı',
  }, offline)).kind, 'invalid');
});

test('keeps index.html IDs aligned with app.mjs and avoids duplicate IDs', async () => {
  const html = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('./public/app.mjs', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const htmlIds = new Set(ids);
  for (const match of app.matchAll(/byId\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(htmlIds.has(match[1]), `Missing #${match[1]} in index.html`);
  }
});

test('retries chatReply once with repeat penalty when first attempt hits length limit', async (context) => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    const req = JSON.parse(options.body);
    calls += 1;
    if (calls === 1) {
      assert.equal(req.temperature, 0);
      return Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] });
    }
    assert.equal(req.temperature, 0.25);
    assert.equal(req.repeat_penalty, 1.12);
    return Response.json({
      choices: [{
        finish_reason: 'stop',
        message: { content: JSON.stringify({ answer: 'Gölge cismin arkasında oluşur.', source: 'light-and-shadows/shadow-formation', quote: 'Işık geçirmeyen bir cisim ışığın önüne konduğunda, cismin arkasındaki bazı noktalara doğrudan ışık ulaşmaz.' }) },
      }],
    });
  });
  const res = await chatReply({ question: 'Gölge nerede oluşur?' }, localModel);
  assert.equal(calls, 2);
  assert.equal(res.kind, 'answer');
  assert.equal(res.source.id, 'shadow-formation');
});
