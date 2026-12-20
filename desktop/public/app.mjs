const byId = (id) => document.getElementById(id);
const ui = {
  workspace: byId('workspace'), sidebar: byId('sidebar'), sidebarResizer: byId('sidebar-resizer'), openSidebar: byId('open-sidebar'),
  toggleChats: byId('toggle-chats'), chatList: byId('chat-list'), libraryButton: byId('library-button'),
  closeNotes: byId('close-notes'), title: byId('screen-title'),
  chat: byId('chat-view'), scroll: byId('chat-scroll'), transcript: byId('transcript'),
  welcome: byId('welcome'), starterList: byId('starter-list'), composerHints: byId('composer-hints'),
  question: byId('question'), send: byId('send'), stop: byId('stop'),
  notes: byId('notes-view'), notesScroll: byId('notes-scroll'), myNotesCount: byId('my-notes-count'),
  newNoteButton: byId('new-note-button'), noteFilters: byId('note-filters'), noteUndo: byId('note-undo'),
  noteForm: byId('note-form'), noteFormTitle: byId('note-form-title'), noteSubject: byId('note-subject'),
  noteTitle: byId('note-title'), noteBody: byId('note-body'), cancelNoteButton: byId('cancel-note-button'),
  studentNotesList: byId('student-notes-list'), notesLibraryContent: byId('notes-library-content'),
  test: byId('test-view'), testTitle: byId('test-title'), topicForm: byId('topic-form'), topic: byId('topic'),
  topicChips: byId('topic-chips'), testContent: byId('test-content'), source: byId('source-panel'),
  panelTitle: byId('panel-title'), sourceContent: byId('source-content'),
};
const storageKey = 'edubridge.conversations.v2';
const notesStorageKey = 'edubridge.studentNotes.v1';
const narrow = matchMedia('(max-width: 720px)');
const lessonCache = new Map();
let catalog;
let pending;
let view = 'chat';
let topicDraft = '';
let panelVersion = 0;
let panelTrigger;
let chatScrollTop = 0;
let openMenuChatId = null;
let chatsCollapsed = false;
let notesCatalogVersion = 0;
let selectedLessonId = null;
let noteFilter = 'Tümü';
let noteEditor = null;
let deletedNoteUndo = null;

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function button(label, action, className = 'secondary') {
  const node = element('button', label, className);
  node.type = 'button';
  node.addEventListener('click', () => void action(node));
  return node;
}

function newConversation({ blank = false } = {}) {
  return { id: crypto.randomUUID(), draft: '', turns: [], test: null, pinned: false, blank };
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!Array.isArray(saved?.conversations)) return { conversations: [] };
    const conversations = saved.conversations.filter((chat) =>
      typeof chat?.id === 'string' && typeof chat.draft === 'string' && Array.isArray(chat.turns),
    );
    for (const chat of conversations) {
      chat.pinned = Boolean(chat.pinned);
      for (const turn of chat.turns) {
        if (turn.reply?.kind === 'pending') turn.reply = { kind: 'stopped' };
      }
    }
    return { conversations, activeId: saved.activeId };
  } catch {
    return { conversations: [] };
  }
}

const saved = restore();
const conversations = saved.conversations.slice(0, 20);
let active = newConversation();

function persist() {
  if (!conversations.includes(active) && (active.turns.length || active.draft || active.test)) {
    conversations.unshift(active);
    conversations.splice(20);
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify({ activeId: active.id, conversations }));
  } catch {
    // A device with storage disabled can still use the current session.
  }
}

function getTitle(chat) {
  return chat.turns[0]?.question ?? 'Yeni sohbet';
}

async function post(path, body, signal) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    return await response.json();
  } catch {
    return { kind: 'unavailable', message: 'Yerel uygulamaya ulaşılamadı. Tekrar dene.' };
  }
}

async function request(kind, target, path, body) {
  const operation = { kind, target, controller: new AbortController() };
  pending = operation;
  render();
  const reply = await post(path, body, operation.controller.signal);
  if (pending !== operation) return null;
  pending = undefined;
  return reply;
}

function cancelPending() {
  if (!pending) return;
  const operation = pending;
  pending = undefined;
  operation.controller.abort();
  if (operation.kind === 'chat') operation.target.reply = { kind: 'stopped' };
  persist();
}

function replyMessage(reply) {
  if (reply?.kind === 'insufficient') return 'Yüklü ders notlarında bu soruya yanıt verecek bilgi bulamadım.';
  if (reply?.kind === 'pending') return 'Yanıt hazırlanıyor…';
  if (reply?.kind === 'stopped') return 'Yanıt durduruldu.';
  return reply?.message ?? 'Yerel model yanıt veremedi. Tekrar dene.';
}

function showSidebar(open) {
  ui.workspace.classList.toggle('sidebar-open', open);
  ui.openSidebar.setAttribute('aria-expanded', String(open));
  if (open && narrow.matches) byId('close-sidebar').focus();
}

function svgIcon(paths, filled = false) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

const pinPaths = ['M12 17v5', 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'];
const editPaths = ['M12 20h9', 'M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z'];
const trashPaths = ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2', 'M10 11v6', 'M14 11v6'];

const noteSubjects = ['Matematik', 'Fen bilimleri', 'Türkçe', 'Genel'];
const noteTimeFormat = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function restoreNotes() {
  try {
    const savedNotes = JSON.parse(localStorage.getItem(notesStorageKey));
    if (!Array.isArray(savedNotes)) return [];
    return savedNotes.filter((note) =>
      typeof note?.id === 'string' &&
      noteSubjects.includes(note.subject) &&
      typeof note.title === 'string' &&
      typeof note.content === 'string' &&
      Number.isFinite(note.createdAt) &&
      Number.isFinite(note.updatedAt),
    );
  } catch {
    return [];
  }
}

const studentNotes = restoreNotes();

function persistNotes() {
  try {
    localStorage.setItem(notesStorageKey, JSON.stringify(studentNotes));
  } catch {
    // Keep current notes usable even when storage is disabled.
  }
}

function togglePinConversation(chat) {
  chat.pinned = !chat.pinned;
  openMenuChatId = null;
  persist();
  renderSidebar();
}

function resizeQuestionInput() {
  ui.question.style.height = 'auto';
  const maxHeight = Math.round(parseFloat(getComputedStyle(ui.question).maxHeight) || 176);
  const nextHeight = Math.min(ui.question.scrollHeight, maxHeight);
  ui.question.style.height = `${nextHeight}px`;
  ui.question.style.overflowY = ui.question.scrollHeight > maxHeight ? 'auto' : 'hidden';
}

function openConversation(chat, { focusInput = false } = {}) {
  cancelPending();
  closeSource(false);
  active = chat;
  topicDraft = '';
  chatScrollTop = 0;
  view = 'chat';
  ui.question.value = active.draft;
  resizeQuestionInput();
  showSidebar(false);
  persist();
  render({ follow: true });
  (focusInput ? ui.question : ui.title).focus();
}

function showView(next) {
  const previousView = view;
  if (view === 'chat' && next !== 'chat') chatScrollTop = ui.scroll.scrollTop;
  view = next;
  if (next !== 'chat') closeSource(false);
  render();
  if (next === 'notes' && previousView !== 'notes') void renderNotesLibrary();
  if (next === 'chat') {
    ui.scroll.scrollTop = chatScrollTop;
    ui.question.focus();
  } else if (next === 'notes') {
    ui.notesScroll.scrollTop = 0;
    ui.title.focus();
  } else {
    ui.testTitle.focus();
  }
}

function deleteConversation(chat) {
  openMenuChatId = null;
  const index = conversations.indexOf(chat);
  if (index >= 0) conversations.splice(index, 1);
  if (chat === active) {
    cancelPending();
    closeSource(false);
    active = conversations[index] ?? conversations[index - 1] ?? newConversation();
    topicDraft = '';
    chatScrollTop = 0;
    view = 'chat';
    ui.question.value = active.draft;
    resizeQuestionInput();
  }
  persist();
  render({ follow: true });
}

function renderSidebar() {
  const pinned = conversations.filter((chat) => chat.pinned);
  const unpinned = conversations.filter((chat) => !chat.pinned);
  const ordered = chatsCollapsed ? pinned : [...pinned, ...unpinned];
  ui.chatList.hidden = ordered.length === 0 && chatsCollapsed;
  ui.chatList.replaceChildren(...ordered.map((chat) => {
    const isCurrentChat = chat === active && view !== 'notes';
    const row = element('div', '', isCurrentChat ? 'chat-item is-active' : 'chat-item');
    const entry = button('', () => {
      openMenuChatId = null;
      openConversation(chat);
    }, 'chat-link');
    if (chat.pinned) {
      const pinMark = svgIcon(pinPaths, true);
      pinMark.classList.add('pin-badge');
      entry.append(pinMark);
    }
    entry.append(element('span', getTitle(chat), 'chat-title'));
    if (isCurrentChat) entry.setAttribute('aria-current', 'true');
    const menuBtn = element('button', '⋯', 'quiet chat-menu-toggle');
    menuBtn.type = 'button';
    menuBtn.setAttribute('aria-label', `${getTitle(chat)} seçenekleri`);
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.setAttribute('aria-expanded', String(openMenuChatId === chat.id));
    menuBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openMenuChatId = openMenuChatId === chat.id ? null : chat.id;
      renderSidebar();
    });
    row.append(entry, menuBtn);
    if (openMenuChatId === chat.id) {
      const menu = element('div', '', 'chat-menu');
      menu.setAttribute('role', 'menu');
      const pinBtn = element('button', '', 'quiet chat-menu-item');
      pinBtn.type = 'button';
      pinBtn.setAttribute('role', 'menuitem');
      pinBtn.append(svgIcon(pinPaths, chat.pinned), element('span', chat.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'));
      pinBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        togglePinConversation(chat);
      });
      const del = element('button', '', 'quiet chat-menu-item chat-delete');
      del.type = 'button';
      del.setAttribute('role', 'menuitem');
      del.append(svgIcon(trashPaths), element('span', 'Sohbeti sil'));
      del.addEventListener('click', (event) => {
        event.stopPropagation();
        deleteConversation(chat);
      });
      menu.append(pinBtn, del);
      row.append(menu);
    }
    return row;
  }));
}

function sourceButton(source) {
  return button([source.subject, source.title].filter(Boolean).join(' · '),
    (trigger) => openSource(source, trigger), 'secondary citation');
}

function renderConversation(follow) {
  const showWelcome = active.turns.length === 0 && !active.blank;
  ui.welcome.hidden = !showWelcome;
  if (active.turns.length === 0) {
    if (active.blank) {
      const empty = element('div', '', 'blank-chat');
      empty.append(
        element('h3', 'Yeni sohbet'),
        element('p', 'Aşağıdaki kutuya istediğin ders sorusunu yazabilirsin.'),
        button('Örnek soruları göster', () => {
          active.blank = false;
          render();
        }, 'quiet'),
      );
      ui.transcript.replaceChildren(empty);
    } else {
      ui.transcript.replaceChildren();
    }
    return;
  }
  const turns = active.turns.map((turn, index) => {
    const item = element('div', '', 'turn');
    const user = element('p', turn.question, 'message student');
    const reply = turn.reply;
    const answer = element('div', '', 'message assistant');
    answer.append(element('p', reply?.kind === 'answer' ? reply.answer : replyMessage(reply)));
    const actions = element('div', '', 'actions');
    if (reply?.kind === 'answer') {
      if (reply.source) {
        actions.append(sourceButton(reply.source));
      } else {
        actions.append(element('span', 'Genel yanıt', 'general-note'));
      }
    } else if (reply?.kind !== 'pending' && reply?.kind !== 'insufficient' && index === active.turns.length - 1) {
      actions.append(button('Tekrar dene', () => ask(turn)));
    }
    if (actions.childElementCount) answer.append(actions);
    item.append(user, answer);
    return item;
  });
  ui.transcript.replaceChildren(...turns);
  if (follow) ui.scroll.scrollTop = ui.scroll.scrollHeight;
}

function renderComposerHints() {
  const hasOngoingTest = active.test && active.test.answers.length < active.test.total;
  const latestGrounded = active.turns.findLast((turn) => turn.reply?.kind === 'answer' && turn.reply.source);
  const hasAnyAnswer = active.turns.some((turn) => turn.reply?.kind === 'answer');
  ui.composerHints.replaceChildren();
  if (hasOngoingTest) {
    ui.composerHints.append(button('↳ Teste dön', () => showView('test'), 'secondary hint-chip'));
  } else if (latestGrounded) {
    const label = '↳ Bu konudan test oluştur · ' + latestGrounded.reply.source.title;
    ui.composerHints.append(button(label, () => startGeneratedTest(latestGrounded.question, latestGrounded.reply.source), 'secondary hint-chip'));
  } else if (hasAnyAnswer) {
    ui.composerHints.append(button('↳ Konu seçerek test oluştur', () => {
      showView('topic');
      ui.topic.value = topicDraft;
      ui.topic.focus();
    }, 'secondary hint-chip'));
  }
  ui.composerHints.hidden = !ui.composerHints.childElementCount;
}

function render({ follow = false } = {}) {
  const showingChat = view === 'chat';
  const showingNotes = view === 'notes';
  const showingTest = !showingChat && !showingNotes;
  const generatingChat = pending?.kind === 'chat';
  ui.title.textContent = showingNotes ? 'Ders notları' : getTitle(active);
  ui.testTitle.textContent = view === 'result' ? 'Test sonucu' : 'Test';
  document.title = 'EduBridge | ' + (showingNotes ? 'Ders notları' : showingChat ? ui.title.textContent : ui.testTitle.textContent);
  ui.chat.hidden = showingNotes;
  ui.notes.hidden = !showingNotes;
  ui.test.hidden = !showingTest;
  ui.closeNotes.hidden = !showingNotes;
  ui.libraryButton.classList.toggle('is-active', showingNotes);
  ui.libraryButton.setAttribute('aria-pressed', String(showingNotes));
  ui.send.hidden = generatingChat;
  ui.stop.hidden = !generatingChat;
  renderSidebar();
  if (showingNotes) {
    renderStudentNotes();
  } else {
    renderConversation(follow || generatingChat);
    renderComposerHints();
    if (showingTest) renderTest();
  }
}

async function ask(turn) {
  if (pending) return;
  const index = active.turns.indexOf(turn);
  const previous = active.turns.slice(0, index).findLast((entry) => entry.reply?.kind === 'answer');
  turn.reply = { kind: 'pending' };
  persist();
  const reply = await request('chat', turn, '/api/chat', {
    question: turn.question,
    previous: previous && { question: previous.question, answer: previous.reply.answer, source: previous.reply.source },
  });
  if (!reply) return;
  turn.reply = reply;
  persist();
  render({ follow: true });
}

function submitQuestion(event) {
  event.preventDefault();
  if (pending) return;
  const question = ui.question.value.trim();
  if (question.length < 2) return;
  const turn = { question };
  active.turns.push(turn);
  if (active.turns.length > 24) active.turns.splice(1, 1);
  active.draft = '';
  ui.question.value = '';
  resizeQuestionInput();
  void ask(turn);
}

function fetchLesson(id) {
  if (!lessonCache.has(id)) {
    lessonCache.set(id, fetch('/api/lesson?id=' + encodeURIComponent(id)).then((response) => {
      if (!response.ok) throw new Error('Could not load lesson.');
      return response.json();
    }).catch((error) => {
      lessonCache.delete(id);
      throw error;
    }));
  }
  return lessonCache.get(id);
}

function openPanel(title, trigger) {
  if (view === 'chat' && ui.source.hidden && narrow.matches) chatScrollTop = ui.scroll.scrollTop;
  panelTrigger = ui.source.contains(trigger) ? panelTrigger : trigger;
  const version = ++panelVersion;
  ui.source.hidden = false;
  ui.panelTitle.textContent = title;
  ui.sourceContent.replaceChildren(element('p', 'Açılıyor…', 'status'));
  ui.panelTitle.focus();
  return version;
}

function closeSource(restoreFocus = true) {
  if (ui.source.hidden) return;
  panelVersion++;
  ui.source.hidden = true;
  if (view === 'chat' && narrow.matches) ui.scroll.scrollTop = chatScrollTop;
  if (restoreFocus) (panelTrigger?.isConnected ? panelTrigger : ui.title).focus();
  panelTrigger = undefined;
}

async function openSource(source, trigger) {
  if (view !== 'chat') showView('chat');
  const version = openPanel('Ders notu', trigger);
  try {
    const lesson = await fetchLesson(source.lessonId);
    const section = lesson.sections.find(({ id }) => id === source.id);
    if (!section) throw new Error('Source is unavailable.');
    if (version !== panelVersion) return;
    ui.sourceContent.replaceChildren(element('p', lesson.subject, 'eyebrow'),
      element('h3', section.title), element('p', section.text));
  } catch {
    if (version === panelVersion) ui.sourceContent.replaceChildren(element('p', 'Kaynak açılamadı.'));
  }
}

function readProgress(lessonId) {
  try {
    const savedProgress = JSON.parse(localStorage.getItem('edubridge.' + lessonId + '.v1'));
    if (Number.isSafeInteger(savedProgress?.answered) && Number.isSafeInteger(savedProgress?.correct) &&
        savedProgress.correct >= 0 && savedProgress.answered >= savedProgress.correct) return savedProgress;
  } catch {
    // Ignore unavailable or malformed progress.
  }
  return { answered: 0, correct: 0 };
}

function recordAnswer(lessonId, correct) {
  const progress = readProgress(lessonId);
  progress.answered++;
  progress.correct += Number(correct);
  try {
    localStorage.setItem('edubridge.' + lessonId + '.v1', JSON.stringify(progress));
  } catch {
    // Keep the current test usable without stored progress.
  }
}

const subjectOrder = ['Matematik', 'Fen bilimleri', 'Türkçe'];

function groupBySubject(items) {
  const groups = new Map();
  for (const subject of subjectOrder) groups.set(subject, []);
  for (const item of items) {
    const list = groups.get(item.subject) ?? [];
    list.push(item);
    groups.set(item.subject, list);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([subject, list]) => [
      subject,
      list.slice().sort((first, second) => first.title.localeCompare(second.title, 'tr')),
    ]);
}

function renderGrouped(container, items, renderItem, gridClass) {
  const sections = groupBySubject(items).map(([subject, list]) => {
    const group = element('div', '', 'subject-group');
    group.dataset.subject = subject;
    const grid = element('div', '', gridClass);
    grid.append(...list.map(renderItem));
    group.append(element('h3', subject, 'subject-heading'), grid);
    return group;
  });
  container.replaceChildren(...sections);
}

function openNoteEditor({ mode = 'create', note = null, subject = 'Matematik' } = {}) {
  const nextSubject = note?.subject ?? (noteSubjects.includes(subject) ? subject : 'Genel');
  noteEditor = {
    mode,
    id: note?.id ?? null,
    subject: nextSubject,
    title: note?.title ?? '',
    content: note?.content ?? '',
  };
  ui.noteFormTitle.textContent = mode === 'edit' ? 'Notu düzenle' : 'Yeni not ekle';
  ui.noteSubject.value = noteEditor.subject;
  ui.noteTitle.value = noteEditor.title;
  ui.noteBody.value = noteEditor.content;
  renderStudentNotes();
  ui.noteForm.scrollIntoView({ block: 'nearest' });
  ui.noteTitle.focus();
}

function closeNoteEditor() {
  noteEditor = null;
  ui.noteForm.reset();
  renderStudentNotes();
}

function saveNoteForm(event) {
  event.preventDefault();
  const subject = noteSubjects.includes(ui.noteSubject.value) ? ui.noteSubject.value : 'Genel';
  const title = ui.noteTitle.value.trim();
  const content = ui.noteBody.value.trim();
  if (!title) {
    ui.noteTitle.value = '';
    ui.noteTitle.reportValidity();
    ui.noteTitle.focus();
    return;
  }
  if (!content) {
    ui.noteBody.value = '';
    ui.noteBody.reportValidity();
    ui.noteBody.focus();
    return;
  }
  const now = Date.now();
  if (noteEditor?.mode === 'edit' && noteEditor.id) {
    const target = studentNotes.find((note) => note.id === noteEditor.id);
    if (target) {
      target.subject = subject;
      target.title = title;
      target.content = content;
      target.updatedAt = now;
    }
  } else {
    studentNotes.unshift({
      id: crypto.randomUUID(),
      subject,
      title,
      content,
      createdAt: now,
      updatedAt: now,
    });
  }
  if (noteFilter !== 'Tümü' && noteFilter !== subject) noteFilter = 'Tümü';
  deletedNoteUndo = null;
  noteEditor = null;
  ui.noteForm.reset();
  persistNotes();
  renderStudentNotes();
}

function deleteStudentNote(note) {
  const index = studentNotes.indexOf(note);
  if (index < 0) return;
  studentNotes.splice(index, 1);
  deletedNoteUndo = { note, index };
  if (noteEditor?.id === note.id) {
    noteEditor = null;
    ui.noteForm.reset();
  }
  persistNotes();
  renderStudentNotes();
}

function undoDeleteNote() {
  if (!deletedNoteUndo) return;
  const { note, index } = deletedNoteUndo;
  studentNotes.splice(Math.min(index, studentNotes.length), 0, note);
  deletedNoteUndo = null;
  persistNotes();
  renderStudentNotes();
}

function renderStudentNotes() {
  ui.myNotesCount.textContent = studentNotes.length
    ? `${studentNotes.length} kayıtlı not`
    : 'Henüz kendi notun yok.';

  if (studentNotes.length > 0) {
    const activeSubjects = new Set(studentNotes.map((note) => note.subject));
    const filterOptions = ['Tümü', ...noteSubjects.filter((subject) => activeSubjects.has(subject) || subject === noteFilter)];
    ui.noteFilters.replaceChildren(...filterOptions.map((subject) => {
      const chip = button(subject, () => {
        noteFilter = subject;
        renderStudentNotes();
      }, subject === noteFilter ? 'secondary note-filter is-active' : 'secondary note-filter');
      chip.setAttribute('aria-pressed', String(subject === noteFilter));
      return chip;
    }));
    ui.noteFilters.hidden = false;
  } else {
    noteFilter = 'Tümü';
    ui.noteFilters.replaceChildren();
    ui.noteFilters.hidden = true;
  }

  if (deletedNoteUndo) {
    const dismissBtn = button('×', () => {
      deletedNoteUndo = null;
      renderStudentNotes();
    }, 'quiet');
    dismissBtn.setAttribute('aria-label', 'Bildirimi kapat');
    ui.noteUndo.replaceChildren(
      element('span', `“${deletedNoteUndo.note.title}” silindi.`),
      button('Geri al', undoDeleteNote, 'secondary'),
      dismissBtn,
    );
    ui.noteUndo.hidden = false;
  } else {
    ui.noteUndo.replaceChildren();
    ui.noteUndo.hidden = true;
  }

  ui.noteForm.hidden = !noteEditor;

  const visibleNotes = studentNotes
    .filter((note) => noteFilter === 'Tümü' || note.subject === noteFilter)
    .slice()
    .sort((first, second) => second.updatedAt - first.updatedAt);

  if (!visibleNotes.length) {
    const emptyMessage = studentNotes.length === 0
      ? 'Henüz kendi notunu eklemedin. Önemli gördüğün bilgileri kaydetmek için “Yeni not” düğmesini kullanabilirsin.'
      : `${noteFilter} için kayıtlı not yok.`;
    ui.studentNotesList.replaceChildren(element('p', emptyMessage, 'notes-empty'));
    return;
  }

  ui.studentNotesList.replaceChildren(...visibleNotes.map((note) => {
    const card = element('article', '', 'student-note-card');
    card.dataset.subject = note.subject;
    const meta = element('div', '', 'student-note-meta');
    meta.append(
      element('span', note.subject, 'note-subject-tag'),
      element('span', noteTimeFormat.format(new Date(note.updatedAt)), 'note-date'),
    );

    const actions = element('div', '', 'student-note-actions');
    const editBtn = button('', () => openNoteEditor({ mode: 'edit', note }), 'quiet note-action');
    editBtn.append(svgIcon(editPaths), element('span', 'Düzenle'));
    const delBtn = button('', () => deleteStudentNote(note), 'quiet note-action note-delete');
    delBtn.append(svgIcon(trashPaths), element('span', 'Sil'));
    actions.append(editBtn, delBtn);
    meta.append(actions);

    card.append(
      meta,
      element('h3', note.title, 'student-note-title'),
      element('p', note.content, 'student-note-body'),
    );
    return card;
  }));
}

async function renderNotesLibrary() {
  const version = ++notesCatalogVersion;
  if (selectedLessonId) {
    ui.notesLibraryContent.replaceChildren(element('p', 'Açılıyor…', 'status'));
    try {
      const lesson = await fetchLesson(selectedLessonId);
      if (version !== notesCatalogVersion || view !== 'notes') return;
      const bar = element('div', '', 'lesson-detail-bar');
      bar.append(
        button('← Tüm ders kaynakları', () => {
          selectedLessonId = null;
          void renderNotesLibrary();
        }, 'quiet'),
        button('+ Bu derse not ekle', () => openNoteEditor({ mode: 'create', subject: lesson.subject }), 'secondary'),
      );
      const detail = element('article', '', 'lesson-detail-card');
      detail.dataset.subject = lesson.subject;
      detail.append(
        element('p', lesson.subject, 'eyebrow'),
        element('h3', lesson.title),
        ...lesson.sections.map((section) => {
          const note = element('details', '', 'note');
          note.append(element('summary', section.title), element('p', section.text));
          return note;
        }),
      );
      ui.notesLibraryContent.replaceChildren(bar, detail);
    } catch {
      if (version === notesCatalogVersion) ui.notesLibraryContent.replaceChildren(element('p', 'Ders paketi açılamadı.'));
    }
    return;
  }

  try {
    if (!catalog) {
      ui.notesLibraryContent.replaceChildren(element('p', 'Yükleniyor…', 'status'));
      const response = await fetch('/api/lessons');
      if (!response.ok) throw new Error('Could not load lesson catalog.');
      catalog = await response.json();
    }
    if (version !== notesCatalogVersion || view !== 'notes') return;
    if (!catalog.length) {
      ui.notesLibraryContent.replaceChildren(element('p', 'Bu cihazda ders paketi yok.', 'status'));
      return;
    }
    renderGrouped(ui.notesLibraryContent, catalog, (lesson) =>
      button(lesson.title, () => {
        selectedLessonId = lesson.id;
        void renderNotesLibrary();
      }, 'secondary library-entry'), 'library-list');
  } catch {
    if (version === notesCatalogVersion) ui.notesLibraryContent.replaceChildren(element('p', 'Ders listesi açılamadı.'));
  }
}

async function openLibrary(trigger) {
  showSidebar(false);
  if (trigger === ui.libraryButton && view === 'notes') {
    showView('chat');
    return;
  }
  selectedLessonId = null;
  if (view === 'notes') {
    void renderNotesLibrary();
    return;
  }
  showView('notes');
}

function startGeneratedTest(topic, source) {
  cancelPending();
  active.test = { topic, source, total: 2, questions: [], answers: [], selection: null };
  persist();
  showView('test');
  void nextGeneratedQuestion();
}

async function nextGeneratedQuestion() {
  const test = active.test;
  if (pending || test.questions.length > test.answers.length || test.questions.length >= test.total) return;
  const retry = Boolean(test.error);
  test.error = '';
  const result = await request('test', test, '/api/test-question', {
    source: test.source, topic: test.topic, previousQuestion: test.questions.at(-1)?.prompt, retry,
  });
  if (!result) return;
  if (result.kind === 'question') {
    test.questions.push(result.question);
    test.source ??= result.question.source;
  } else {
    test.error = result.kind === 'insufficient'
      ? 'Bu konu için yeterli ders kaynağı bulunamadı.'
      : (result.message ?? 'Model test sorusu üretemedi.');
  }
  persist();
  render();
}

function renderTest() {
  const test = active.test;
  ui.topicForm.hidden = view !== 'topic';
  ui.testContent.replaceChildren();
  if (view === 'topic') {
    if (catalog?.length) {
      renderGrouped(ui.topicChips, catalog, (lesson) =>
        button(lesson.title, () => {
          topicDraft = '';
          startGeneratedTest(lesson.title, { lessonId: lesson.id });
        }, 'secondary topic-chip'), 'topic-chip-row');
    }
    return;
  }
  if (view === 'result') {
    renderResult(test);
    return;
  }
  const question = test.questions[test.answers.length];
  if (!question) {
    const gettingQuestion = pending?.kind === 'test';
    const message = element('p', gettingQuestion ? 'Test sorusu hazırlanıyor…' : test.error || 'Sonraki soruyu oluştur.', 'status');
    message.setAttribute('role', 'status');
    ui.testContent.append(message, gettingQuestion
      ? button('Durdur', () => { cancelPending(); render(); })
      : button('Tekrar dene', nextGeneratedQuestion));
    if (test.error) {
      ui.testContent.append(button('Konuyu değiştir', () => {
        showView('topic');
        ui.topic.value = test.topic;
        ui.topic.focus();
      }, 'quiet'));
    }
    return;
  }
  const form = element('form', '', 'test-form');
  const field = element('fieldset');
  const legend = element('legend', question.prompt);
  const choices = element('div', '', 'options');
  const next = element('button', test.answers.length + 1 === test.total ? 'Sonucu gör' : 'Devam et');
  next.type = 'submit';
  next.disabled = test.selection === null;

  question.options.forEach((option, index) => {
    const label = element('label', '', 'option');
    const input = element('input');
    input.type = 'radio';
    input.name = 'test-option';
    input.checked = index === test.selection;
    input.addEventListener('change', () => {
      test.selection = index;
      next.disabled = false;
      persist();
    });
    label.append(input, element('span', option));
    choices.append(label);
  });
  field.append(legend, choices);
  form.append(element('p', 'Soru ' + (test.answers.length + 1) + ' / ' + test.total, 'eyebrow'), field, next);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (test.selection === null) return;
    test.answers.push(test.selection);
    recordAnswer(question.source.lessonId, test.selection === question.answer);
    test.selection = null;
    persist();
    if (test.answers.length === test.total) showView('result');
    else void nextGeneratedQuestion();
  });
  ui.testContent.append(form);
}

async function explain(test, question, index) {
  if (pending) return;
  const reply = await request('feedback', question, '/api/test-feedback', {
    question: question.prompt,
    chosen: question.options[test.answers[index]],
    expected: question.options[question.answer],
    source: question.source,
  });
  if (!reply) return;
  question.feedback = reply;
  persist();
  render();
}

function renderResult(test) {
  const correct = test.answers.filter((selected, index) => selected === test.questions[index].answer).length;
  const score = element('h2', test.total + ' soruda ' + correct + ' doğru', 'score');
  ui.testContent.append(score);
  test.questions.forEach((question, index) => {
    const selected = test.answers[index];
    if (selected === question.answer) return;
    const card = element('article', '', 'review');
    card.append(element('h3', question.prompt),
      element('p', 'Senin cevabın: ' + question.options[selected]),
      element('p', 'Doğru cevap: ' + question.options[question.answer]));
    if (question.feedback) {
      const message = question.feedback.kind === 'answer' ? question.feedback.answer : replyMessage(question.feedback);
      const feedback = element('p', message, 'feedback');
      feedback.setAttribute('role', 'status');
      card.append(feedback);
    }
    const actions = element('div', '', 'actions');
    if (question.feedback?.kind !== 'answer') {
      const label = pending?.target === question ? 'Açıklama hazırlanıyor…' :
        question.feedback ? 'Tekrar dene' : 'Yanlışımı açıkla';
      const explainButton = button(label, () => explain(test, question, index), 'primary');
      explainButton.disabled = Boolean(pending);
      actions.append(explainButton);
    }
    actions.append(sourceButton(question.source));
    card.append(actions);
    ui.testContent.append(card);
  });
}

byId('new-chat').addEventListener('click', () => openConversation(newConversation({ blank: true }), { focusInput: true }));
ui.openSidebar.addEventListener('click', () => showSidebar(true));
byId('close-sidebar').addEventListener('click', () => {
  showSidebar(false);
  ui.openSidebar.focus();
});
ui.toggleChats.addEventListener('click', () => {
  chatsCollapsed = !chatsCollapsed;
  ui.toggleChats.setAttribute('aria-expanded', String(!chatsCollapsed));
  renderSidebar();
});

const sidebarWidthKey = 'edubridge.sidebarWidth.v1';

function minSidebarWidth() {
  const newChat = byId('new-chat');
  const label = newChat?.querySelector('span');
  const labelWidth = label ? label.getBoundingClientRect().width : 0;
  if (!labelWidth) return 190;
  const sidebarStyle = getComputedStyle(ui.sidebar);
  const buttonStyle = getComputedStyle(newChat);
  const icon = newChat.querySelector('svg');
  const pxValue = (val) => Number.parseFloat(val) || 0;
  const sidebarChrome =
    pxValue(sidebarStyle.paddingLeft) +
    pxValue(sidebarStyle.paddingRight) +
    pxValue(sidebarStyle.borderLeftWidth) +
    pxValue(sidebarStyle.borderRightWidth);
  const buttonChrome =
    pxValue(buttonStyle.paddingLeft) +
    pxValue(buttonStyle.paddingRight) +
    pxValue(buttonStyle.borderLeftWidth) +
    pxValue(buttonStyle.borderRightWidth);
  const gap = pxValue(buttonStyle.columnGap) || pxValue(buttonStyle.gap);
  const iconWidth = icon ? icon.getBoundingClientRect().width : 0;
  return Math.ceil(sidebarChrome + buttonChrome + iconWidth + (icon ? gap : 0) + labelWidth);
}

function setSidebarWidth(px, save = true) {
  const maxAllowed = Math.min(440, Math.max(220, Math.floor(window.innerWidth * 0.45)));
  const minAllowed = Math.min(maxAllowed, minSidebarWidth());
  const clamped = Math.round(Math.min(maxAllowed, Math.max(minAllowed, px)));
  ui.sidebarResizer.setAttribute('aria-valuemin', String(minAllowed));
  ui.sidebarResizer.setAttribute('aria-valuemax', String(maxAllowed));
  ui.workspace.style.setProperty('--sidebar-width', `${clamped}px`);
  ui.sidebarResizer.setAttribute('aria-valuenow', String(clamped));
  if (save) {
    try { localStorage.setItem(sidebarWidthKey, String(clamped)); } catch {}
  }
}

try {
  const savedWidth = Number(localStorage.getItem(sidebarWidthKey));
  if (Number.isFinite(savedWidth) && savedWidth > 0) setSidebarWidth(savedWidth, false);
} catch {}

ui.sidebarResizer.addEventListener('pointerdown', (event) => {
  if (narrow.matches) return;
  event.preventDefault();
  ui.sidebarResizer.setPointerCapture(event.pointerId);
  ui.workspace.classList.add('is-resizing');
  const startX = event.clientX;
  const startWidth = ui.sidebar.getBoundingClientRect().width;
  const onMove = (moveEvent) => setSidebarWidth(startWidth + (moveEvent.clientX - startX), false);
  const onEnd = () => {
    ui.workspace.classList.remove('is-resizing');
    ui.sidebarResizer.removeEventListener('pointermove', onMove);
    ui.sidebarResizer.removeEventListener('pointerup', onEnd);
    ui.sidebarResizer.removeEventListener('pointercancel', onEnd);
    setSidebarWidth(ui.sidebar.getBoundingClientRect().width, true);
  };
  ui.sidebarResizer.addEventListener('pointermove', onMove);
  ui.sidebarResizer.addEventListener('pointerup', onEnd);
  ui.sidebarResizer.addEventListener('pointercancel', onEnd);
});

ui.sidebarResizer.addEventListener('dblclick', () => {
  ui.workspace.style.removeProperty('--sidebar-width');
  ui.sidebarResizer.removeAttribute('aria-valuenow');
  try { localStorage.removeItem(sidebarWidthKey); } catch {}
});

ui.sidebarResizer.addEventListener('keydown', (event) => {
  if (narrow.matches || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
  event.preventDefault();
  const delta = event.key === 'ArrowRight' ? 16 : -16;
  setSidebarWidth(ui.sidebar.getBoundingClientRect().width + delta, true);
});
byId('close-source').addEventListener('click', () => closeSource());
ui.closeNotes.addEventListener('click', () => showView('chat'));
ui.libraryButton.addEventListener('click', (event) => void openLibrary(event.currentTarget));
byId('welcome-library').addEventListener('click', (event) => void openLibrary(event.currentTarget));
ui.newNoteButton.addEventListener('click', () => openNoteEditor({ mode: 'create' }));
ui.noteForm.addEventListener('submit', saveNoteForm);
ui.cancelNoteButton.addEventListener('click', closeNoteEditor);

async function loadStarters() {
  try {
    if (!catalog) {
      const response = await fetch('/api/lessons');
      if (!response.ok) return;
      catalog = await response.json();
    }
    renderGrouped(ui.starterList, catalog, (lesson) => {
      const card = element('button', '', 'secondary starter');
      card.type = 'button';
      card.append(
        element('span', lesson.title, 'starter-subject'),
        element('span', lesson.exampleQuestion, 'starter-question'),
      );
      card.addEventListener('click', () => {
        if (pending) return;
        ui.question.value = lesson.exampleQuestion;
        active.draft = ui.question.value;
        ui.question.form.requestSubmit();
      });
      return card;
    }, 'starter-grid');
  } catch {
    // Keep the welcome view usable even if the lesson list fails to load.
  }
}
void loadStarters();
byId('question-form').addEventListener('submit', submitQuestion);
ui.question.addEventListener('input', () => {
  active.draft = ui.question.value;
  resizeQuestionInput();
  persist();
});
ui.question.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!pending && ui.question.value.trim().length >= 2) ui.question.form.requestSubmit();
});
ui.stop.addEventListener('click', () => {
  cancelPending();
  render();
  ui.question.focus();
});
byId('back-to-chat').addEventListener('click', () => {
  cancelPending();
  showView('chat');
});
ui.test.addEventListener('click', (event) => {
  if (event.target !== ui.test) return;
  cancelPending();
  showView('chat');
});
ui.topicForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const topic = ui.topic.value.trim();
  if (topic.length < 2) return;
  topicDraft = '';
  startGeneratedTest(topic);
});
ui.topic.addEventListener('input', () => { topicDraft = ui.topic.value; });
document.addEventListener('click', (event) => {
  if (openMenuChatId && !event.target.closest('.chat-menu, .chat-menu-toggle')) {
    openMenuChatId = null;
    renderSidebar();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (openMenuChatId) {
    openMenuChatId = null;
    renderSidebar();
  } else if (view === 'notes' && noteEditor) {
    closeNoteEditor();
  } else if (view === 'notes') {
    showView('chat');
  } else if (view !== 'chat') {
    cancelPending();
    showView('chat');
  } else if (!ui.source.hidden) closeSource();
  else if (narrow.matches && ui.workspace.classList.contains('sidebar-open')) {
    showSidebar(false);
    ui.openSidebar.focus();
  }
});

ui.question.value = active.draft;
resizeQuestionInput();
render({ follow: true });
