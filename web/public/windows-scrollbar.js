/* 윈도우의 스크롤 막대를 맥의 겹쳐 뜨는 막대와 같은 모양으로 맞춘다.
   맥에서 ::-webkit-scrollbar 를 쓰면 막대가 늘 보이게 바뀌므로, 규칙 자체를 윈도우에서만 넣는다.
   치수와 색은 맥 막대를 실제로 잰 값이다: 두께 7px, 가장자리에서 2px, 반투명 50%.
   보이고 숨는 색은 변수로 넘긴다. :hover::-webkit-scrollbar-thumb 로 바꾸면 Chrome 이 막대를 다시 그리지 않는다.
   막대가 차지하는 11px(--tm-scroll-gutter) 때문에 좁아지는 표는 이 값만큼 칸 여백을 줄인다.
   :where 로 우선순위를 없애, 따로 막대를 꾸민 칸은 그 모양을 그대로 쓴다. */
(() => {
  if (!/Windows/.test(navigator.userAgent)) return;
  const css = `
:root{--tm-scroll-gutter:11px;--tm-scroll-thumb:rgba(255,255,255,.5);--tm-scroll-thumb-over:rgba(255,255,255,.65)}
:root[data-theme="light"]{--tm-scroll-thumb:rgba(0,0,0,.5);--tm-scroll-thumb-over:rgba(0,0,0,.65)}
@media not (forced-colors:active){
@supports selector(::-webkit-scrollbar){
:root *{scrollbar-color:auto}
::-webkit-scrollbar{width:11px;height:11px;background:transparent}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-button{display:none}
::-webkit-scrollbar-thumb{min-height:32px;min-width:32px;border:2px solid transparent;border-radius:6px;background:var(--tm-scroll-now) content-box}
:where(*){--tm-scroll-now:transparent}
:where(:hover,[data-tm-scrolling]){--tm-scroll-now:var(--tm-scroll-thumb)}
::-webkit-scrollbar-thumb:where(:hover,:active){border-width:1px;background-color:var(--tm-scroll-thumb-over)}
}
@supports not selector(::-webkit-scrollbar){
:where(*){scrollbar-width:thin;scrollbar-color:transparent transparent}
:where(:hover,[data-tm-scrolling]){scrollbar-color:var(--tm-scroll-thumb) transparent}
}}`;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  // 스크립트를 막아 둔 보고서 본문(iframe)에는 화면 쪽에서 이 규칙을 넣어 준다.
  window.tmWindowsScrollbar = css;

  // 키보드처럼 마우스를 올리지 않고 스크롤할 때도 잠깐 보여 준다.
  const timers = new WeakMap();
  addEventListener('scroll', e => {
    const box = e.target === document ? document.documentElement : e.target;
    if (timers.has(box)) clearTimeout(timers.get(box));
    else box.setAttribute('data-tm-scrolling', '');
    timers.set(box, setTimeout(() => { timers.delete(box); box.removeAttribute('data-tm-scrolling'); }, 800));
  }, {capture: true, passive: true});
})();
