export interface RuleSchedule {
  ruleId: string;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  /** ISO timestamp of the most recent message we've already processed.
   *  Only messages received AFTER this point are considered "incoming". */
  lastSeenAt: string | null;
}

export const INTERVAL_OPTIONS = [
  { value: 0,   label: "Off",               continuous: false },
  { value: 1,   label: "Continuous (~1 min)", continuous: true },
  { value: 2,   label: "Every 2 min",        continuous: true },
  { value: 5,   label: "Every 5 min",        continuous: true },
  { value: 15,  label: "Every 15 min",       continuous: false },
  { value: 30,  label: "Every 30 min",       continuous: false },
  { value: 60,  label: "Every hour",         continuous: false },
  { value: 120, label: "Every 2 hours",      continuous: false },
  { value: 240, label: "Every 4 hours",      continuous: false },
] as const;

const STORAGE_KEY = "webmail:rule-schedules";

export function loadSchedules(): RuleSchedule[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as RuleSchedule[];
  } catch {
    return [];
  }
}

function saveSchedules(schedules: RuleSchedule[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(schedules));
}

export function getSchedule(ruleId: string): RuleSchedule | undefined {
  return loadSchedules().find((s) => s.ruleId === ruleId);
}

export function setSchedule(ruleId: string, intervalMinutes: number): RuleSchedule {
  const existing = loadSchedules().find((s) => s.ruleId === ruleId);
  const schedules = loadSchedules().filter((s) => s.ruleId !== ruleId);
  const nextRunAt =
    intervalMinutes > 0
      ? new Date(Date.now() + intervalMinutes * 60_000).toISOString()
      : null;
  const entry: RuleSchedule = {
    ruleId,
    intervalMinutes,
    lastRunAt: null,
    nextRunAt,
    // Preserve watermark if re-configuring an existing schedule
    lastSeenAt: existing?.lastSeenAt ?? new Date().toISOString(),
  };
  saveSchedules([...schedules, entry]);
  return entry;
}

export function updateScheduleAfterRun(ruleId: string): void {
  const schedules = loadSchedules();
  const idx = schedules.findIndex((s) => s.ruleId === ruleId);
  if (idx === -1) return;
  const s = schedules[idx];
  if (!s || s.intervalMinutes === 0) return;
  const now = new Date().toISOString();
  schedules[idx] = {
    ...s,
    lastRunAt: now,
    nextRunAt: new Date(Date.now() + s.intervalMinutes * 60_000).toISOString(),
    // Advance the watermark — next run will only process mail arriving after this moment
    lastSeenAt: now,
  };
  saveSchedules(schedules);
}

export function removeSchedule(ruleId: string): void {
  saveSchedules(loadSchedules().filter((s) => s.ruleId !== ruleId));
}

export function minutesUntilNextRun(schedule: RuleSchedule): number | null {
  if (!schedule.nextRunAt || schedule.intervalMinutes === 0) return null;
  const ms = new Date(schedule.nextRunAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 60_000));
}

export function secondsUntilNextRun(schedule: RuleSchedule): number | null {
  if (!schedule.nextRunAt || schedule.intervalMinutes === 0) return null;
  const ms = new Date(schedule.nextRunAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 1_000));
}
