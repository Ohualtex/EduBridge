import { readdir, readFile } from 'node:fs/promises';

const directory = new URL('../lessons/', import.meta.url);
const filenames = (await readdir(directory)).filter((name) => name.endsWith('.json')).sort();
const lessons = new Map();
const isId = (value) => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;

function uniqueIds(items) {
  return Array.isArray(items) && items.length > 0 &&
    items.every((item) => item && isId(item.id)) &&
    new Set(items.map(({ id }) => id)).size === items.length;
}

function validateLesson(lesson, filename) {
  if (lesson?.schemaVersion !== 1 || !isId(lesson.id) || lessons.has(lesson.id) ||
    ![lesson.subject, lesson.title, lesson.language, lesson.exampleQuestion].every(isText) ||
    !uniqueIds(lesson.sections)) {
    throw new Error(`Invalid lesson metadata: ${filename}`);
  }

  const answers = lesson.sections.flatMap((section) => section.answers ?? []);
  for (const section of lesson.sections) {
    if (![section.title, section.text].every(isText) || !uniqueIds(section.answers) ||
      !Array.isArray(section.hints) || !section.hints.every(isText)) {
      throw new Error(`Invalid section in ${filename}: ${section.id}`);
    }
  }
  if (!uniqueIds(answers) || answers.some((answer) =>
    ![answer.question, answer.text].every(isText) ||
    !Array.isArray(answer.terms) || answer.terms.length === 0 || !answer.terms.every(isText))) {
    throw new Error(`Invalid answer in ${filename}`);
  }

  const sectionIds = new Set(lesson.sections.map(({ id }) => id));
  if (lesson.practice?.type === 'fraction-comparison') {
    if (['same-denominator', 'same-numerator', 'equivalent-fractions'].every((id) => sectionIds.has(id))) return;
  } else if (lesson.practice?.type === 'multiple-choice') {
    const questions = lesson.practice.questions;
    if (uniqueIds(questions) && questions.every((question) =>
      sectionIds.has(question.sourceId) &&
      [question.prompt, question.hint].every(isText) &&
      Array.isArray(question.options) && question.options.length >= 2 && question.options.every(isText) &&
      Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length)) return;
  }
  throw new Error(`Invalid practice configuration in ${filename}`);
}

for (const filename of filenames) {
  const lesson = JSON.parse(await readFile(new URL(filename, directory), 'utf8'));
  validateLesson(lesson, filename);
  lessons.set(lesson.id, lesson);
}

export const defaultLessonId = 'fraction-comparisons';
export const lessonCatalog = Array.from(lessons.values(), ({ id, title, subject, language, exampleQuestion }) => ({
  id, title, subject, language, exampleQuestion,
}));

export function getLesson(id = defaultLessonId) {
  return lessons.get(id);
}
