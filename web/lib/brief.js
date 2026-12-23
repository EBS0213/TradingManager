/** 오늘 날짜 (한국 시간) */
export function todayKst() {
  const k = new Date(Date.now() + 9 * 3600 * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return {
    day: `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`,
    label: `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 `
      + `(${['일', '월', '화', '수', '목', '금', '토'][k.getUTCDay()]})`,
    dow: k.getUTCDay(),
  }
}
