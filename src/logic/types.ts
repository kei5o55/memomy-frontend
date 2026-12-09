// src/logic/types.ts

export type Todo = {
  id:number;
  text: string;
  completed: boolean;
}

export type IconImage = {//railsのアクティブストレージでurlを受け取ってアイコンにしたい
  width: number;
  height: number;
  url: string;
};

export type Badge = {
  id: string;
  name: string;        // 例: "100時間突破", "皆勤賞", "初コミット"
  icon: string;        // 例: "🔥", "🎨", "⚡" などの絵文字や画像URL
  description: string; // 例: "累計作業時間が100時間を超えました"
  unlockedAt?: number; // 獲得日時 (オプショナル: 獲得判定用)
};

export type User = {
  id: number; // Rails の users.id (bigint) に合わせる。IDB のローカルユーザーは固定で 0
  name: string;
  icon?: string;
  iconBlob?: Blob | File;
  bio?: string;
  bgmUrl?: string; // 作業BGMリンク用
  snsLinks?: string[];//SNSのリンク用（Twitter・個人サイトなど複数モテるように）
  badges?: Badge[];
  //todo?: string[];//ユーザごとの作業todo(ラフ・線画みたいな)
  createdAt?: number;
  updatedAt?: number;
  routineMenu?: string;//dailyRoutineスケジュール（未設定でも可）毎日ルーティン記録のまとめ表示時に使う。
};

export type Project = {
  id: string;
  name: string;
  dueDate?: string; // "YYYY-MM-DD"
  memo?: string;
  createdAt: number;
  targetHours?: number;
  pomodoroWorkMinutes?: number;
  pomodoroBreakMinutes?: number;
  completed:boolean;
};

export type WorkSessionStatus = "running" | "paused";

export type TimerMode = "idle" | "work" | "break";

export type WorkSession = {
  id: string;
  projectId: string;
  startedAt: number;
  endedAt?: number;
  note: string;
  status: WorkSessionStatus;
  timerMode?: TimerMode;
  pomodoroCount?: number;
  pomodoroWorkMinutes?: number;
  pomodoroBreakMinutes?: number;
  pausedAt?: number;
};

export type CommitImage = {
  name: string;
  type: string;
  size: number;
  blob: Blob;
};

export type Commit = {
  id: string;
  projectId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  note?: string;
  image?: CommitImage | null;
};

export type routineLog ={
  id: string;
  note?: string:
  image: CommitImage;//既存のcommit機能とほぼ一緒（バックエンドでのフィルタなどえ変えたいだけ）なので流用
}

// プロジェクトごとの参考画像（IndexedDB のみに保存。API には送らない）
export type ProjectReferenceImage = {
  id: string;
  projectId: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  createdAt: number;
};

// 日付セルに置く個人メモ
export type CalendarMemo = {
  id: string;
  date: string; // "YYYY-MM-DD"
  text: string;//タイトル
  detail?: string;//本文
  createdAt: number;
};

export type DaySchedule = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  startHour: number; // 0~23
  startMinute: number;
  endHour: number;
  endMinute: number;
  color?: string;
  projectId?: string;
};



// カレンダー描画用に組み立てたセルデータ
export type CalendarCell = {
  date: string; // "YYYY-MM-DD"
  isCurrentMonth: boolean;
  isCurrentDay: boolean;
  projects: Project[]; // その日に進行中のプロジェクト（作成日〜納期当日）
  dueProjects: Project[]; // 納期がその日のプロジェクト
  memos: CalendarMemo[];
  commits: Commit[];
  routineLog: routineLog;//1日ひとつの想定
  schedules?: DaySchedule[];
};

export type Summary = {
  projectId:string,
  projectName:string,
  totalDurationMs: number;
  totalMinutes: number;
  sessionCount: number;
  lastCommitAt: Date;
}


