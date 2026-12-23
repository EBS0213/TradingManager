'use client'
import {useEffect} from 'react'
// 서버가 새 버전으로 바뀌면 열려 있는 화면을 스스로 새로 불러온다.
// 입력 중에 갑자기 바뀌지 않도록 마지막 입력 후 60초가 지났을 때만 새로고침한다(아니면 다음 확인 때).
export default function AutoUpdate() {
  useEffect(() => {
    let known = null, last = Date.now(), timer
    const bump = () => { last = Date.now() }
    const check = async () => {
      try {
        const res = await fetch('/api/version', {cache: 'no-store'})
        if (!res.ok) return
        const {build} = await res.json()
        if (!build || build === 'unknown') return
        if (known === null) { known = build; return }
        if (build !== known && Date.now() - last > 60_000) window.location.reload()
      } catch { /* 서버가 재시작 중이면 다음에 다시 확인 */ }
    }
    const events = ['pointerdown', 'keydown', 'wheel']
    events.forEach(e => window.addEventListener(e, bump, {passive: true}))
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    check()
    timer = setInterval(check, 120_000)
    return () => { clearInterval(timer); events.forEach(e => window.removeEventListener(e, bump)); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  return null
}
