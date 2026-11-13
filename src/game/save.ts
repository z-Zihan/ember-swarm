/**
 * 本地存档（最佳记录）。
 * 目前使用 localStorage，后续接入 Steam Cloud 时只需替换这里的读写实现。
 */

const STORAGE_KEY = 'ember-swarm.records.v1';

export interface Records {
  bestTime: number;
  bestKills: number;
  runs: number;
}

const EMPTY: Records = { bestTime: 0, bestKills: 0, runs: 0 };

export function loadRecords(): Records {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const data = JSON.parse(raw) as Partial<Records>;
    return {
      bestTime: Number(data.bestTime) || 0,
      bestKills: Number(data.bestKills) || 0,
      runs: Number(data.runs) || 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

export interface RunSubmitResult {
  records: Records;
  newBestTime: boolean;
  newBestKills: boolean;
}

/** 提交一局结果，返回更新后的记录以及是否破纪录 */
export function submitRun(time: number, kills: number): RunSubmitResult {
  const prev = loadRecords();
  const records: Records = {
    bestTime: Math.max(prev.bestTime, time),
    bestKills: Math.max(prev.bestKills, kills),
    runs: prev.runs + 1,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // 隐私模式等情况下写入失败，忽略即可
  }
  return {
    records,
    newBestTime: time > prev.bestTime,
    newBestKills: kills > prev.bestKills,
  };
}
