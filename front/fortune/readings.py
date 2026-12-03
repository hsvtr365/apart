"""Public cards and ephemeral readings. Upstream engines: see SOURCE.md."""
import json
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from lunar_python import Solar, Lunar
from calendar_core import validate_leap_month
import bazi_cli
import qimen_cli
import ziwei_cli

KST = ZoneInfo("Asia/Seoul")
DOORS = {
    "开门": ("새로운 시작", ["이웃에게 먼저 인사하기", "새 산책길 걸어보기", "궁금했던 가게 들르기", "새 모임 살펴보기"]),
    "休门": ("잠깐의 쉼", ["벤치에서 쉬기", "따뜻한 차 마시기", "하늘 올려다보기", "느린 걸음으로 걷기"]),
    "生门": ("작은 발견", ["새로 난 잎 찾아보기", "동네 소식 읽기", "새 메뉴 맛보기", "계절의 색 찾아보기"]),
    "伤门": ("다정한 돌봄", ["자전거 바퀴 살피기", "화분 돌보기", "친구 안부 묻기", "신발끈 고쳐 매기"]),
    "杜门": ("차분한 집중", ["책 한 쪽 읽기", "알림 잠시 끄기", "할 일 하나 끝내기", "책상 한 칸 비우기"]),
    "景门": ("나만의 표현", ["풍경 한 장 남기기", "감사 한 줄 쓰기", "콧노래 부르기", "좋았던 순간 그리기"]),
    "死门": ("가벼운 마무리", ["미뤘던 답장 보내기", "헌 종이 정리하기", "빌린 물건 돌려주기", "완료한 일 지우기"]),
    "惊门": ("기분 전환", ["반대 방향으로 걷기", "새 노래 듣기", "창문 열기", "자리 옮겨 쉬기"]),
}
ELEMENTS = ["나무", "불", "흙", "쇠", "물"]
TRAITS = ["새 일을 시작하는 힘", "생각을 표현하는 힘", "꾸준히 쌓는 힘", "우선순위를 정하는 힘", "다른 관점을 듣는 힘"]
ACTIONS = ["작은 목표 하나를 시작해 보세요.", "생각을 한 문장으로 전해 보세요.", "하던 일을 한 단계 마무리해 보세요.", "오늘 가장 중요한 일 하나를 골라 보세요.", "상대의 이야기를 먼저 들어 보세요."]

def door(moment):
    return qimen_cli.build_output({"time_input": moment, "location": {"timezone": "Asia/Seoul"}})["chart"]["zhishi"]["door"]

def reading(p):
    today = datetime.now(KST).date()
    if p["mode"] == "question":
        moment = datetime.fromisoformat(p["moment"])
        theme, actions = DOORS[door(moment.strftime("%Y-%m-%d %H:%M"))]
        question = p["question"]
        prompt = ("상대에게 전하고 싶은 말 한 줄을 적어보세요." if any(w in question for w in ("친구", "가족", "관계", "연락")) else
                  "선택지마다 내일 바로 해볼 수 있는 일을 적어보세요." if any(w in question for w in ("선택", "할까", "고민", "결정")) else "이 고민에서 내가 바꿀 수 있는 부분 하나를 적어보세요.")
        return [theme, prompt, "잠깐의 미션 · " + actions[moment.hour % 4]]
    y,m,d = map(int,p["birth"].split("-"))
    if p["calendar"] == "lunar":
        if p["leap"]: validate_leap_month(y,m)
        s = Lunar.fromYmd(y,-m if p["leap"] else m,d).getSolar()
        civil = date(s.getYear(),s.getMonth(),s.getDay())
    else:
        civil = date(y,m,d)
    if civil > today: raise ValueError()
    day = Solar.fromYmd(civil.year,civil.month,civil.day).getLunar().getDayGanIndex() // 2
    if p["mode"] == "daily":
        now = Solar.fromYmd(today.year,today.month,today.day).getLunar().getDayGanIndex() // 2
        return [ELEMENTS[day] + "의 하루", "내 일간의 오행은 " + ELEMENTS[day] + ", 오늘의 오행은 " + ELEMENTS[now] + "입니다.", ACTIONS[(now-day)%5]]
    lines = [TRAITS[day], "일간의 오행 · " + ELEMENTS[day]]
    if not p["time"] or not p["gender"]:
        return lines + ["생년월일의 일간으로 본 기본 성향입니다. 출생 시각과 대운 계산 기준을 입력하면 시기별 흐름도 볼 수 있어요."]
    args = {"birth_time": f"{civil} {p['time']}", "calendar_type":"solar", "gender":p["gender"], "late_zi_rule":"same_day"}
    periods = bazi_cli.build_output(args)["dayun"]["periods"]
    chart = ziwei_cli.build_output(args)["chart"]
    lines.append("자미두수 명궁 · " + chart["ming_gong"]["ganzhi"] + " / " + chart["wuxing_ju"]["name"])
    for span in [v for v in periods if v["end_year"] >= today.year][:3]:
        ix = bazi_cli.STEMS.index(span["ganzhi"][0]) // 2
        lines.append(f"{span['start_year']}–{span['end_year']} · {TRAITS[ix]}")
    return lines

if __name__ == "__main__":
    if sys.argv[1:] == ["--cards"]:
        start = date(2026,1,1)
        cards, counts = {}, {}
        for i in range(731):
            dt = start + timedelta(days=i)
            key = door(f"{dt} 12:00")
            title, actions = DOORS[key]
            n = counts.get(key,0)
            cards[str(dt)] = [title, actions[n%4]]
            counts[key] = n+1
        print(json.dumps(cards,ensure_ascii=False,indent=1))
    else:
        try: print(json.dumps(reading(json.load(sys.stdin))))
        except (ValueError, KeyError, OverflowError, IndexError): sys.exit(2)
        except Exception: sys.exit(2)
