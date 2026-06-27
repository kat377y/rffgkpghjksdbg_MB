import { useEffect, useRef, useCallback } from "react";
import { getToken } from "@/lib/authToken";
import { appendLogEntry } from "@/lib/ruleLog";
import {
  loadSchedules,
  updateScheduleAfterRun,
} from "@/lib/ruleSchedule";
import { loadRulesFromStorage } from "@/hooks/useRules";
import type { MailRule } from "@/hooks/useRules";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token
    ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    : { "Content-Type": "application/json" };
}

interface SimpleMessage {
  id: string;
  subject: string | null;
  from: { address: string; name: string | null };
  bodyPreview: string | null;
  receivedDateTime?: string | null;
}

function matchesRule(rule: MailRule, msg: SimpleMessage): boolean {
  const c = rule.conditions as Record<string, unknown>;
  const addr = (msg.from.address ?? "").toLowerCase();
  const name = (msg.from.name ?? "").toLowerCase();
  const subj = (msg.subject ?? "").toLowerCase();
  const preview = (msg.bodyPreview ?? "").toLowerCase();
  const checks: boolean[] = [];

  const senderContains = c.senderContains as string[] | undefined;
  if (senderContains?.length)
    checks.push(senderContains.some((s) => addr.includes(s.toLowerCase()) || name.includes(s.toLowerCase())));

  const fromAddresses = c.fromAddresses as { emailAddress: { address: string } }[] | undefined;
  if (fromAddresses?.length)
    checks.push(fromAddresses.some((f) => f.emailAddress.address.toLowerCase() === addr));

  const subjectContains = c.subjectContains as string[] | undefined;
  if (subjectContains?.length)
    checks.push(subjectContains.some((s) => subj.includes(s.toLowerCase())));

  const bodyContains = c.bodyContains as string[] | undefined;
  if (bodyContains?.length)
    checks.push(bodyContains.some((s) => preview.includes(s.toLowerCase())));

  return checks.length > 0 && checks.some(Boolean);
}

async function applyActions(rule: MailRule, msgId: string): Promise<string[]> {
  const a = rule.actions as Record<string, unknown>;
  const applied: string[] = [];

  if (a.moveToFolder) {
    const r = await fetch(`${BASE}/api/email/messages/${msgId}/move`, {
      method: "POST", headers: authHeaders(),
      body: JSON.stringify({ destinationFolderId: a.moveToFolder }),
    });
    if (r.ok) applied.push(`Moved to ${a.moveToFolder as string}`);
  }

  if (a.markAsRead) {
    const r = await fetch(`${BASE}/api/email/messages/${msgId}/read`, {
      method: "PATCH", headers: authHeaders(),
      body: JSON.stringify({ isRead: true }),
    });
    if (r.ok) applied.push("Marked as read");
  }

  if (a.markImportance && a.markImportance !== "normal") {
    const r = await fetch(`${BASE}/api/email/messages/${msgId}/importance`, {
      method: "PATCH", headers: authHeaders(),
      body: JSON.stringify({ importance: a.markImportance }),
    });
    if (r.ok) applied.push(`Marked ${a.markImportance as string} importance`);
  }

  if (a.delete) {
    const r = await fetch(`${BASE}/api/email/messages/${msgId}`, {
      method: "DELETE", headers: authHeaders(),
    });
    if (r.ok) applied.push("Deleted");
  }

  return applied;
}

async function fetchInbox(): Promise<SimpleMessage[]> {
  const res = await fetch(`${BASE}/api/email/messages?folder=inbox&top=50`, {
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { messages: SimpleMessage[] };
  return data.messages ?? [];
}

export function useRuleScheduler(
  onAutoRun?: (ruleName: string, matchCount: number) => void
) {
  const runningSet = useRef<Set<string>>(new Set());
  const onAutoRunRef = useRef(onAutoRun);
  onAutoRunRef.current = onAutoRun;

  const tick = useCallback(async () => {
    if (!getToken()) return;

    const schedules = loadSchedules();
    const now = Date.now();

    const due = schedules.filter(
      (s) =>
        s.intervalMinutes > 0 &&
        s.nextRunAt !== null &&
        new Date(s.nextRunAt).getTime() <= now &&
        !runningSet.current.has(s.ruleId)
    );
    if (due.length === 0) return;

    const localRules = loadRulesFromStorage();

    // Sort due rules by sequence so stopProcessingRules is respected in order
    const dueRules = due
      .map((s) => ({
        schedule: s,
        rule: localRules.find((r) => r.id === s.ruleId && r.isEnabled),
      }))
      .filter((x) => x.rule !== undefined)
      .sort((a, b) => (a.rule!.sequence ?? 0) - (b.rule!.sequence ?? 0));

    if (dueRules.length === 0) {
      due.forEach((s) => updateScheduleAfterRun(s.ruleId));
      return;
    }

    // Fetch inbox once for all due rules this tick
    const inbox = await fetchInbox();

    // Track message IDs that have been "stopped" — no further rules process them
    const stoppedIds = new Set<string>();

    for (const { schedule, rule } of dueRules) {
      if (!rule) {
        updateScheduleAfterRun(schedule.ruleId);
        continue;
      }

      runningSet.current.add(schedule.ruleId);
      try {
        const lastSeenAt = schedule.lastSeenAt ?? null;

        // Only look at messages newer than the watermark
        const newMessages = inbox.filter((msg) => {
          if (stoppedIds.has(msg.id)) return false;
          if (!lastSeenAt || !msg.receivedDateTime) return true;
          return new Date(msg.receivedDateTime) > new Date(lastSeenAt);
        });

        const matching = newMessages.filter((msg) => matchesRule(rule, msg));

        const matched = await Promise.all(
          matching.map(async (msg) => {
            const actionsApplied = await applyActions(rule, msg.id).catch(
              () => [] as string[]
            );

            // If rule says stop, mark this message as stopped for subsequent rules
            if (rule.actions.stopProcessingRules) {
              stoppedIds.add(msg.id);
            }

            return {
              messageId: msg.id,
              subject: msg.subject ?? "(no subject)",
              from: msg.from.name
                ? `${msg.from.name} <${msg.from.address}>`
                : msg.from.address,
              actionsApplied,
            };
          })
        );

        appendLogEntry({
          id: crypto.randomUUID(),
          ruleId: rule.id,
          ruleName: rule.displayName,
          timestamp: new Date().toISOString(),
          messagesChecked: newMessages.length,
          matched,
          auto: true,
        });

        updateScheduleAfterRun(schedule.ruleId);
        onAutoRunRef.current?.(rule.displayName, matched.length);
      } catch {
        updateScheduleAfterRun(schedule.ruleId);
      } finally {
        runningSet.current.delete(schedule.ruleId);
      }
    }

    // Advance schedules for rules that had no local rule entry (deleted, etc.)
    due
      .filter((s) => !dueRules.find((d) => d.schedule.ruleId === s.ruleId))
      .forEach((s) => updateScheduleAfterRun(s.ruleId));
  }, []);

  useEffect(() => {
    tick();
    // Tick every 15s so 1-minute "Continuous" intervals fire promptly
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, [tick]);
}
