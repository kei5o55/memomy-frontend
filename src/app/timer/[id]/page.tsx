//src/pages/TimerPage.tsx
"use client";
import { useEffect, useMemo, useRef, useState, use } from "react";
import { startTransition } from 'react';
import type { DraftCommit } from "../../../components/CommitModal";
import CommitModal from "../../../components/CommitModal";
import ArtLightbox from "@/components/minor/ArtLightbox";
import  ReferenceList  from "@/components/ReferenceList";
import {
  loadSessionsIdb,
  saveSessionsIdb,
  loadProjectsIdb,
  loadCommitsIdb,
  addCommitIdb,
  clearSessionsIdb,
  loadReferenceImagesIdb,
} from "../../../logic/storage-idb";
import { loadProjects,loadCommits,createCommit,} from "../../../logic/api-request";
import { useRouter } from "next/navigation";
import type { Project, TimerMode, WorkSession,Commit, ProjectReferenceImage } from "../../../logic/types";
import type { NewCommitInput } from "../../../logic/api-types";
import { HOST_URL } from "@/logic/url";


const isApiMode = process.env.NEXT_PUBLIC_API_MODE === "true";


function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatMs(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

function playSE(src: string) {
  const audio = new Audio(src);
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function TimerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // sessions: 進行中の作業状態（WorkSession）。モードに関係なく常に IndexedDB に保持
  // commits : 確定済みの作業ログ。API / IndexedDB のどちらかから読む
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [commits,setCommits]=useState<Commit[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  // ポモドーロの状態はページ内だけで管理（永続化しない）
  const [pomodoroEnabled, setPomodoroEnabled] = useState(false);
  const [phase, setPhase] = useState<TimerMode>("idle");
  const [phaseStartedAt, setPhaseStartedAt] = useState<number | null>(null);
  const [completedPomodoros, setCompletedPomodoros] = useState(0);
  const [phasePausedAt, setPhasePausedAt] = useState<number | null>(null);
  
  //ReferenceList用画像state
  const [images,setImages] = useState<ProjectReferenceImage[]>([]);

  // Blob画像のURLキャッシュ
  const [imageUrlMap,] = useState<Record<string, string>>({});

  const [time, setTime] = useState<string>(new Date().toLocaleTimeString("ja-JP"));
  const [timerFlag,setTimerFlag] = useState(true);//タイマー or timeの切り替えステート
  useEffect(() => {
    const timer = setInterval(() => {//setIntervalによって毎秒setTimeが走り、stateが更新。結果timeが毎秒増えて行ってるよん
      setTime(new Date().toLocaleTimeString("ja-JP"));
    }, 1000);

    return () => clearInterval(timer);
  }, []); // 空配列を指定して初回マウント時だけタイマーを動かす

  const resolvedParams = use(params);
  const projectId = resolvedParams.id;

  const selectedProject = useMemo(() => {
    if (!projectId) return null;
    return projects.find((p) => p.id === projectId) ?? null;
  }, [projectId, projects]);

  // 初回マウント時にプロジェクト・セッション・作業ログをまとめて読み込む
  // （cancelled はアンマウント後に setState しないためのフラグ）
  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const isApiMode = process.env.NEXT_PUBLIC_API_MODE === "true";

        const [loadedProjects, loadedSessions, loadedCommits,loadedReferenceImagesIdb] = await Promise.all([
          isApiMode ? loadProjects() : loadProjectsIdb(),
          loadSessionsIdb(), // WorkSession は常時 IndexedDB から復元
          isApiMode ? loadCommits() : loadCommitsIdb(),
          loadReferenceImagesIdb(projectId),
        ]);

        if (cancelled) return;

        setProjects(loadedProjects);
        setSessions(loadedSessions);
        setCommits(loadedCommits);
        setLoadedOnce(true);
        setImages(loadedReferenceImagesIdb);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();

    return () => {
      cancelled = true;
    };
  }, []);//初回マウント時に読み込みたい（該当projectIdの参考画像とか）ので、ここは空配列でok

  const projectCommits =useMemo(
    ()=>commits.filter((s)=>s.projectId===projectId),[commits,projectId]
  );


  function isSameLocalDay(t1: number, t2: number) {
    const a = new Date(t1);
    const b = new Date(t2);
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  function sumMs(list: { durationMs: number }[]) {
    return list.reduce((acc, x) => acc + x.durationMs, 0);
  }

  const [draftCommit, setDraftCommit] = useState<DraftCommit | null>(null);
  const [isCommitOpen, setIsCommitOpen] = useState(false);

  const pomodoroWorkMs =
    (selectedProject?.pomodoroWorkMinutes ?? 25) * 60 * 1000;
  const pomodoroBreakMs =
    (selectedProject?.pomodoroBreakMinutes ?? 5) * 60 * 1000;

  // 経過時間の表示用「現在時刻」。計測中だけ定期的に更新して再描画させる
  const [now, setNow] = useState<number>(() => Date.now());

  // このプロジェクトの未終了セッション（activeSession）を、状態別に running / paused として派生させる
  const activeSession = useMemo(
    () =>
      sessions.find((s) => s.projectId === projectId && s.endedAt == null) ??
      null,
    [sessions, projectId]
  );

  const running = useMemo(
    () =>
      sessions.find(
        (s) =>
          s.projectId === projectId &&
          s.endedAt == null &&
          s.status === "running"
      ) ?? null,
    [sessions, projectId]
  );

  const paused = useMemo(
    () =>
      sessions.find(
        (s) =>
          s.projectId === projectId &&
          s.endedAt == null &&
          s.status === "paused"
      ) ?? null,
    [sessions, projectId]
  );

  //ノート入力
  // セッションが切り替わったら（復元・開始・終了時）メモ欄をそのセッションの内容で初期化する。
  // useEffect ではなくレンダー中に setState する「前回値と比較する」パターン
  const [prevSessionId, setPrevSessionId] = useState(activeSession?.id);
  const [note, setNote] = useState(activeSession?.note ?? "");

  if (activeSession?.id !== prevSessionId) {
    setPrevSessionId(activeSession?.id);
    setNote(activeSession?.note ?? "");
  }

  // sessions が変わるたびに IndexedDB へ保存（リロード時の復元用）。
  // 読み込み完了前に空配列で上書きしないよう loadedOnce で待つ
  useEffect(() => {
    if (!loadedOnce) return;
    void saveSessionsIdb(sessions);
  }, [sessions, loadedOnce]);

  // 計測中のみ 250ms ごとに now を更新（一時停止中は止める）
  useEffect(() => {
    document.title = running
      ? "⏱ 計測中 | memomy"
      : "作業タイマー";

    if (!running) return;

    const id = window.setInterval(() => setNow(Date.now()), 250);

    return () => {
      window.clearInterval(id);
    };
  }, [running]);

  // 経過時間 = (now または一時停止時刻) - startedAt。
  // 再開時に startedAt を一時停止分だけ後ろへずらすので、停止時間は自然に除外される
  const currentElapsedMs = useMemo(() => {
    const s = activeSession;
    if (!s) return 0;

    if (s.status === "paused") {
      const end = s.pausedAt ?? now;
      return end - s.startedAt;
    }
    return now - s.startedAt;
  }, [activeSession, now]);

  const currentPhaseElapsedMs = useMemo(() => {
    if (!phaseStartedAt) return 0;
    return now - phaseStartedAt;
  }, [now, phaseStartedAt]);

  const currentPhaseDurationMs =
    phase === "break" ? pomodoroBreakMs : pomodoroWorkMs;

  const currentPhaseRemainingMs = Math.max(
    0,
    currentPhaseDurationMs - currentPhaseElapsedMs
  );

  // ポモドーロのフェーズ切り替え：残り時間が 0 になったら SE を鳴らして work ⇄ break を交代
  useEffect(() => {
    if (
      !pomodoroEnabled ||
      !activeSession ||
      activeSession.status !== "running" ||
      phase === "idle"
    ) {
      return;
    }

    if (currentPhaseRemainingMs > 0) return;

    const nowTs = Date.now();

    if (phase === "work") {
      playSE("/sounds/se.mp3");
      startTransition(() => {
        setCompletedPomodoros((v) => v + 1);
        setPhase("break");
        setPhaseStartedAt(nowTs);
      });
      return;
    }

    if (phase === "break") {
      playSE("/sounds/se.mp3");
      startTransition(() => {
        setPhase("work");
        setPhaseStartedAt(nowTs);
      });
    }
  }, [pomodoroEnabled, activeSession, phase, currentPhaseRemainingMs]);

  const confirmLeaveIfNeeded = () => {
    if (!activeSession) return true;
    return window.confirm(
      "現在の作業が終了していません。ページを離れますか？"
    );
  };

  const router = useRouter();

  const handleBackToProjects = () => {
    if (!confirmLeaveIfNeeded()) return;
    
    router.push("/");
  };

  // 一時停止：pausedAt を記録するだけ（経過時間は pausedAt - startedAt で固定される）
  const pause = () => {
    if (!running) return;
    const pausedAt = Date.now();

    setNow(pausedAt);
    if (pomodoroEnabled) {
      setPhasePausedAt(pausedAt);
    }

    setSessions((prev) =>
      prev.map((s) =>
        s.id === running.id ? { ...s, status: "paused", pausedAt } : s
      )
    );
  };

  // 再開：停止前の経過時間を保ったまま startedAt を「今 - 経過時間」に付け替える。
  // ポモドーロのフェーズ開始時刻も同じ考え方でずらす
  const resume = () => {
    if (!paused) return;

    const pausedAt = paused.pausedAt ?? Date.now();
    const pausedElapsed = pausedAt - paused.startedAt;
    const nowTs = Date.now();

    setNow(nowTs);

    if (pomodoroEnabled && phaseStartedAt && phasePausedAt) {
      const phasePausedElapsed = phasePausedAt - phaseStartedAt;
      setPhaseStartedAt(nowTs - phasePausedElapsed);
      setPhasePausedAt(null);
    }

    setSessions((prev) =>
      prev.map((s) =>
        s.id === paused.id
          ? {
              ...s,
              status: "running",
              startedAt: nowTs - pausedElapsed,
              pausedAt: undefined,
            }
          : s
      )
    );
  };

  const startWithProject = (pid: string) => {
    if (activeSession) return;
    const s: WorkSession = {
      id: uid(),
      projectId: pid,
      startedAt: Date.now(),
      note: note,
      status: "running",
    };
    setSessions((prev) => [s, ...prev]);
  };

  // 開始：ポモドーロ状態を初期化してから新しいセッションを作る
  const start = () => {
    if (!selectedProject) return;

    const nowTs = Date.now();
    setNow(nowTs);

    if (pomodoroEnabled) {
      setPhase("work");
      setPhaseStartedAt(nowTs);
      setCompletedPomodoros(0);
      setPhasePausedAt(null);
    } else {
      setPhase("idle");
      setPhaseStartedAt(null);
      setPhasePausedAt(null);
    }

    startWithProject(selectedProject.id);
  };

  // 停止：この時点ではセッションを消さず、Commit の下書き（累計時間・直近メモ付き）を作って
  // CommitModal を開くだけ。実際の保存・破棄はモーダルのボタンで行う
  const stop = async () => {
    if (!activeSession || !selectedProject) return;

    setPhase("idle");
    setPhaseStartedAt(null);
    setPhasePausedAt(null);

    const endedAt = Date.now();
    const effectiveEnd =
      activeSession.status === "paused"
        ? (activeSession.pausedAt ?? endedAt)
        : endedAt;

    const durationMs = effectiveEnd - activeSession.startedAt;

    // 累計計算用に最新の作業ログを保存先（API / IndexedDB）から取得し直す
    // （「保存して続ける」で追加した分も含めるため。失敗時は手元の state を使う）
    let allCommits = commits;
    try {
      allCommits = await (isApiMode ? loadCommits() : loadCommitsIdb());
      setCommits(allCommits);
    } catch (error) {
      console.error("Failed to load commits:", error);
    }

    const projectCommits = allCommits
      .filter((c) => c.projectId === selectedProject.id)
      .sort((a, b) => b.endedAt - a.endedAt);

    const commitNumber = projectCommits.length + 1;
    const projectTotalMs = sumMs(projectCommits) + durationMs;

    const todayTotalMs =
      sumMs(
        projectCommits.filter((c) => isSameLocalDay(c.endedAt, effectiveEnd))
      ) + durationMs;

    const recentNotes = projectCommits
      .map((c) => (c.note ?? "").trim())
      .filter((n) => n.length > 0)
      .slice(0, 5);
    const draft: DraftCommit = {
      projectId: selectedProject.id,
      projectName: selectedProject.name,
      startedAt: activeSession.startedAt,
      endedAt: effectiveEnd,
      note: activeSession.note ?? "",
      commitNumber,
      todayTotalMs,
      projectTotalMs,
      recentNotes,
      image: null,
    };
    console.log("today:",todayTotalMs);
    console.log("total: ",projectTotalMs)
    setDraftCommit(draft);
    setIsCommitOpen(true);
  };

  // メモ入力をセッションにも反映（→ IndexedDB に保存され、リロード後も残る）
  const updateActiveNote = (value: string) => {
    setNote(value);
    if (!activeSession) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? { ...s, note: value } : s))
    );
  };

  // アンマウント時のクリーンアップから最新の running を参照するための ref
  // （空依存の effect 内では state が初回値のままになるため）
  const runningRef = useRef<WorkSession | null>(null);
  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  // ページを離れる（アンマウント）時、計測中なら一時停止扱いにする
  useEffect(() => {
    return () => {
      const r = runningRef.current;
      if (!r) return;
      const pausedAt = Date.now();
      setSessions((prev) =>
        prev.map((s) =>
          s.id === r.id ? { ...s, status: "paused", pausedAt } : s
        )
      );
    };
  }, []);

  // 未終了セッションがある状態でタブを閉じる・リロードする際にブラウザの確認ダイアログを出す
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!activeSession) return;

      e.preventDefault();
      e.returnValue = "現在の作業が終了していません。";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [activeSession]);

  const finalizeAndClose = () => {
    setIsCommitOpen(false);
    setDraftCommit(null);
  };

  const finalizeStopSession = () => {
    if (!activeSession || !draftCommit) return;

    setSessions((prev) => prev.filter((s) => s.id !== activeSession.id));
  };

  // Commit の保存先をモードで切り替える（API は ID をサーバー採番、IDB はクライアントで uid() 採番）
  const saveCommitData = async (
    projectId: string,
    draftCommit: DraftCommit
  ) => {
    const isApiMode = process.env.NEXT_PUBLIC_API_MODE === "true";

    if (isApiMode) {
      // 【API モード】Rails API へ送信
      const comicomi:NewCommitInput ={
        projectId,
        startedAt: draftCommit.startedAt,
        endedAt: draftCommit.endedAt,
        durationMs: draftCommit.endedAt - draftCommit.startedAt,
        note: draftCommit.note,
        image: draftCommit.image
          ? {
              name: draftCommit.image.name,
              type: draftCommit.image.type,
              size: draftCommit.image.size,
              blob: draftCommit.image.file,
            }
          : undefined,
      } 
      /*const created = await createCommit({
        projectId,
        startedAt: draftCommit.startedAt,
        endedAt: draftCommit.endedAt,
        note: draftCommit.note,
        image: draftCommit.image
          ? {
              name: draftCommit.image.name,
              type: draftCommit.image.type,
              size: draftCommit.image.size,
              blob: draftCommit.image.file,
            }
          : undefined,
      });*/
      const created = await createCommit(comicomi);

      if (!created) {
        throw new Error("APIへのコミット保存に失敗しました。");
      }
    } else {
      // 【ローカル/オフライン モード】IndexedDB へ保存
      await addCommitIdb({
        id: uid(),
        projectId,
        startedAt: draftCommit.startedAt,
        endedAt: draftCommit.endedAt,
        durationMs: draftCommit.endedAt - draftCommit.startedAt,
        note: draftCommit.note,
        image: draftCommit.image
          ? {
              name: draftCommit.image.name,
              type: draftCommit.image.type,
              size: draftCommit.image.size,
              blob: draftCommit.image.file,
            }
          : null,
      });
    }
  };

  if (loading) {
    return (
      <main className="max-w-2xl mx-auto p-6 font-sans text-zinc-800">
        <div className="flex items-center justify-center min-h-[200px] text-zinc-500 text-sm">
          Loading...
        </div>
      </main>
    );
  }

  if (!selectedProject) {
    return (
      <main className="max-w-2xl mx-auto p-6 font-sans text-zinc-800">
        <div className="p-8 text-center bg-zinc-50 rounded-2xl border border-zinc-200">
          <h2 className="text-lg font-bold text-zinc-700">Project not found</h2>
          <button
            onClick={() => router.push("/")}
            className="mt-4 px-4 py-2 text-sm font-semibold text-zinc-700 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer"
          >
            ← Projects一覧へ戻る
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-2xl mx-auto p-6 font-sans text-zinc-800">
      <button
        onClick={handleBackToProjects}
        className="inline-flex items-center text-sm font-semibold text-zinc-600 bg-zinc-100 border border-zinc-200 hover:bg-zinc-200 hover:text-zinc-900 py-1.5 px-3.5 rounded-lg transition-colors cursor-pointer mb-6"
      >
        ← Projectsへ戻る
      </button>

  <header className="mb-6">
    <div className="flex items-center gap-3 flex-wrap">
      <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
        {selectedProject.name}
      </h1>

      {selectedProject.dueDate && (
        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/60">
          納期: {selectedProject.dueDate}
        </span>
      )}
      
      {/* Boolean(...) または > 0 で判定する */}
      {Boolean(selectedProject.pomodoroWorkMinutes) && (
        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200/60">
          {selectedProject.pomodoroWorkMinutes}分 / 休憩{" "}
          {selectedProject.pomodoroBreakMinutes ?? 5}分
        </span>
      )}

      {/* > 0 で判定することで 0 の場合は非表示にする */}
      {Number(selectedProject.targetHours) > 0 && (
        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
          目標: {selectedProject.targetHours}h
        </span>
      )}
    </div>

    {selectedProject.memo?.trim() && (
      <p className="mt-2 text-sm text-zinc-500 leading-relaxed">
        {selectedProject.memo}
      </p>
    )}
  </header>

      {/* メインタイマーエリア */}
      <section className="p-6 bg-white border border-zinc-200 rounded-2xl shadow-sm mb-8">
      <div className="flex items-center gap-4 mb-4">
        {/*表示部分：timerFlag の値によって描画内容を切り替え */}
        <div className="text-5xl font-mono font-bold tracking-tight text-zinc-900 tabular-nums">
          {timerFlag ? (
            <div><p className="text-sm text-gray-500">時刻</p>{time}</div>
            
          ) : (
            <span><p className="text-sm text-gray-500">タイマー</p>{formatMs(currentElapsedMs)}</span>
          )}
        </div>

        {/* 切り替えボタン */}
        <button
          onClick={() => setTimerFlag((prev) => !prev)}
          className="cursor-pointer mt-5 px-3 py-1.5 text-xs font-sans font-medium text-zinc-700 bg-zinc-100 border border-zinc-300 rounded-md hover:bg-zinc-200 transition-colors"
        >
          {timerFlag ? (
            /* タイマー / 経過時間アイコン */
            <svg className="w-5 h-5 text-zinc-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          ) : (
            /* 時計 / 現在時刻アイコン */
            <svg className="w-5 h-5 text-zinc-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          )}
        </button>
      </div>

        {pomodoroEnabled && (
          <div className="mb-4 p-3 bg-zinc-50 rounded-xl border border-zinc-100 text-xs text-zinc-600 space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-zinc-700">フェーズ:</span>
              <span
                className={`font-medium px-2 py-0.5 rounded ${
                  phase === "work"
                    ? "bg-emerald-100 text-emerald-800"
                    : phase === "break"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-zinc-200 text-zinc-700"
                }`}
              >
                {phase === "work"
                  ? "作業中"
                  : phase === "break"
                  ? "休憩中"
                  : "停止中"}
              </span>
            </div>
            <div>
              残り時間:{" "}
              <span className="font-mono font-semibold">
                {formatMs(currentPhaseRemainingMs)}
              </span>
            </div>
            <div>完了ポモドーロ数: {completedPomodoros}</div>
          </div>
        )}

        {/* コントロールボタン */}
        <div className="flex items-center gap-2 mb-5 flex-wrap">
          <button
            onClick={start}
            disabled={!!activeSession}
            className="text-sm px-4 py-2 font-semibold text-white bg-sky-600 hover:bg-sky-500 active:bg-sky-700 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Start
          </button>

          <button
            onClick={pause}
            disabled={!running}
            className="text-sm px-4 py-2 font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Pause
          </button>

          <button
            onClick={resume}
            disabled={!paused}
            className="text-sm px-4 py-2 font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Resume
          </button>

          <button
            onClick={stop}
            disabled={!activeSession}
            className="text-sm px-4 py-2 font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Stop
          </button>
        </div>

        {/* ポモドーロ切り替え */}
        <div className="flex items-center gap-3 mb-5 text-sm">
          <label className="flex items-center gap-2 font-medium text-zinc-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={pomodoroEnabled}
              onChange={(e) => setPomodoroEnabled(e.target.checked)}
              disabled={!!activeSession}
              className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 border-zinc-300 cursor-pointer disabled:opacity-50"
            />
            ポモドーロを使う
          </label>

          <span className="text-xs text-zinc-400">
            (設定: {selectedProject.pomodoroWorkMinutes ?? 25}分 / 休憩{" "}
            {selectedProject.pomodoroBreakMinutes ?? 5}分)
          </span>
        </div>

        {/* メモ入力 */}
        <div>
          <label className="block text-xs font-semibold text-zinc-500 mb-1.5">
            メモ（稼働中/一時停止中のセッションに保存）
          </label>
          <textarea
            value={note}
            onChange={(e) => updateActiveNote(e.target.value)}
            placeholder={"今やってる作業を書いておく"}
            rows={3}
            className="w-full text-sm p-3 rounded-xl border border-zinc-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 outline-none resize-y disabled:bg-zinc-50 disabled:text-zinc-400 disabled:cursor-not-allowed transition-all"
          />
        </div>

        <div className="mt-3 text-xs text-zinc-400 flex items-center gap-1.5">
          <span
            className={`w-2 h-2 rounded-full ${
              activeSession
                ? activeSession.status === "running"
                  ? "bg-emerald-500 animate-pulse"
                  : "bg-amber-500"
                : "bg-zinc-300"
            }`}
          />
          {activeSession ? (
            <>
              Started: {new Date(activeSession.startedAt).toLocaleString()}{" "}
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-700 border border-zinc-300">
                {activeSession.status}
              </span>
            </>
          ) : (
            "Not running"
          )}
        </div>
      </section>

      {/*ReferenceList領域 */}
      {/*{countReferenceImagesIdb(projectId)=== 0 ? (
        <div className="">
          参考画像なし
        </div>

        ここは、listの方ですでにない場合にやってるけど、良い感じに表示変えた方がいいかも


      ) : (*/}
        <ReferenceList images={images}></ReferenceList>
      {/*)}*/}

      {/* Sessions一覧 */}
      <section>
        <h2 className="text-base font-bold text-zinc-900 mb-3">メモリー</h2>

        {projectCommits.length === 0 ? (
          <div className="p-8 text-center text-zinc-400 text-sm bg-zinc-50/50 border border-dashed border-zinc-200 rounded-2xl">
            まだ記録がありません
          </div>
        ) : (
          <ul className="space-y-3">
            {projectCommits.map((s) => {
              const end =
                s.endedAt
              const ms = end - s.startedAt;
              // 🌐 APIモード: Railsサーバー上の画像パス (`BASE_URL + commit.image`)
              // 💾 ローカルモード: IndexedDB の Blob から生成した Object URL (`imageUrlMap[commit.id]`)
              const src = isApiMode?  `${HOST_URL}/${s.image}`: imageUrlMap[s.id];


              return (
                <li
                  key={s.id}
                  className="p-4 rounded-xl border border-zinc-200/90 bg-white/70 backdrop-blur-sm transition-all hover:border-zinc-300"
                >
                  <div className="flex items-start justify-between gap-4">
                    {/* 左側: 時間情報 & メモ */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <strong className="text-lg font-mono font-bold text-zinc-800 tabular-nums">
                          {formatMs(ms)}
                        </strong>
                      </div>

                      <div className="text-xs text-zinc-400 mb-2">
                        {new Date(s.startedAt).toLocaleString()}
                        {s.endedAt
                          ? ` → ${new Date(s.endedAt).toLocaleString()}`
                          : ""}
                      </div>

                      {s.note?.trim() ? (
                        <p className="text-sm text-zinc-700 whitespace-pre-wrap bg-zinc-50/80 p-2.5 rounded-lg border border-zinc-100/80">
                          {s.note}
                        </p>
                      ) : (
                        <p className="text-xs text-zinc-400 italic">（メモなし）</p>
                      )}
                    </div>

                    {/* 右側: サムネイル画像 */}
                    {s.image && src && (
                      <div className="relative w-28 h-28 flex-shrink-0 rounded-lg overflow-hidden border border-zinc-200 bg-zinc-50">
                        <ArtLightbox
                          src={src}
                          alt={s.note || "進捗画像"}
                        />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CommitModal
        open={isCommitOpen}
        draft={draftCommit}
        onChange={setDraftCommit}
        onCancel={() => {
          finalizeAndClose();
        }}
        onSave={async () => {
          if (!draftCommit || !projectId) return;

          try {
            // 1. モードに応じて Commit を保存
            await saveCommitData(projectId, draftCommit);

            finalizeStopSession();
            // 2. Commit 保存成功時のみセッションを破棄
            await clearSessionsIdb();

            // 3. クリーンアップ & 画面遷移
            finalizeAndClose();
            router.push("/");
          } catch (error) {
            console.error("Failed to save commit:", error);
            // 保存失敗時はセッションを消さずに保護
          }
        }}
        onSaveAndContinue={async () => {
          if (!draftCommit || !projectId) return;

          try {
            // 1. モードに応じて Commit を保存
            await saveCommitData(projectId, draftCommit);

            finalizeStopSession();
            // 2. Commit 保存成功時のみセッションを破棄
            await clearSessionsIdb();

            // 3. クリーンアップのみ（画面遷移なしでモーダル閉じ等）
            finalizeAndClose();
          } catch (error) {
            console.error("Failed to save commit:", error);
            // 保存失敗時はセッションを消さずに保護
          }
        }}
        onDiscard={async()=>{
          if (!draftCommit || !projectId) return;

          try{
            await clearSessionsIdb();
            router.push("/");
          }catch(error){
            console.error("Failed to save commit:", error);
          }
        }}
      />
    </main>
  );
}