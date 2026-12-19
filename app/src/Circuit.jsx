// Deterministik devre modeli: Ohm yasası. LLM burada hesap yapmaz.
const V = 6
const R = 3

export function solve(mode, n) {
  if (mode === 'seri') {
    const I = V / (n * R)
    const vBulb = V / n
    const p = I * I * R
    return { total: I, perBulb: I, vBulb, p }
  }
  const iB = V / R
  return { total: iB * n, perBulb: iB, vBulb: V, p: iB * iB * R }
}

const P_MAX = (V / R) ** 2 * R // tek ampul tam parlaklık

export function describe(mode, n) {
  const s = solve(mode, n)
  const pct = Math.round((s.p / P_MAX) * 100)
  const lines = [
    `Devre: ${n} ampul ${mode} bağlı, pil ${V} volt.`,
    mode === 'seri'
      ? 'Tek bir yol var, akım ampullerden sırayla geçiyor.'
      : `${n} ayrı kol var, her kol pile ayrı bağlı.`,
    `Her ampulden ${s.perBulb.toFixed(2)} amper geçiyor, her ampulün uçlarında ${s.vBulb.toFixed(1)} volt var.`,
    `Her ampul tam parlaklığın yüzde ${pct} kadarıyla yanıyor.`,
    `Pilden çekilen toplam akım ${s.total.toFixed(2)} amper.`,
  ]
  return lines.join(' ')
}

export default function Circuit({ mode, n, arrows }) {
  const s = solve(mode, n)
  const bright = Math.max(0.08, s.p / P_MAX)
  const W = 420
  const H = 230
  const wire = '#334155'
  const cur = '#e11d48'
  const xs = Array.from({ length: n }, (_, i) => (mode === 'seri' ? 130 + ((W - 190) / Math.max(1, n)) * (i + 0.5) : 140 + ((W - 190) / Math.max(1, n - 1 || 1)) * i * (n > 1 ? 1 : 0) + (n === 1 ? 70 : 0)))

  const Bulb = ({ x, y }) => (
    <g>
      <circle cx={x} cy={y} r="20" fill={`rgba(250,204,21,${bright})`} stroke="#92400e" strokeWidth="2.5" />
      <path d={`M${x - 10} ${y + 10} L${x - 5} ${y - 4} L${x} ${y + 6} L${x + 5} ${y - 4} L${x + 10} ${y + 10}`} fill="none" stroke="#92400e" strokeWidth="1.8" />
    </g>
  )
  const Arrow = ({ x, y, dir }) =>
    arrows ? (
      <polygon points={dir === 'r' ? `${x},${y - 6} ${x + 12},${y} ${x},${y + 6}` : dir === 'd' ? `${x - 6},${y} ${x + 6},${y} ${x},${y + 12}` : `${x},${y - 6} ${x - 12},${y} ${x},${y + 6}`} fill={cur} />
    ) : null

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="circuit" role="img" aria-label={describe(mode, n)}>
      {/* pil */}
      <line x1="40" y1="90" x2="40" y2="40" stroke={wire} strokeWidth="3" />
      <line x1="40" y1="160" x2="40" y2="190" stroke={wire} strokeWidth="3" />
      <line x1="25" y1="90" x2="55" y2="90" stroke={wire} strokeWidth="4" />
      <line x1="32" y1="104" x2="48" y2="104" stroke={wire} strokeWidth="4" />
      <line x1="25" y1="118" x2="55" y2="118" stroke={wire} strokeWidth="4" />
      <line x1="32" y1="132" x2="48" y2="132" stroke={wire} strokeWidth="4" />
      <text x="62" y="112" fontSize="13" fill="#0f172a">{V} V</text>
      <line x1="40" y1="132" x2="40" y2="160" stroke={wire} strokeWidth="3" />
      <line x1="40" y1="90" x2="40" y2="118" stroke="none" />
      {mode === 'seri' ? (
        <>
          <polyline points={`40,40 ${W - 30},40 ${W - 30},190 40,190`} fill="none" stroke={wire} strokeWidth="3" />
          {xs.map((x, i) => <g key={i}><rect x={x - 26} y="26" width="52" height="28" fill="#fff" /><Bulb x={x} y={40} /></g>)}
          <Arrow x={95} y={40} dir="r" />
          <Arrow x={W - 30} y={115} dir="d" />
          <Arrow x={W - 100} y={190} dir="l" />
        </>
      ) : (
        <>
          <line x1="40" y1="40" x2={W - 30} y2="40" stroke={wire} strokeWidth="3" />
          <line x1="40" y1="190" x2={W - 30} y2="190" stroke={wire} strokeWidth="3" />
          {Array.from({ length: n }, (_, i) => {
            const x = 130 + i * ((W - 190) / Math.max(1, n - 1 || 1)) * (n > 1 ? 1 : 0) + (n === 1 ? 100 : 0)
            return (
              <g key={i}>
                <line x1={x} y1="40" x2={x} y2="190" stroke={wire} strokeWidth="3" />
                <rect x={x - 22} y="95" width="44" height="40" fill="#fff" />
                <Bulb x={x} y={115} />
                <Arrow x={x} y={62} dir="d" />
              </g>
            )
          })}
          <Arrow x={80} y={40} dir="r" />
        </>
      )}
    </svg>
  )
}
