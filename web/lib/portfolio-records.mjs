// 포트폴리오 보유 기록의 형식 검사. 화면과 서버가 같은 규칙을 씁니다.
export const PORTFOLIO_STORAGE_KEY='tm26.fincept.portfolio.v1'
const ACTIONS=['add','edit','remove']
const finite=value=>typeof value==='number'&&Number.isFinite(value)
export const validTicker=value=>typeof value==='string'&&/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(value)
export const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)
  &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=80

export function validPortfolioLot(item){
  return !!item&&typeof item==='object'&&validId(item.id)&&validTicker(item.symbol)&&typeof item.name==='string'
    &&finite(item.quantity)&&item.quantity>0&&finite(item.averageCost)&&item.averageCost>0&&Number.isFinite(item.quantity*item.averageCost)
    &&validDay(item.acquiredOn)&&typeof item.createdAt==='string'&&typeof item.updatedAt==='string'
}
export function validPortfolioEntry(entry){
  return !!entry&&typeof entry==='object'&&validId(entry.id)&&ACTIONS.includes(entry.action)
    &&typeof entry.at==='string'&&validPortfolioLot(entry.position)
}
// 한 건을 바꾸는 요청. 수정은 바꾸기 전 기록을 함께 보내야 다른 창의 변경을 덮어쓰지 않습니다.
export function validPortfolioChange(entry){
  return validPortfolioEntry(entry)
    &&(entry.action!=='edit'||(validPortfolioLot(entry.before)&&entry.before.id===entry.position.id))
}
/** 저장된 묶음을 확인합니다. 보유 기록이 하나라도 이상하면 일부만 옮기지 않고 오류를 냅니다. */
export function checkRecords(data){
  if(data?.version!==1||!Array.isArray(data.positions)||!Array.isArray(data.events))throw new Error('저장 형식을 확인할 수 없습니다.')
  if(!data.positions.every(validPortfolioLot)||new Set(data.positions.map(p=>p.id)).size!==data.positions.length)
    throw new Error('저장된 보유 기록을 확인할 수 없습니다.')
  return {version:1,positions:data.positions,events:data.events.filter(validPortfolioEntry)}
}
/** 예전에 앱·브라우저 저장소에 남긴 기록. 읽기만 하고 지우거나 고치지 않습니다. */
export function parseLocalRecords(raw){
  return raw?checkRecords(JSON.parse(raw)):{version:1,positions:[],events:[]}
}
