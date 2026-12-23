#!/bin/bash
# ============================================================
#  TradingManager — 배포하기
#  이 파일을 더블클릭하면 지금 폴더의 내용을 사이트에 올립니다.
#  (파일 넣는 일은 Claude 가 미리 해 둡니다. 여기서는 올리기만 합니다)
# ============================================================
cd "$(dirname "$0")"
clear
echo "════════════════════════════════════════════"
echo "  TradingManager 배포"
echo "  폴더: $(pwd)"
echo "════════════════════════════════════════════"
if [ ! -f package.json ]; then
  echo; echo "[멈춤] 여기는 minervini-web 폴더가 아닙니다."
  echo "이 파일을 minervini-web 폴더 안에 두고 다시 눌러 주세요."
  echo; read -n 1 -s -r -p "아무 키나 누르면 닫힙니다..."; exit 1
fi

# ── 두 기계(MacBook·맥미니)의 소스가 어긋나지 않게 (2026-10-03) ──────────
#  그날 MacBook 의 옛 폴더에서 배포했다가 맥미니에서 올린 최신 변경(리서치 등)을
#  통째로 덮어쓴 일이 있었습니다. 그래서 올리기 전에 GitHub 의 main 과 견줍니다.
#    · 다른 기계가 더 새 것을 올려 두었으면 → 멈춥니다 (git pull 먼저)
#    · 배포가 끝나면 → 바뀐 것을 커밋해 GitHub 에 올립니다 (= 배포한 것이 곧 정본)
REPO="$(git rev-parse --show-toplevel 2>/dev/null)"
if [ -z "$REPO" ]; then
  echo; echo "[멈춤] 이 폴더는 git 저장소 안에 있지 않습니다."
  echo "~/dev/투자관련/minervini-web 에서 배포해 주세요."
  echo; read -n 1 -s -r -p "아무 키나 누르면 닫힙니다..."; exit 1
fi
echo; echo "GitHub 최신 버전과 견주는 중…"
if ! git fetch -q origin main; then
  echo "[멈춤] GitHub 에 닿지 못했습니다. 인터넷을 확인하고 다시 눌러 주세요."
  echo; read -n 1 -s -r -p "아무 키나 누르면 닫힙니다..."; exit 1
fi
BEHIND=$(git rev-list --count HEAD..origin/main)
if [ "$BEHIND" -gt 0 ]; then
  echo
  echo "[멈춤] 다른 기계에서 올린 더 새 버전이 GitHub 에 있습니다 (${BEHIND}개)."
  echo "이대로 올리면 그 변경이 사이트에서 사라집니다."
  echo "터미널에서  cd \"$REPO\" && git pull  을 한 뒤 다시 눌러 주세요."
  echo; read -n 1 -s -r -p "아무 키나 누르면 닫힙니다..."; exit 1
fi
echo "  최신입니다."

echo
echo "지금 올릴 화면 파일:"
ls -l public/screener/app.html | awk '{print "   "$5" 바이트   "$6" "$7" "$8}'
echo
echo "── 올리는 중입니다. 1~3분 걸립니다 ──"
echo
npx --yes vercel --prod --scope tradingmanagerkr
CODE=$?
echo
if [ $CODE -eq 0 ]; then
  echo "════════════════════════════════════════════"
  echo "  배포 끝났습니다."
  echo
  echo "  폰에서 tradingmanagerkr.com 을 열고"
  echo "  주소창 옆 새로고침을 **꾹 눌러** [사이트 데이터 지우고 새로고침]"
  echo "  을 하셔야 새 화면이 나옵니다."
  echo "  (그냥 새로고침하면 브라우저가 옛 파일을 그대로 보여줍니다)"
  echo "════════════════════════════════════════════"
  # 배포한 것을 GitHub 에도 올립니다 — 다른 기계가 이것을 받아 가게
  if [ -n "$(git status --porcelain -- .)" ]; then
    echo; echo "GitHub 에 올리는 중…"
    git add -- . && git commit -q -m "배포 $(date '+%Y-%m-%d %H:%M') ($(hostname -s))" \
      && git push -q origin HEAD:main \
      && echo "  GitHub 에도 올렸습니다." \
      || { echo "  [주의] GitHub 에 올리지 못했습니다. 이 화면을 Claude 에게 보내 주세요."
           echo "  (그대로 두면 다른 기계에서 배포할 때 이번 변경이 사라질 수 있습니다)"; }
  fi
else
  echo "════════════════════════════════════════════"
  echo "  배포가 실패했습니다 (코드 $CODE)."
  echo "  위에 찍힌 빨간 글씨를 그대로 복사해서 Claude 에게 보내 주세요."
  echo "════════════════════════════════════════════"
fi
echo
read -n 1 -s -r -p "아무 키나 누르면 이 창이 닫힙니다..."
