// Önceden üretilmiş (AI ile) içerik. Demoda internet sorunu olmasın diye statik.
// Gerçek sürümde öğretmen bir kazanım seçince LLM bu 4 sürümü üretir.
export const LESSON = {
  grade: '6. Sınıf · Fen Bilimleri',
  title: 'Elektrik Devrelerinde Seri ve Paralel Bağlantı',
  kazanimlar: {
    K1: 'Seri bağlantıda akımın ve parlaklığın paylaşılması',
    K2: 'Paralel bağlantıda her koldaki ampulün bağımsız çalışması',
  },
  versions: {
    standart: [
      'Seri bağlantıda ampuller tek bir yol üzerinde art arda dizilir.',
      'Akım tek yoldan geçtiği için bütün ampullerden aynı akım geçer.',
      'Seriye ampul eklenirse devrenin direnci artar, akım azalır ve ampuller sönükleşir.',
      'Paralel bağlantıda her ampul pilin iki ucuna ayrı bir koldan bağlanır.',
      'Her ampule pilin gerilimi uygulanır, bu yüzden ampul eklemek diğerlerinin parlaklığını değiştirmez.',
    ],
    disleksi: [
      'SERİ: tek yol.',
      'Akım her ampulden aynı geçer.',
      'Ampul eklersen: akım azalır, ışık azalır.',
      'PARALEL: her ampule ayrı yol.',
      'Her ampul tam pil gücü alır.',
      'Ampul eklersen: diğerleri değişmez.',
    ],
    iki_dilli: [
      'Seri = tek yol / Series = one path / سلسلة = مسار واحد',
      'Paralel = ayrı kollar / Parallel = separate branches / توازٍ = مسارات منفصلة',
      'Ampul = bulb / مصباح · Akım = current / تيار · Pil = battery / بطارية',
    ],
  },
  questions: [
    {
      id: 'q1',
      kaz: 'K1',
      text: 'Seri bağlı devrede ampul sayısını artırırsan ampullerin parlaklığı ne olur?',
      options: ['Artar', 'Azalır', 'Değişmez'],
      answer: 1,
      hint: 'Seride akım tek yoldan geçer. Direnç artınca akım ne olur?',
    },
    {
      id: 'q2',
      kaz: 'K2',
      text: 'Paralel bağlı devrede ampul sayısını artırırsan ilk ampulün parlaklığı ne olur?',
      options: ['Artar', 'Azalır', 'Değişmez'],
      answer: 2,
      hint: 'Her kol pilin iki ucuna ayrı bağlıdır. Her ampule hangi gerilim uygulanır?',
    },
  ],
}

export const DEMO_STUDENTS = [
  { name: 'Ayşe', profile: 'disleksi', K1: 'ok', K2: 'ok' },
  { name: 'Mehmet', profile: 'görme', K1: 'ok', K2: 'bad' },
  { name: 'Zeynep', profile: 'standart', K1: 'bad', K2: 'bad' },
  { name: 'Ali', profile: 'duyma', K1: 'ok', K2: 'ok' },
  { name: 'Elif', profile: 'standart', K1: 'bad', K2: 'ok' },
]
