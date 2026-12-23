// 브리핑 재료: 국내 업종별 RS 중앙값 상위.
// 값이 없는 종목은 계산에서 뺍니다. 실제 0은 그대로 씁니다.
export const numberOrNull = (value) => {
  const text = String(value ?? '').replace(/,/g, '').trim()
  if (!text) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

const median = (values) => {
  const sorted = values.slice().sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** RS가 확인된 종목이 5개 이상인 업종만 냅니다. 없으면 빈 목록입니다. */
export function sectorRsLeaders(rows, limit = 5) {
  const bySector = new Map()
  for (const row of rows) {
    const sector = String(row['업종'] ?? '')
    const rs = numberOrNull(row['RS'])
    if (!sector || sector === '-' || rs === null) continue
    if (!bySector.has(sector)) bySector.set(sector, [])
    bySector.get(sector).push(rs)
  }
  return [...bySector].filter(([, values]) => values.length >= 5)
    .map(([name, values]) => ({ 업종: name, RS중앙값: Math.round(median(values)), 종목수: values.length }))
    .sort((a, b) => b.RS중앙값 - a.RS중앙값).slice(0, limit)
}
