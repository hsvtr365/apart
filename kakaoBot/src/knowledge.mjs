export const WEATHER_UNKNOWN = '날씨 정보가 연결되어 있지 않아 현재 날씨는 알 수 없어요. 기상청이나 날씨 앱에서 확인해주세요.';
export const LIVE_UNKNOWN = '그 정보는 실시간으로 조회할 수 없어 정확히 알 수 없어요. 확인된 자료 없이 추측해서 답하지 않을게요.';
export function isFictionRequest(text) {
  if (/(?:동화|소설|허구|상상|창작).*(?:말고|아니)|(?:실제|진짜|현실).*날씨/.test(text)) return false;
  return /동화|소설|허구|가상의|상상 속|이야기.*(?:지어|만들)/.test(text);
}
export function unsupportedQuestion(text) {
  if (isFictionRequest(text)) return null;
  const general = /날씨란|날씨와\s*기후|날씨의?\s*(?:뜻|정의)|비가?\s*오는\s*(?:이유|원리)|기온의?\s*(?:뜻|정의)/.test(text);
  if (!general && /날씨|일기예보|기상예보|미세먼지|초미세먼지|강수확률|체감온도|일교차|대기질|황사|우산|기온|습도|하늘.*(?:맑|흐|어때)|비(?:가)?\s*(?:와|오나|오니|올까|올지|오고|내리)|눈(?:이)?\s*(?:와|오나|올까|오고|내리)/.test(text)) return WEATHER_UNKNOWN;
  if (/최신\s*뉴스|속보|실시간\s*(?:뉴스|교통|시세)|(?:오늘|지금|현재).*?(?:주가|환율|시세|경기\s*결과|버스.*도착)/.test(text)) return LIVE_UNKNOWN;
  return null;
}
// Reject spontaneous weather claims even when a vague chat prompt was misclassified.
export function claimsCurrentWeather(text) {
  return /(?:오늘|지금|현재|햇빛마을|우리\s*마을)[^.!?\n]{0,55}(?:맑|화창|비가\s*(?:와|오|내)|눈이\s*(?:와|오|내)|기온.{0,12}\d|미세먼지.{0,12}(?:좋|나쁨|보통))/.test(text)
    || /(?:날씨|하늘)(?:은|는|이|가)?[^.!?\n]{0,18}(?:맑|화창|흐리|흐려)/.test(text);
}
