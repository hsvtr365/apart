"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Share } from "./share";
import { ArrowLeft, ArrowRight, Sun, MoonStar, MessageCircleHeart, Compass, Pencil, UserPlus, Sparkles, LockKeyhole } from "lucide-react";
const titles = {
  daily: "나의 오늘 운세",
  question: "오늘의 고민점",
  life: "나의 평생 운세",
};
type Mode = keyof typeof titles;
const details = { daily: { icon: Sun, desc: "생년월일로 만나는 오늘의 흐름", tone: "sun" }, question: { icon: MessageCircleHeart, desc: "마음에 걸리는 질문 하나", tone: "rose" }, life: { icon: Compass, desc: "나의 기질과 앞으로의 시간", tone: "lavender" } };
const empty = {
  birth: "",
  calendar: "solar",
  leap: false,
  time: "",
  gender: "",
  question: "",
  moment: "",
};
function koreaNow() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .replace(" ", "T");
}
export default function Fortune() {
  const [form, setForm] = useState(empty),
    [screen, setScreen] = useState(""),
    [result, setResult] = useState<{ screen: string; lines: string[] } | null>(
      null,
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const resultId = useRef(0);
  function move(next: string) {
    history.pushState(null, "", next ? "#" + next : location.pathname);
    setScreen(next);
    setError("");
  }
  useEffect(() => {
    function sync() {
      pending.current?.abort();
      setBusy(false);
      setError("");
      const next = location.hash.slice(1);
      setScreen(next);
      if (!next) {
        setForm(empty);
        setResult(null);
      } else if (next.split("/")[0] === "question") {
        setForm((prev) =>
          prev.moment ? prev : { ...prev, moment: koreaNow() },
        );
      }
    }
    function restored(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("pageshow", restored);
    return () => {
      pending.current?.abort();
      window.removeEventListener("popstate", sync);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  const [key] = screen.split("/");
  const lines = result?.screen === screen ? result.lines : null;
  const mode = Object.hasOwn(titles, key) ? (key as Mode) : null;
  function enter(m: Mode, clear = false) {
    setResult(null);
    setForm((prev) => ({
      ...(clear ? empty : prev),
      moment: (!clear && prev.moment) || koreaNow(),
    }));
    move(m);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const input =
        mode === "question"
          ? { mode, question: form.question, moment: form.moment }
          : {
              mode,
              birth: form.birth,
              calendar: form.calendar,
              leap: form.calendar === "lunar" && form.leap,
              time: form.time,
              gender: form.gender,
            };
      const res = await fetch("/api/fortune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok)
        throw Error(
          res.status === 422 || res.status === 400
            ? "날짜와 윤달 여부, 시각을 확인해 주세요."
            : "잠시 후 다시 시도해 주세요.",
        );
      const data = await res.json();
      if (!controller.signal.aborted) {
        const next = mode + "/result/" + ++resultId.current;
        setResult({ screen: next, lines: data.lines });
        move(next);
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "다시 시도해 주세요.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function field(k: keyof typeof empty, value: string | boolean) {
    setResult(null);
    setForm((prev) => ({ ...prev, [k]: value }));
  }
  return (
    <main className="fortune">
      <Link href="/" className="fortune-back"><ArrowLeft size={18} aria-hidden="true" /> 마을 홈</Link>
      {!mode ? (
        <>
          <header className="fortune-intro"><span className="fortune-eyebrow"><Sparkles size={15} aria-hidden="true" /> 햇빛마을의 작은 운세</span><h1>오늘의 마음에<br />작은 쉼표 하나<span>.</span></h1><p>궁금한 하루, 가볍게 펼쳐보세요.</p></header>
          <Link className="fortune-hero" href="/play/fortune/today">
            <span className="hero-copy"><span className="hero-kicker">FOR OUR NEIGHBORHOOD</span><strong>오늘의 동네 운세</strong><span>우리 동네에 찾아온<br />오늘의 이야기를 열어보세요.</span><span className="hero-cta">오늘의 카드 열기 <ArrowRight size={17} aria-hidden="true" /></span></span>
            <span className="hero-illustration" aria-hidden="true"><span className="hero-orbit orbit-one"/><span className="hero-orbit orbit-two"/><MoonStar size={48} strokeWidth={1.2}/><Sparkles className="hero-sparkle" size={19}/></span>
          </Link>
          <div className="fortune-section-heading"><h2>나를 위한 운세</h2><span>로그인 없이 바로 보기</span></div>
          <div className="choices">
            {(Object.keys(titles) as Mode[]).map((m) => { const item = details[m]; const ModeIcon = item.icon; return (
              <button className="fortune-menu-card" key={m} onClick={() => enter(m)}>
                <span className={"fortune-menu-icon " + item.tone}><ModeIcon size={23} strokeWidth={1.6} aria-hidden="true" /></span>
                <span className="fortune-menu-copy"><strong>{titles[m]}</strong><small>{item.desc}</small></span>
                <ArrowRight className="fortune-arrow" size={19} aria-hidden="true" />
              </button>
            ); })}
          </div>
          <p className="fortune-privacy"><LockKeyhole size={15} aria-hidden="true" /> 입력한 정보는 저장하지 않아요</p>
        </>
      ) : (
        <>
          <button
            disabled={busy}
            onClick={() => {
              setForm(empty);
              setResult(null);
              move("");
            }}
            className="fortune-back fortune-back-button"
          >
            <ArrowLeft size={18} aria-hidden="true" /> 운세 메뉴
          </button>
          <header className="fortune-form-header"><span className={"fortune-menu-icon " + details[mode].tone}>{mode === "daily" ? <Sun aria-hidden="true" /> : mode === "life" ? <Compass aria-hidden="true" /> : <MessageCircleHeart aria-hidden="true" />}</span><h1>{titles[mode]}</h1><p>{details[mode].desc}</p></header>
          {lines && lines.length > 0 ? (
            <>
              <article className="fortune-result" aria-live="polite"><span className="result-eyebrow"><Sparkles size={15} aria-hidden="true" /> 당신을 위한 이야기</span>
                <h2 className="text-xl font-bold">{lines[0]}</h2>
                {mode === "question" && <p>{form.question}</p>}
                {lines.slice(1).map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
              </article>
              <button className="fortune-action" onClick={() => move(mode)}><Pencil size={18} aria-hidden="true" /> 입력 수정</button>
              <button className="fortune-action" onClick={() => enter(mode, true)}><UserPlus size={18} aria-hidden="true" /> {mode === "question" ? "새로운 고민 보기" : "다른 사람 보기"}</button>
              {mode !== "question" && (
                <button
                  className="fortune-action"
                  onClick={() => enter(mode === "daily" ? "life" : "daily")}
                >
                  <Sparkles size={18} aria-hidden="true" /> 이 입력으로 {mode === "daily" ? "평생" : "오늘"} 운세 보기
                </button>
              )}
              <Share personal />
            </>
          ) : (
            <form autoComplete="off" onSubmit={submit}>
              <fieldset disabled={busy}>
                {mode === "question" ? (
                  <>
                    <label>
                      고민 한 문장
                      <textarea
                        required
                        maxLength={200}
                        value={form.question}
                        onChange={(e) => field("question", e.target.value)}
                      />
                    </label>
                    <label>
                      질문 시각 (한국 시간)
                      <input
                        required
                        type="datetime-local"
                        value={form.moment}
                        onChange={(e) => field("moment", e.target.value)}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      달력
                      <select
                        value={form.calendar}
                        onChange={(e) => field("calendar", e.target.value)}
                      >
                        <option value="solar">양력</option>
                        <option value="lunar">음력</option>
                      </select>
                    </label>
                    <label>
                      생년월일
                      {form.calendar === "solar" ? (
                        <input
                          type="date"
                          required
                          min="1900-01-01"
                          max={koreaNow().slice(0, 10)}
                          value={form.birth}
                          onChange={(e) => field("birth", e.target.value)}
                        />
                      ) : (
                        <input
                          required
                          placeholder="예: 1995-02-30"
                          pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}"
                          value={form.birth}
                          onChange={(e) => field("birth", e.target.value)}
                        />
                      )}
                    </label>
                    {form.calendar === "lunar" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={form.leap}
                          onChange={(e) => field("leap", e.target.checked)}
                        />
                        윤달에 태어났어요
                      </label>
                    )}
                    {mode === "life" && (
                      <>
                        <label>
                          출생 시각 (한국 시간 · 모르면 비워 두세요)
                          <input
                            type="time"
                            value={form.time}
                            onChange={(e) => field("time", e.target.value)}
                          />
                        </label>
                        <label>
                          대운 계산 기준
                          <select
                            value={form.gender}
                            onChange={(e) => field("gender", e.target.value)}
                          >
                            <option value="">선택 없이 기본 풀이</option>
                            <option value="male">남성</option>
                            <option value="female">여성</option>
                          </select>
                        </label>
                      </>
                    )}
                  </>
                )}
              </fieldset>
              <small>
                <LockKeyhole size={15} aria-hidden="true" /> 입력은 저장하지 않아요. 운세를 나가거나 새로고침하면 지워져요.
              </small>
              {error && <p role="alert">{error}</p>}
              <button className="primary" disabled={busy}>
                {busy ? "풀이하는 중…" : "운세 보기"}
              </button>
            </form>
          )}
        </>
      )}
    </main>
  );
}
