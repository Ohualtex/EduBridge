import { createQuiz, formatFraction, gradeAnswer, relations } from './quiz.mjs';

const form = document.querySelector('#question-form');
const questionInput = document.querySelector('#question');
const askButton = document.querySelector('#ask-button');
const answerOutput = document.querySelector('#answer');
const notes = document.querySelector('#notes');
const quizOutput = document.querySelector('#quiz');
const progressLabel = document.querySelector('#progress');
const progressKey = 'edubridge.fraction-comparisons.v1';
let progress = readProgress();

function paragraph(text) {
  const element = document.createElement('p');
  element.textContent = text;
  return element;
}

function readProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    if (Number.isSafeInteger(saved?.answered) && Number.isSafeInteger(saved?.correct) &&
      saved.correct >= 0 && saved.answered >= saved.correct) return saved;
  } catch {
    // A device with storage disabled can still use the lesson.
  }
  return { answered: 0, correct: 0 };
}

function showProgress() {
  progressLabel.textContent = progress.answered === 0
    ? 'Bu cihazda henüz bir soru yanıtlanmadı.'
    : `Bu cihazda ${progress.answered} sorudan ${progress.correct} doğru.`;
}

function recordAnswer(correct) {
  progress = { answered: progress.answered + 1, correct: progress.correct + Number(correct) };
  try {
    localStorage.setItem(progressKey, JSON.stringify(progress));
  } catch {
    // The current session remains usable without persisted progress.
  }
  showProgress();
}

async function post(path, value) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value),
    });
    return await response.json();
  } catch {
    return { message: 'Yerel uygulamaya ulaşılamadı. Sayfayı yeniden açıp tekrar dene.' };
  }
}

function sourceLink(source) {
  const link = document.createElement('a');
  link.href = `#note-${source.id}`;
  link.textContent = `Ders notu · ${source.title}`;
  link.addEventListener('click', () => {
    const detail = document.getElementById(`note-${source.id}`);
    if (detail) detail.open = true;
  });
  return link;
}

function showModelResult(element, result) {
  if (result.kind === 'answer') {
    element.replaceChildren(paragraph(result.answer), sourceLink(result.source));
  } else if (result.kind === 'insufficient') {
    element.replaceChildren(paragraph('Bu ders paketinde soruyu yanıtlamak için yeterli bilgi yok.'));
  } else {
    element.replaceChildren(paragraph(result.message ?? 'Yerel model şu anda ipucu üretemedi.'));
  }
  element.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (question.length < 2) {
    answerOutput.replaceChildren(paragraph('En az iki karakterlik bir soru yaz.'));
    answerOutput.hidden = false;
    return;
  }
  askButton.disabled = true;
  answerOutput.replaceChildren(paragraph('Yerel model sorunu inceliyor…'));
  answerOutput.hidden = false;
  try {
    showModelResult(answerOutput, await post('/api/ask', { question }));
  } finally {
    askButton.disabled = false;
  }
});

async function renderNotes() {
  try {
    const response = await fetch('/api/lesson');
    if (!response.ok) throw new Error('Ders notları açılamadı.');
    const lesson = await response.json();
    for (const [index, section] of lesson.sections.entries()) {
      const detail = document.createElement('details');
      const summary = document.createElement('summary');
      detail.id = `note-${section.id}`;
      detail.open = index === 0;
      summary.textContent = section.title;
      detail.append(summary, paragraph(section.text));
      notes.append(detail);
    }
  } catch {
    notes.replaceChildren(paragraph('Ders notlarını açmak için sayfayı yeniden yükle.'));
  }
}

function renderQuestion(question, index) {
  const item = document.createElement('div');
  const field = document.createElement('fieldset');
  const legend = document.createElement('legend');
  const choices = document.createElement('div');
  const feedback = document.createElement('div');
  item.className = 'quiz-item';
  choices.className = 'choices';
  feedback.setAttribute('aria-live', 'polite');
  legend.textContent = `${index + 1}. ${formatFraction(question.left)} ? ${formatFraction(question.right)}`;
  field.append(legend, choices);
  item.append(field, feedback);

  const labels = { '<': 'Küçüktür', '=': 'Eşittir', '>': 'Büyüktür' };
  for (const answer of relations) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary choice';
    button.textContent = answer;
    button.setAttribute('aria-label', labels[answer]);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      const attempt = { ...question, answer };
      const result = gradeAnswer(attempt);
      button.setAttribute('aria-pressed', 'true');
      field.disabled = true;
      recordAnswer(result.correct);
      const comparison = `${formatFraction(question.left)} ${result.expected} ${formatFraction(question.right)}`;
      const verdict = paragraph(result.correct ? `Doğru. ${comparison}` : `Doğru karşılaştırma ${comparison}.`);
      verdict.tabIndex = -1;
      feedback.replaceChildren(verdict, paragraph(result.hint));
      verdict.focus({ preventScroll: true });
      if (result.correct) return;
      verdict.className = 'incorrect';
      const hintButton = document.createElement('button');
      const hint = document.createElement('div');
      hintButton.type = 'button';
      hintButton.className = 'secondary';
      hintButton.textContent = 'Bu cevaba özel ipucu al';
      hint.className = 'result hint';
      hint.hidden = true;
      hintButton.addEventListener('click', async () => {
        hintButton.disabled = true;
        hint.replaceChildren(paragraph('Yerel model bir ipucu hazırlıyor…'));
        hint.hidden = false;
        const modelResult = await post('/api/feedback', attempt);
        showModelResult(hint, modelResult);
        hintButton.disabled = modelResult.kind === 'answer';
      });
      feedback.append(hintButton, hint);
    });
    choices.append(button);
  }
  return item;
}

document.querySelector('#create-quiz').addEventListener('click', () => {
  quizOutput.replaceChildren(...createQuiz().map(renderQuestion));
});

showProgress();
void renderNotes();
