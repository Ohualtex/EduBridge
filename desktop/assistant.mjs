import { getLesson } from './lessons.mjs';
import { compareFractions, formatFraction, gradePractice } from './public/quiz.mjs';

function words(text) {
  return text.toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function findAnswerCards(lesson, question) {
  const questionWords = words(question);
  return lesson.sections.flatMap((section) => section.answers.map((answer) => {
    let score = 0;
    for (const term of answer.terms) {
      const termWords = words(term);
      if (questionWords.some((_, index) =>
        termWords.every((word, offset) => questionWords[index + offset]?.startsWith(word)))) {
        score += termWords.length ** 2;
      }
    }
    return { answer, section, score };
  })).filter(({ score }) => score > 0)
    .sort((first, second) => second.score - first.score)
    .slice(0, 4);
}

function citation({ id, title }) {
  return { id, title };
}

export function answerFractionComparison(lesson, question) {
  if (lesson.practice.type !== 'fraction-comparison') return null;
  const fractions = [...question.matchAll(/(?<![\d.,/])([+−-]?\d+)\s*\/\s*([+−-]?\d+)(?![\d.,/])/gu)];
  if (!fractions.length) return null;
  const hasComparison = /hangisi|büyük|küçük|karşılaştır|eşit|[<>]/u.test(question.toLocaleLowerCase('tr'));
  if (fractions.length !== 2 || !hasComparison) return { kind: 'insufficient' };

  const [left, right] = fractions.map((match) => match.slice(1).map(Number));
  const isSupported = ([numerator, denominator]) =>
    Number.isSafeInteger(numerator) && numerator >= 0 && numerator <= 1_000_000 &&
    Number.isSafeInteger(denominator) && denominator > 0 && denominator <= 1_000_000;
  if (![left, right].every(isSupported)) return { kind: 'insufficient' };

  const { expected, hint, sourceId } = compareFractions(left, right);
  const equation = `${formatFraction(left)} ${expected} ${formatFraction(right)}.`;
  const wantsSmaller = /küçük/u.test(question.toLocaleLowerCase('tr')) &&
    !/büyük/u.test(question.toLocaleLowerCase('tr'));
  const larger = expected === '<' ? right : left;
  const smaller = expected === '<' ? left : right;
  const mainAnswer = expected === '='
    ? 'İki kesir eşittir.'
    : `${formatFraction(wantsSmaller ? smaller : larger)} daha ${wantsSmaller ? 'küçüktür' : 'büyüktür'}.`;
  return {
    kind: 'answer',
    answer: `${mainAnswer} ${equation} ${hint}`,
    source: citation(lesson.sections.find(({ id }) => id === sourceId)),
  };
}

export async function requestModelJson({ messages, schema, maxTokens, temperature = 0, repeatPenalty, modelPort, signal }) {
  const body = {
    messages,
    temperature,
    max_tokens: maxTokens,
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_object', schema },
  };
  if (typeof repeatPenalty === 'number') body.repeat_penalty = repeatPenalty;
  const response = await fetch(`http://127.0.0.1:${modelPort}/v1/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Local model request failed.');
  const completion = (await response.json()).choices?.[0];
  if (completion?.finish_reason !== 'stop') throw new Error('The local model did not finish its response.');
  return JSON.parse(completion.message.content);
}

async function selectOption({ options, instruction, input, modelPort, signal }) {
  const { id } = await requestModelJson({
    messages: [
      {
        role: 'system',
        content: `Türkçe konuşan bir ortaokul ders asistanısın. ${instruction}
Seçeneklerden birinin id değerini döndür. Hiçbiri uygun değilse none döndür.
Seçenekler: ${JSON.stringify(options)}`,
      },
      { role: 'user', content: input },
    ],
    schema: {
      type: 'object',
      properties: { id: { enum: [...options.map(({ id }) => id), 'none'] } },
      required: ['id'],
      additionalProperties: false,
    },
    maxTokens: 48,
    modelPort,
    signal,
  });
  if (id === 'none') return null;
  const selected = options.find((option) => option.id === id);
  if (!selected) throw new Error('The local model selected an unknown option.');
  return selected;
}

export async function askQuestion(question, { modelPort, signal, lesson = getLesson() }) {
  const comparison = answerFractionComparison(lesson, question);
  if (comparison) return comparison;

  const cards = findAnswerCards(lesson, question);
  if (cards.length === 0) return { kind: 'insufficient' };
  const selected = await selectOption({
    options: cards.map(({ answer }) => ({ id: answer.id, question: answer.question, text: answer.text })),
    instruction: 'Öğrencinin tam olarak sorduğu şeye cevap veren kısa kartı seç. Bir terimin ortak olması tek başına yeterli değil.',
    input: question,
    modelPort,
    signal,
  });
  if (!selected) return { kind: 'insufficient' };
  const card = cards.find(({ answer }) => answer.id === selected.id);
  return { kind: 'answer', answer: selected.text, source: citation(card.section) };
}

export async function getFeedback(attempt, { modelPort, signal, lesson = getLesson() }) {
  let result;
  try {
    result = gradePractice(lesson, attempt);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { kind: 'invalid', message: 'Geçersiz alıştırma yanıtı.' };
  }
  if (result.correct) return { kind: 'unnecessary' };
  const source = lesson.sections.find(({ id }) => id === result.sourceId);
  const options = source.hints.map((text, index) => ({ id: `hint-${index + 1}`, text }));
  const question = lesson.practice.type === 'fraction-comparison'
    ? `${formatFraction(attempt.left)} ve ${formatFraction(attempt.right)} karşılaştırılıyor. Öğrencinin seçimi: ${attempt.answer}.`
    : lesson.practice.questions.find(({ id }) => id === attempt.questionId).prompt;
  const selected = options.length === 0 ? null : await selectOption({
    options,
    instruction: 'Bu yanlış cevap için öğrencinin uygulayabileceği en uygun ders ipucunu seç.',
    input: `Soru: ${question} Doğru cevap: ${result.solution}. Temel ipucu: ${result.hint}`,
    modelPort,
    signal,
  });
  return { kind: 'answer', answer: selected?.text ?? result.hint, source: citation(source) };
}
