import { useEffect, useRef, useState } from 'react'
import { LESSON, DEMO_STUDENTS } from './content'
import Circuit, { describe, solve } from './Circuit'

const PROFILES = [
  { id: 'standart', label: 'Standart' },
  { id: 'disleksi', label: 'Disleksi' },
  { id: 'görme', label: 'Görme (sesli)' },
  { id: 'duyma', label: 'Duyma (görsel ipucu)' },
]

function speak(text, onend) {
  if (!('speechSynthesis' in window)) return onend?.()
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'tr-TR'
  u.rate = 0.9
  u.onend = () => onend?.()
  window.speechSynthesis.speak(u)
}

function load(key, def) {
  try { return JSON.parse(localStorage.getItem(key)) ?? def } catch { return def }
}

export default function App() {
  const [role, setRole] = useState('öğrenci')
  const [profile, setProfile] = useState('standart')
  const [online, setOnline] = useState(navigator.onLine)
  const [results, setResults] = useState(() => load('results', {}))
  const [outbox, setOutbox] = useState(() => load('outbox', []))

  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  useEffect(() => localStorage.setItem('results', JSON.stringify(results)), [results])
  useEffect(() => localStorage.setItem('outbox', JSON.stringify(outbox)), [outbox])
  // Çevrimiçi olunca bekleyen cevapları "senkronla"
  useEffect(() => { if (online && outbox.length) setTimeout(() => setOutbox([]), 800) }, [online, outbox.length])

  function answer(q, ok) {
    setResults((r) => ({ ...r, [q.kaz]: ok ? 'ok' : 'bad' }))
    setOutbox((o) => [...o, { q: q.id, ok }])
  }

  const cls = `app profile-${profile}`
  return (
    <div className={cls}>
      <header>
        <h1>Herkes İçin Ders</h1>
        <div className="status">
          <span className={online ? 'dot on' : 'dot off'} />{online ? 'Çevrimiçi' : 'Çevrimdışı'}
          {outbox.length > 0 && <span className="pending"> · {outbox.length} cevap senkron bekliyor</span>}
        </div>
        <nav>
          <button className={role === 'öğrenci' ? 'sel' : ''} onClick={() => setRole('öğrenci')}>Öğrenci</button>
          <button className={role === 'öğretmen' ? 'sel' : ''} onClick={() => setRole('öğretmen')}>Öğretmen</button>
        </nav>
      </header>
      {role === 'öğrenci' ? (
        <Student profile={profile} setProfile={setProfile} results={results} answer={answer} />
      ) : (
        <Teacher results={results} />
      )}
    </div>
  )
}

function Student({ profile, setProfile, results, answer }) {
  const [mode, setMode] = useState('seri')
  const [n, setN] = useState(2)
  const [reading, setReading] = useState(-1)
  const stop = useRef(false)

  const text = profile === 'disleksi' ? LESSON.versions.disleksi : LESSON.versions.standart
  const blind = profile === 'görme'

  function readAll() {
    stop.current = false
    const go = (i) => {
      if (i >= text.length || stop.current) return setReading(-1)
      setReading(i)
      speak(text[i], () => go(i + 1))
    }
    go(0)
  }
  function stopRead() { stop.current = true; window.speechSynthesis?.cancel(); setReading(-1) }

  return (
    <main>
      <section className="card">
        <label>Öğrenci profili (öğretmen onayıyla atanır)</label>
        <div className="chips">
          {PROFILES.map((p) => (
            <button key={p.id} className={profile === p.id ? 'sel' : ''} onClick={() => setProfile(p.id)}>{p.label}</button>
          ))}
        </div>
      </section>

      <section className="card">
        <small>{LESSON.grade}</small>
        <h2>{LESSON.title}</h2>
        <div className="row">
          <button onClick={readAll}>▶ Sesli oku</button>
          <button onClick={stopRead}>■ Durdur</button>
        </div>
        <ul className="lesson">
          {text.map((t, i) => <li key={i} className={reading === i ? 'active' : ''}>{t}</li>)}
        </ul>
        <details>
          <summary>Çok dilli kavram özeti</summary>
          <ul>{LESSON.versions.iki_dilli.map((t, i) => <li key={i} dir="auto">{t}</li>)}</ul>
        </details>
      </section>

      <section className="card">
        <h2>Sanal laboratuvar</h2>
        <div className="row">
          <button className={mode === 'seri' ? 'sel' : ''} onClick={() => setMode('seri')}>Seri</button>
          <button className={mode === 'paralel' ? 'sel' : ''} onClick={() => setMode('paralel')}>Paralel</button>
          <span className="spacer" />
          <button onClick={() => setN(Math.max(1, n - 1))} aria-label="Ampul azalt">−</button>
          <b>{n} ampul</b>
          <button onClick={() => setN(Math.min(4, n + 1))} aria-label="Ampul artır">+</button>
        </div>
        <Circuit mode={mode} n={n} arrows={profile === 'duyma'} />
        {profile === 'duyma' && <p className="legend">🔴 Kırmızı oklar akımın yönünü gösterir. Ampul rengi parlaklığı gösterir.</p>}
        <table className="values">
          <caption>Ölçümler</caption>
          <tbody>
            <tr><th>Ampul başına akım</th><td>{solve(mode, n).perBulb.toFixed(2)} A</td></tr>
            <tr><th>Ampul başına gerilim</th><td>{solve(mode, n).vBulb.toFixed(1)} V</td></tr>
            <tr><th>Toplam akım</th><td>{solve(mode, n).total.toFixed(2)} A</td></tr>
          </tbody>
        </table>
        <div className="row">
          <button onClick={() => speak(describe(mode, n))}>🔊 Devreyi betimle</button>
        </div>
        {blind && <p className="sr">{describe(mode, n)}</p>}
        <p className="note">Hesaplar kurallarla (Ohm yasası) yapılır, yapay zekâ yalnızca açıklama ve rehberlik üretir.</p>
      </section>

      <section className="card">
        <h2>Mini kontrol</h2>
        {LESSON.questions.map((q) => <Quiz key={q.id} q={q} answer={answer} />)}
      </section>
    </main>
  )
}

function Quiz({ q, answer }) {
  const [pick, setPick] = useState(null)
  return (
    <div className="quiz">
      <p>{q.text}</p>
      <div className="chips">
        {q.options.map((o, i) => (
          <button key={i} className={pick === i ? (i === q.answer ? 'good' : 'bad') : ''}
            onClick={() => { setPick(i); answer(q, i === q.answer) }}>{o}</button>
        ))}
      </div>
      {pick !== null && pick !== q.answer && <p className="hint">💡 İpucu: {q.hint}</p>}
      {pick === q.answer && <p className="okmsg">Doğru!</p>}
    </div>
  )
}

function Teacher({ results }) {
  const rows = [{ name: 'Sen (canlı)', profile: '—', ...results }, ...DEMO_STUDENTS]
  const ks = Object.keys(LESSON.kazanimlar)
  return (
    <main>
      <section className="card">
        <h2>Kazanım bazlı takip</h2>
        <p className="note">Yalnızca puan değil, hangi alt beceride kopukluk olduğu gösterilir. Profil bilgisi öğretmen onayı ve minimum veri ilkesiyle tutulur.</p>
        <div className="scroll">
          <table className="grid">
            <thead>
              <tr><th>Öğrenci</th><th>Profil</th>{ks.map((k) => <th key={k}>{k}<br /><small>{LESSON.kazanimlar[k]}</small></th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td><td>{r.profile}</td>
                  {ks.map((k) => <td key={k} className={r[k] || 'none'}>{r[k] === 'ok' ? '✔ Tamam' : r[k] === 'bad' ? '✖ Kopukluk' : '–'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>Müdahale önerisi</h2>
        <ul>
          <li>Kopukluk olan öğrencilere ilgili kazanım için ek lab görevi atanır.</li>
          <li>Sınıfta 3 öğrenci K2'de takılıyorsa ortak mini ders önerilir.</li>
        </ul>
      </section>
    </main>
  )
}
