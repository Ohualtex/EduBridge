export const relations = ['<', '=', '>'];

function randomInteger(random, lower, upper) {
  return lower + Math.floor(random() * (upper - lower + 1));
}

export function createQuiz(random = Math.random) {
  const denominator = randomInteger(random, 5, 9);
  const numerator = randomInteger(random, 1, 3);
  const factor = randomInteger(random, 2, 3);
  const questions = [
    { left: [numerator, denominator], right: [numerator + 1, denominator] },
    { left: [numerator, denominator], right: [numerator, denominator + 2] },
    { left: [numerator, 4], right: [numerator * factor, 4 * factor] },
  ];
  return questions.map(({ left, right }) => random() < 0.5 ? { left: right, right: left } : { left, right });
}

export function formatFraction([numerator, denominator]) {
  return `${numerator}/${denominator}`;
}

function isProperFraction(value) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isInteger)) return false;
  const [numerator, denominator] = value;
  return numerator > 0 && numerator < denominator && denominator <= 12;
}

export function compareFractions(left, right) {
  const [a, b] = left;
  const [c, d] = right;
  const expected = a * d === c * b ? '=' : a * d < c * b ? '<' : '>';

  const sourceId = b === d ? 'same-denominator' : a === c ? 'same-numerator' : 'equivalent-fractions';
  const guidance = {
    'same-denominator': 'Paydalar aynı. İki kesrin payını karşılaştır.',
    'same-numerator': 'Paylar aynı. Aynı büyüklükteki bir bütünü daha az parçaya bölersen her parça nasıl değişir?',
    'equivalent-fractions': `İki kesri ${b * d} paydasına genişlet. Ortak paydada payları karşılaştır.`,
  };
  return { expected, sourceId, hint: guidance[sourceId] };
}

export function gradeAnswer({ left, right, answer }) {
  if (!isProperFraction(left) || !isProperFraction(right) || !relations.includes(answer)) {
    throw new TypeError('Invalid fraction or comparison sign.');
  }
  const result = compareFractions(left, right);
  return { correct: answer === result.expected, ...result };
}

export function createPractice(lesson) {
  if (lesson.practice.type === 'fraction-comparison') {
    const labels = { '<': 'Küçüktür', '=': 'Eşittir', '>': 'Büyüktür' };
    return createQuiz().map(({ left, right }) => ({
      prompt: `${formatFraction(left)} ? ${formatFraction(right)}`,
      options: relations.map((sign) => ({ text: sign, label: labels[sign], value: sign })),
      attempt: { left, right },
    }));
  }
  return lesson.practice.questions.map(({ id, prompt, options }) => ({
    prompt,
    options: options.map((text, value) => ({ text, label: text, value })),
    attempt: { questionId: id },
  }));
}

export function gradePractice(lesson, attempt) {
  if (lesson.practice.type === 'fraction-comparison') {
    const result = gradeAnswer(attempt);
    const comparison = `${formatFraction(attempt.left)} ${result.expected} ${formatFraction(attempt.right)}`;
    return { ...result, solution: comparison };
  }
  const question = lesson.practice.questions.find(({ id }) => id === attempt.questionId);
  const answer = attempt.answer;
  if (!question || !Number.isInteger(answer) || answer < 0 || answer >= question.options.length) {
    throw new TypeError('Invalid practice question or choice.');
  }
  return {
    correct: answer === question.answer,
    expected: question.answer,
    sourceId: question.sourceId,
    hint: question.hint,
    solution: question.options[question.answer],
  };
}
