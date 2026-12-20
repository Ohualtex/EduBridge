import { answerFractionComparison, findAnswerCards, requestModelJson } from './assistant.mjs';
import { defaultLessonId, getLesson, lessonCatalog } from './lessons.mjs';

const insufficient = { kind: 'insufficient' };
const invalid = { kind: 'invalid', message: 'İstek okunamadı. Tekrar dene.' };
const invalidGeneration = { kind: 'invalid-generation', message: 'Yerel model kullanılabilir bir yanıt hazırlayamadı. Tekrar dene.' };
const text = { type: 'string' };
const tutor = 'Türkçe konuşan bir ortaokul öğretmenisin. Kısa, anlaşılır ve verilen ders metnine bağlı kal.';
const followUp = /^(peki|bunu|peki ya|böyle|bir örnek|başka (bir )?örnek|daha (basit|sade)|neden\??$)|anlatır mısın|ne demek/u;

function boundedText(value, max) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.length <= max ? trimmed : '';
}

function normalize(value) {
  return value.normalize('NFC').toLocaleLowerCase('tr').replace(/\s+/gu, ' ').trim();
}

function objectSchema(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

function sourceFor(lesson, section) {
  return { lessonId: lesson.id, id: section.id, title: section.title, subject: lesson.subject };
}

function findSource(reference) {
  const lesson = typeof reference?.lessonId === 'string' && getLesson(reference.lessonId);
  if (!lesson) return null;
  if (typeof reference.id !== 'string') return { lesson, section: lesson.sections[0] };
  const section = lesson.sections.find(({ id }) => id === reference.id);
  return section ? { lesson, section } : null;
}

function key({ lesson, section }) {
  return `${lesson.id}/${section.id}`;
}

const stopWords = new Set(['bir', 'bu', 'da', 'de', 'gibi', 'hangi', 'ile', 'için', 'kadar', 'mi', 'mı', 'mu', 'mü', 'nasıl', 'ne', 'neden', 'nedir', 'niye', 'olan', 'peki', 've', 'ya']);

function contentWords(value) {
  return (normalize(value).match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 3 && !stopWords.has(word));
}

function sectionTextScore(section, queryWords) {
  if (!queryWords.length) return 0;
  const targetWords = contentWords(`${section.title} ${section.text}`);
  let score = 0;
  for (const word of queryWords) {
    const prefix = word.slice(0, Math.min(5, word.length));
    if (targetWords.some((candidate) => candidate.startsWith(prefix) || word.startsWith(candidate.slice(0, Math.min(5, candidate.length))))) {
      score += 1;
    }
  }
  return score;
}

function rankSources(topic) {
  const queryWords = contentWords(topic);
  const candidates = lessonCatalog.flatMap(({ id }) => {
    const lesson = getLesson(id);
    const cardScores = new Map();
    for (const { section, score } of findAnswerCards(lesson, topic)) {
      cardScores.set(section.id, Math.max(cardScores.get(section.id) ?? 0, score));
    }
    return lesson.sections.map((section) => {
      const cardScore = cardScores.get(section.id) ?? 0;
      const textScore = sectionTextScore(section, queryWords);
      const relevant = cardScore > 0 || textScore >= 2 || (queryWords.length === 1 && textScore >= 1);
      return { lesson, section, score: relevant ? cardScore + textScore : 0 };
    }).filter(({ score }) => score > 0);
  });
  const sources = new Map();
  for (const candidate of candidates.sort((first, second) => second.score - first.score)) {
    if (!sources.has(key(candidate))) sources.set(key(candidate), candidate);
  }
  return [...sources.values()].slice(0, 3);
}

function supportedQuote(quote, section) {
  if (typeof quote !== 'string') return false;
  const cleaned = quote.trim().replace(/^ders notu:\s*/iu, '').replace(/^[“"«']+|[”"»']+$/gu, '');
  const excerpt = normalize(cleaned);
  return excerpt.length >= 12 && normalize(section.text).includes(excerpt);
}

function cleanOption(option, max) {
  if (typeof option !== 'string') return '';
  const trimmed = option.replace(/^\s*(?:[A-Da-d]|[1-4])\s*[).:\-]\s+/u, '').trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : '';
}

function sourceMaterial(sources) {
  return JSON.stringify(sources.map((source) => ({ id: key(source), text: source.section.text })));
}

async function generalReply({ question, previousQuestion, previousAnswer }, config) {
  if (config.signal?.aborted) return insufficient;
  const messages = [{
    role: 'system',
    content: 'Türkçe konuşan, saygılı ve yardımsever bir ortaokul öğretmenisin. Kısa ve doğal yanıt ver.',
  }];
  if (previousQuestion && previousAnswer) {
    messages.push({ role: 'user', content: previousQuestion }, { role: 'assistant', content: previousAnswer });
  }
  messages.push({ role: 'user', content: question });
  const result = await requestModelJson({
    ...config,
    messages,
    schema: objectSchema({ answer: text }),
    maxTokens: 180,
    temperature: 0.2,
  });
  const answer = boundedText(result?.answer, 500);
  return answer ? { kind: 'answer', answer, general: true } : invalidGeneration;
}

export async function chatReply(input, config) {
  const question = boundedText(input.question, 300);
  if (!question) return invalid;

  const math = getLesson(defaultLessonId);
  const comparison = answerFractionComparison(math, question);
  if (comparison) {
    return comparison.kind === 'answer'
      ? { ...comparison, source: { ...comparison.source, lessonId: math.id, subject: math.subject } }
      : comparison;
  }

  const previousQuestion = boundedText(input.previous?.question, 300);
  const previousAnswer = boundedText(input.previous?.answer, 500);
  const priorSource = previousQuestion && previousAnswer && findSource(input.previous.source);
  const matched = rankSources(question);
  const includesContext = priorSource && followUp.test(normalize(question)) &&
    (!matched.length || matched.some((source) => source.lesson.id === priorSource.lesson.id));
  const sources = includesContext
    ? [priorSource, ...matched.filter((source) => key(source) !== key(priorSource))].slice(0, 3)
    : matched;
  if (!sources.length) return generalReply({ question, previousQuestion, previousAnswer }, config);

  const messages = [{
    role: 'system',
    content: `${tutor} En çok üç kısa cümle yaz. answer alanına yanıtı, source alanına ders kaynağının kimliğini yaz. quote alanına cevabı destekleyen metni kaynaktan aynen kopyala. Kaynak soruyu karşılamıyorsa source alanına none, quote alanına boş metin yaz.\nDers kaynakları: ${sourceMaterial(sources)}`,
  }];
  if (includesContext) {
    messages.push({ role: 'user', content: previousQuestion }, { role: 'assistant', content: previousAnswer });
  }
  messages.push({ role: 'user', content: question });
  const schema = objectSchema({ answer: text, source: { enum: [...sources.map(key), 'none'] }, quote: text });
  for (const { temperature, repeatPenalty } of [{ temperature: 0 }, { temperature: 0.25, repeatPenalty: 1.12 }]) {
    let result;
    try {
      result = await requestModelJson({
        ...config,
        messages,
        schema,
        maxTokens: 260,
        temperature,
        repeatPenalty,
      });
    } catch (error) {
      if (error?.message === 'The local model did not finish its response.' && !config.signal?.aborted) {
        continue;
      }
      throw error;
    }
    if (result?.source === 'none') return generalReply({ question, previousQuestion, previousAnswer }, config);
    const answer = boundedText(result?.answer, 500);
    const selected = sources.find((source) => key(source) === result?.source);
    if (answer && selected && supportedQuote(result.quote, selected.section)) {
      return { kind: 'answer', answer, source: sourceFor(selected.lesson, selected.section) };
    }
  }
  return invalidGeneration;
}

const questionSchema = objectSchema({
  prompt: text,
  options: { type: 'array', items: text, minItems: 3, maxItems: 3 },
  answer: { enum: [0, 1, 2] },
  reason: text,
  quote: text,
});

export async function generateTestQuestion(input, config) {
  const topic = boundedText(input.topic, 300);
  if (!topic) return invalid;
  const previousQuestion = boundedText(input.previousQuestion, 240);
  const matchedInLesson = input.source?.lessonId && typeof input.source.id !== 'string'
    ? rankSources(topic).find((candidate) => candidate.lesson.id === input.source.lessonId)
    : null;
  const source = matchedInLesson ?? (input.source ? findSource(input.source) : rankSources(topic)[0]);
  if (!source) return insufficient;
  const { lesson, section } = source;
  const attempts = input.retry === true
    ? [{ temperature: 0.25, repeatPenalty: 1.12 }, { temperature: 0.4, repeatPenalty: 1.15 }]
    : [{ temperature: 0 }, { temperature: 0.25, repeatPenalty: 1.12 }];
  const topicIsQuestion = topic.endsWith('?');
  for (const { temperature, repeatPenalty } of attempts) {
    let result;
    try {
      result = await requestModelJson({
        ...config,
        messages: [
          {
            role: 'system',
            content: `${tutor} Tek başına anlaşılır bir çoktan seçmeli soru yaz; verilmeyen bir şekle veya parçaya gönderme yapma. prompt alanı gerçek bir soru, options üç farklı kısa seçenek, answer doğru seçeneğin sıfırdan başlayan numarası, reason tek cümlelik gerekçe, quote doğru cevabı destekleyen ders notundan aynen alınan bir cümle olsun.\nDers notu: ${section.text}`,
          },
          { role: 'user', content: JSON.stringify({ topic, previousQuestion }) + '\nAynı soru tekrar yazılmasın.' },
        ],
        schema: questionSchema,
        maxTokens: 512,
        temperature,
        repeatPenalty,
      });
    } catch (error) {
      if (error?.message === 'The local model did not finish its response.' && !config.signal?.aborted) {
        continue;
      }
      throw error;
    }
    const prompt = boundedText(result?.prompt, 240);
    const reason = boundedText(result?.reason, 280);
    const options = Array.isArray(result?.options) ? result.options.map((option) => cleanOption(option, 140)) : [];
    const uniqueOptions = new Set(options.map((option) => normalize(option).replace(/[.!?…]+$/u, '')));
    const repeatsPrevious = previousQuestion && normalize(prompt) === normalize(previousQuestion);
    const echoesNonQuestionTopic = !topicIsQuestion && normalize(prompt) === normalize(topic);
    if (prompt && reason && !repeatsPrevious && !echoesNonQuestionTopic &&
        options.length === 3 && options.every(Boolean) && uniqueOptions.size === 3 &&
        [0, 1, 2].includes(result.answer) && supportedQuote(result.quote, section)) {
      return { kind: 'question', question: { prompt, options, answer: result.answer, source: sourceFor(lesson, section) } };
    }
  }
  return invalidGeneration;
}

export async function explainTestAnswer(input, config) {
  const source = findSource(input.source);
  const question = boundedText(input.question, 240);
  const chosen = boundedText(input.chosen, 140);
  const expected = boundedText(input.expected, 140);
  if (!source || !question || !chosen || !expected || normalize(chosen) === normalize(expected)) return invalid;
  const attempts = [{ temperature: 0 }, { temperature: 0.25, repeatPenalty: 1.12 }];
  for (const { temperature, repeatPenalty } of attempts) {
    let result;
    try {
      result = await requestModelJson({
        ...config,
        messages: [
          {
            role: 'system',
            content: `${tutor} Öğrencinin seçtiği “${chosen}” cevabı yanlıştır; doğru cevap “${expected}” seçeneğidir. “${chosen}” seçeneğinin neden yanlış olduğunu ve doğru cevabın neden “${expected}” olduğunu answer alanında iki kısa cümleyle açıkla. quote alanına açıklamayı destekleyen metni ders notundan aynen kopyala.\nDers notu: ${source.section.text}`,
          },
          { role: 'user', content: JSON.stringify({ question, chosen, expected }) },
        ],
        schema: objectSchema({ answer: text, quote: text }),
        maxTokens: 260,
        temperature,
        repeatPenalty,
      });
    } catch (error) {
      if (error?.message === 'The local model did not finish its response.' && !config.signal?.aborted) {
        continue;
      }
      throw error;
    }
    const answer = boundedText(result?.answer, 500);
    if (answer && supportedQuote(result.quote, source.section)) {
      return { kind: 'answer', answer, source: sourceFor(source.lesson, source.section) };
    }
  }
  return invalidGeneration;
}
