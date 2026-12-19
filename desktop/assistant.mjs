import { readFile } from 'node:fs/promises';
import { formatFraction, gradeAnswer } from './public/quiz.mjs';

export const lesson = JSON.parse(await readFile(new URL('../lessons/fractions.tr.json', import.meta.url), 'utf8'));

function words(text) {
  return text.toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function findSources(question) {
  const questionWords = words(question);
  const fractions = [...question.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)];
  const [left, right] = fractions;
  const numericSource = right && left[2] === right[2]
    ? 'same-denominator'
    : right && left[1] === right[1] ? 'same-numerator' : 'equivalent-fractions';
  return lesson.sections.map((section) => {
    let score = 0;
    for (const term of section.terms) {
      const termWords = words(term);
      if (questionWords.some((_, index) =>
        termWords.every((word, offset) => questionWords[index + offset]?.startsWith(word)))) {
        score += termWords.length ** 2;
      }
    }
    if (left && section.id === numericSource) score += 4;
    return { section, score };
  }).filter(({ score }) => score > 0)
    .sort((first, second) => second.score - first.score)
    .slice(0, 2)
    .map(({ section }) => section);
}

async function selectOption({ options, instruction, input, modelPort, signal }) {
  const response = await fetch(`http://127.0.0.1:${modelPort}/v1/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
    body: JSON.stringify({
      messages: [
        {
          role: 'system',
          content: `Türkçe konuşan bir ortaokul matematik asistanısın. ${instruction}
Seçeneklerden birinin id değerini döndür. Hiçbiri uygun değilse none döndür.
Seçenekler: ${JSON.stringify(options)}`,
        },
        { role: 'user', content: input },
      ],
      temperature: 0,
      max_tokens: 48,
      chat_template_kwargs: { enable_thinking: false },
      response_format: {
        type: 'json_object',
        schema: {
          type: 'object',
          properties: { id: { enum: [...options.map(({ id }) => id), 'none'] } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    }),
  });
  if (!response.ok) throw new Error('Yerel model isteği tamamlanamadı.');
  const completion = (await response.json()).choices?.[0];
  if (completion?.finish_reason !== 'stop') throw new Error('Yerel model yanıtı tamamlanamadı.');
  const { id } = JSON.parse(completion.message.content);
  if (id === 'none') return null;
  const selected = options.find((option) => option.id === id);
  if (!selected) throw new Error('Yerel model seçimi doğrulanamadı.');
  return selected;
}

export async function askQuestion(question, { modelPort, signal }) {
  const sources = findSources(question);
  if (sources.length === 0) return { kind: 'insufficient' };
  const selected = await selectOption({
    options: sources.map(({ id, title, text }) => ({ id, title, text })),
    instruction: 'Öğrencinin sorusunu yanıtlamaya yardımcı olan ders bölümünü seç.',
    input: question,
    modelPort,
    signal,
  });
  if (!selected) return { kind: 'insufficient' };
  const source = sources.find(({ id }) => id === selected.id);
  return { kind: 'answer', answer: selected.text, source };
}

export async function getFeedback(attempt, { modelPort, signal }) {
  let result;
  try {
    result = gradeAnswer(attempt);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { kind: 'invalid', message: error.message };
  }
  if (result.correct) return { kind: 'unnecessary' };
  const source = lesson.sections.find(({ id }) => id === result.sourceId);
  const selected = await selectOption({
    options: source.hints.map((text, index) => ({ id: `hint-${index + 1}`, text })),
    instruction: 'Bu yanlış cevap için öğrencinin uygulayabileceği en uygun ders ipucunu seç.',
    input: `${formatFraction(attempt.left)} ve ${formatFraction(attempt.right)} karşılaştırılıyor. Öğrencinin seçtiği işaret: ${attempt.answer}. Doğru işaret: ${result.expected}. Temel ipucu: ${result.hint}`,
    modelPort,
    signal,
  });
  return { kind: 'answer', answer: selected?.text ?? result.hint, source };
}
