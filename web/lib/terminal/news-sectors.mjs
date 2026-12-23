// 나라별 '대표 기업' 검색에 쓰는 회사 이름. 제목에 이 이름이 실제로 나와야 그 업종 기사로 친다.
export const COMPANY_NAMES={
  semiconductor:{KR:['삼성전자','SK하이닉스','한미반도체'],JP:['Tokyo Electron','Rapidus','Kioxia','Renesas','Sony'],CN:['SMIC','Huawei','Hua Hong','YMTC','CXMT'],US:['Nvidia','Intel','Micron','AMD','Qualcomm','Broadcom'],EU:['ASML','Infineon','STMicroelectronics','NXP']},
  automotive:{KR:['현대차','현대자동차','기아','현대모비스'],JP:['Toyota','Honda','Nissan','토요타','도요타','혼다','닛산'],CN:['BYD','Geely','NIO','CATL','비야디'],US:['Tesla','General Motors','Ford','GM','테슬라','포드'],EU:['Volkswagen','Mercedes-Benz','BMW','Stellantis','Renault','폭스바겐','벤츠']},
  refining:{KR:['SK이노베이션','GS칼텍스','에쓰오일','롯데케미칼','LG화학'],JP:['ENEOS','Mitsui Chemicals','Idemitsu'],CN:['Sinopec','PetroChina','CNOOC'],US:['ExxonMobil','Exxon','Chevron','Dow Chemical'],EU:['Shell','BP','TotalEnergies','BASF']},
  renewable:{KR:['한국전력','두산에너빌리티','한화솔루션','한수원'],JP:['Kansai Electric','Tokyo Electric','Mitsubishi Heavy'],CN:['LONGi','Goldwind','CGN','State Grid'],US:['NextEra','First Solar','GE Vernova'],EU:['Orsted','Vestas','Siemens Gamesa','Iberdrola','EDF']},
  telecom:{KR:['SK텔레콤','KT','LG유플러스'],JP:['NTT','KDDI','SoftBank'],CN:['China Mobile','China Telecom','China Unicom','Huawei'],US:['Verizon','AT&T','T-Mobile'],EU:['Vodafone','Deutsche Telekom','Orange','Telefonica']},
  space:{KR:['한화에어로스페이스','한국항공우주','항우연'],JP:['JAXA','Mitsubishi Heavy','ispace'],CN:['CASC','CNSA','LandSpace','Shenzhou'],US:['SpaceX','Blue Origin','Rocket Lab','NASA','Lockheed'],EU:['ESA','Arianespace','Airbus','OHB']},
  finance:{KR:['한국은행','금융위원회','금융감독원'],JP:['Bank of Japan','Ministry of Finance'],CN:["People's Bank of China",'PBOC'],US:['Federal Reserve','Treasury','SEC'],EU:['ECB','European Commission','Bank of England']},
}
export const SECTOR_RULES=[
  ['semiconductor',/반도체|파운드리|하이닉스|삼전닉스|엔비디아|마이크론|웨이퍼|디램|D램|낸드|팹|전력칩|메모리|\b(?:semiconductors?|foundry|HBM\d*|DRAM|NAND|TSMC|Nvidia|Micron|ASML|AMD|Intel|Qualcomm|Broadcom)\b/i],
  ['automotive',/자동차|완성차|현대차|현대모비스|기아|전기차|수소차|자율주행|테슬라|도요타|토요타|폭스바겐|벤츠|아반떼|타이어|로보택시|\b(?:automotive|automakers?|vehicles?|EVs?|Tesla|Hyundai|Kia|Toyota|Volkswagen|BYD|Ford|GM)\b/i],
  ['refining',/정유|석유화학|화학|석화|나프타|에틸렌|정제마진|석유|국제유가|(?<![가-힣])유가|원유|천연가스|에쓰오일|에스오일|SK이노베이션|SK에너지|GS칼텍스|HD현대오일뱅크|롯데케미칼|금호석유|\b(?:oil|petroleum|petrochemicals?|chemicals?|refiner(?:y|ies|s)?|naphtha|ethylene|OPEC\+?|LNG|LPG|WTI|Brent|natural gas|Exxon|Chevron|Shell|Aramco|S-Oil|LyondellBasell|BASF)\b/i],
  ['renewable',/신재생|재생에너지|재생 에너지|신재생에너지|원전|원자력|소형모듈원자로|SMR|태양광|풍력|수소|연료전지|전력망|발전소|한전|한국전력|에너지저장|\b(?:renewables?|renewable energy|clean energy|solar|wind power|offshore wind|nuclear|hydrogen|fuel cells?|power grid|utilities|battery storage|SMR)\b/i],
  ['telecom',/통신|이동통신|통신사|SK텔레콤|SKT|LG유플러스|유플러스|알뜰폰|기지국|주파수|요금제|통신망|(?<![가-힣])5G|(?<![가-힣])6G|\b(?:telecoms?|telecommunications?|wireless carriers?|5G|6G|KT|SKT|Verizon|AT&T|T-Mobile|Vodafone)\b/i],
  ['space',/우주|위성|발사체|누리호|로켓|항공우주|스페이스\s?X|스페이스엑스|스타링크|한화에어로스페이스|한국항공우주|달 탐사|\b(?:space ?(?:X|exploration|industry|launch|station|agency|race|economy|force)|satellites?|rockets?|SpaceX|Starlink|Starship|NASA|Blue Origin|Rocket Lab|launch vehicles?|lunar)\b/i],
  ['finance',/금융시장|금융|증시|코스피|코스닥|금리|환율|국채|채권|연준|한국은행|한은|은행|증권사|외환|주가|\b(?:Fed|FOMC|Treasur(?:y|ies)|bonds?|yields?|interest rates?|stocks?|equities|Wall Street|S&P 500|Nasdaq|Dow Jones|forex|central bank|ECB|BOJ)\b/i],
]

// 일본어·중국어 제목용 업종 낱말(2026-12-22). 한글 규칙과 따로 두어 서로 오분류하지 않게 한다.
export const LOCAL_RULES=[
  ['semiconductor',/半導体|半导体|芯片|晶圆|晶片|集成电路|メモリ|ラピダス|キオクシア|東京エレクトロン|台積電|台积电|エヌビディア|英伟达|中芯国际|光刻/],
  ['automotive',/自動車|自动车|汽车|新能源车|電気自動車|电动车|トヨタ|ホンダ|日産|比亚迪|特斯拉|テスラ|自動運転|自动驾驶|智能驾驶|車載/],
  ['refining',/石油|原油|石化|化工|ガソリン|製油|炼化|炼油|天然ガス|天然气|油价|原油価格|エチレン/],
  ['renewable',/再生可能|再エネ|太陽光|太阳能|光伏|风电|風力|原発|原子力|核电|水素|氢能|储能|蓄電|洋上風力/],
  ['telecom',/通信|移动通信|电信|携帯|ドコモ|KDDI|ソフトバンク|中国移动|中国电信|中国联通|华为|5G|6G/],
  ['space',/宇宙|航天|卫星|衛星|ロケット|火箭|JAXA|载人|探月|月面|みちびき|スペース/],
  ['finance',/日銀|日本銀行|株価|日経平均|円相場|円安|円高|利上げ|利下げ|国債|央行|人民银行|A股|股市|汇率|利率|证券|株式|金融|经济|银行|基金|债券|人民币|财政|货币政策|降息|加息|美联储|关税/],
]
// Companies and public speakers are matching terms, not a claim about current roles.
export const LEADERS=[
  {sector:'semiconductor',company:'SK하이닉스·SK',names:['최태원','곽노정','Chey Tae-won','Chey Taewon'],terms:['SK하이닉스','SK hynix']},
  {sector:'semiconductor',company:'삼성전자',names:['전영현','노태문'],terms:['삼성전자','Samsung']},
  {sector:'semiconductor',company:'Nvidia',names:['젠슨 황','젠슨황','Jensen Huang'],terms:['엔비디아','Nvidia']},
  {sector:'semiconductor',company:'AMD',names:['리사 수','리사수','Lisa Su'],terms:['AMD']},
  {sector:'semiconductor',company:'TSMC',names:['웨이저자','C.C. Wei','C. C. Wei'],terms:['TSMC']},
  {sector:'semiconductor',company:'Micron',names:['산제이 메흐로트라','Sanjay Mehrotra'],terms:['마이크론','Micron']},
  {sector:'automotive',company:'현대차·기아',names:['정의선','호세 무뇨스','송호성','Jose Munoz','José Muñoz','Euisun Chung'],terms:['현대차','현대자동차','기아','Hyundai','Kia']},
  {sector:'automotive',company:'Tesla',names:['일론 머스크','Elon Musk'],terms:['테슬라','Tesla']},
  {sector:'automotive',company:'Toyota',names:['도요다 아키오','사토 고지','Koji Sato','Akio Toyoda'],terms:['도요타','토요타','Toyota']},
  {sector:'automotive',company:'GM·Ford·Volkswagen',names:['메리 바라','짐 팔리','올리버 블루메','Mary Barra','Jim Farley','Oliver Blume'],terms:['GM','Ford','Volkswagen']},
  {sector:'refining',company:'SK이노베이션·GS칼텍스·S-Oil',names:['최재원','허세홍','안와르 알 히즈아지'],terms:['SK이노베이션','SK에너지','GS칼텍스','에쓰오일','S-Oil']},
  {sector:'refining',company:'ExxonMobil',names:['대런 우즈','Darren Woods'],terms:['Exxon','ExxonMobil']},
  {sector:'refining',company:'Chevron',names:['마이크 워스','Mike Wirth'],terms:['Chevron']},
  {sector:'refining',company:'Shell',names:['와엘 사완','Wael Sawan'],terms:['Shell']},
  {sector:'refining',company:'정유·화학 주요 기업',names:[],terms:['BP','TotalEnergies','ConocoPhillips','ADNOC','TC Energy','Delek']},
  {sector:'refining',company:'Saudi Aramco',names:['아민 나세르','Amin Nasser'],terms:['Aramco','아람코']},
  {sector:'renewable',company:'한국전력·두산에너빌리티·한화큐셀',names:['김동철','정연인','류두형'],terms:['한국전력','한전','두산에너빌리티','한화솔루션','한화큐셀']},
  {sector:'renewable',company:'Orsted·NextEra·First Solar',names:['Mads Nipper','John Ketchum','Mark Widmar'],terms:['Orsted','NextEra','First Solar','Vestas']},
  {sector:'telecom',company:'SK텔레콤·KT·LG유플러스',names:['유영상','김영섭','홍범식'],terms:['SK텔레콤','SKT','KT','LG유플러스']},
  {sector:'telecom',company:'Verizon·AT&T·T-Mobile',names:['Hans Vestberg','John Stankey','Srini Gopalan'],terms:['Verizon','AT&T','T-Mobile']},
  {sector:'space',company:'SpaceX',names:['그윈 숏웰','Gwynne Shotwell'],terms:['스페이스X','SpaceX']},
  {sector:'space',company:'한화에어로스페이스·KAI',names:['김승연','김동관','강구영'],terms:['한화에어로스페이스','한국항공우주','KAI']},
  {sector:'space',company:'Blue Origin·Rocket Lab',names:['제프 베이조스','Jeff Bezos','Peter Beck'],terms:['Blue Origin','Rocket Lab']},
  {sector:'finance',company:'한국은행·금융당국',names:['이창용'],terms:['한국은행','한은','금융위원회','금융감독원']},
  {sector:'finance',company:'Federal Reserve',names:['제롬 파월','Jerome Powell'],terms:['연준','Fed','Federal Reserve']},
  {sector:'finance',company:'JPMorgan·BlackRock',names:['제이미 다이먼','래리 핑크','Jamie Dimon','Larry Fink'],terms:['JPMorgan','BlackRock']},
]
const speech=/인터뷰|강연|특강|기조연설|대담|간담회|기자회견|연설|발언|밝혔|강조|진단|전망|경고|말했|[“”「」]|\b(?:interview|keynote|speech|speaks?|says?|said|tells?|told|warns?|expects?|predicts?|sees|outlook|conversation|fireside|downplays?|forecasts?|earnings call|conference call)\b/i
const executive=/회장|대표|사장|총수|\b(?:CEO|chairman|chairwoman|chair|chief executive|president)\b/i
const contains=(text,term)=>/[가-힣]/.test(term)?text.includes(term):new RegExp('(^|[^a-z0-9])'+term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^a-z0-9])','i').test(text)
export function leadership(item){
  const title=item.title||''
  if(!speech.test(title))return {kind:'news',speakers:[],companies:[],sectors:[]}
  if(/동거인|노소영|이혼|재산분할|벌금|간첩|징역|소환장|기념촬영|강연 나서는|특강 안내|강연 위해|발언하는|기다리는|\[포토\]|\[사진\]/.test(title))return {kind:'news',speakers:[],companies:[],sectors:[]}
  const matches=LEADERS.filter(row=>row.names.some(name=>contains(title,name))||(executive.test(title)&&row.terms.some(term=>contains(title,term))))
  const relevant=matches.filter(row=>!(row.company==='Tesla'&&!/테슬라|Tesla|자동차|전기차|자율주행|vehicle|car |automot|robotaxi|cybertruck/i.test(title)))
  return {kind:relevant.length?'leadership':'news',speakers:[...new Set(relevant.flatMap(row=>row.names.filter(name=>contains(title,name))))],companies:[...new Set(relevant.map(row=>row.company))],sectors:[...new Set(relevant.map(row=>row.sector))]}
}
export function newsSectors(item){
  // A title about edible oil is not energy coverage.
  const title=String(item.title||'').replace(/\b(?:olive|cooking|palm|soybean|edible|essential|vegetable|sunflower|canola)\s+oil\b/gi,'')
  const found=[...new Set([...SECTOR_RULES.filter(([,rule])=>rule.test(title)).map(([id])=>id),...(/[\u3040-\u30ff\u4e00-\u9fff]/.test(title)&&!/[가-힣]/.test(title)?LOCAL_RULES.filter(([,rule])=>rule.test(title)).map(([id])=>id):[]),...leadership(item).sectors])]
  // 예전 '에너지' 탭을 둘로 나눴으므로, 정유/화학 기사는 신재생 탭에 겹쳐 띄우지 않는다.
  // KIA 타이거즈 등 스포츠 기사는 자동차 업종이 아니다.
  const notCars=/타이거즈|프로야구|KBO|야구|프로농구|프로배구|K리그|골프/.test(title)||(/\bKIA\b/.test(title)&&!/자동차|현대|PBV|EV\d|스포티지|카니발|쏘렌토|셀토스|니로|전기차|Hyundai/.test(title))
  const ids=notCars?found.filter(id=>id!=='automotive'):found
  // 나라별 '대표 기업' 검색으로 들어온 기사는 제목에 업종 낱말이 없어도 검색한 업종에 넣는다.
  if(!ids.length&&item.topic==='company'&&item.feedSector&&Object.values(COMPANY_NAMES[item.feedSector]||{}).flat().some(name=>contains(title,name)))return [item.feedSector]
  return ids.includes('refining')?ids.filter(id=>id!=='renewable'):ids
}
export function annotateNews(item){
  const details=leadership(item)
  return {...item,sectors:newsSectors(item),kind:details.kind,speakers:details.speakers,companies:details.companies}
}
