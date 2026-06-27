import { Router, type Request, type Response } from "express";
import {
  ListMessagesQueryParams,
  GetMessageParams,
  DeleteMessageParams,
  MarkMessageReadParams,
  MarkMessageReadBody,
  MoveMessageParams,
  MoveMessageBody,
  ReplyToMessageParams,
  ReplyToMessageBody,
  ForwardMessageParams,
  ForwardMessageBody,
  ArchiveMessageParams,
  SendEmailBody,
  GetConversationParams,
  SearchMessagesQueryParams,
  AnalyzeMessageParams,
} from "@workspace/api-zod";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

const FOLDER_MAP: Record<string, string> = {
  inbox: "inbox",
  sentItems: "sentItems",
  drafts: "drafts",
  outbox: "outbox",
  archive: "archive",
  deletedItems: "deletedItems",
  junkemail: "junkemail",
};

function getToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) return auth.slice(7);
  return null;
}

async function graphGet(
  token: string,
  path: string,
  params?: Record<string, string>,
  extraHeaders?: Record<string, string>,
) {
  const url = new URL(`${GRAPH_BASE}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  }
  const resp = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw Object.assign(new Error(`Graph API error: ${resp.status}`), { status: resp.status, body: text });
  }
  return resp.json() as Promise<unknown>;
}

async function graphPost(token: string, path: string, body: unknown) {
  const resp = await fetch(`${GRAPH_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw Object.assign(new Error(`Graph API error: ${resp.status}`), { status: resp.status, body: text });
  }
  if (resp.status === 204 || resp.headers.get("content-length") === "0") return null;
  return resp.json() as Promise<unknown>;
}

async function graphPatch(token: string, path: string, body: unknown) {
  const resp = await fetch(`${GRAPH_BASE}${path}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw Object.assign(new Error(`Graph API error: ${resp.status}`), { status: resp.status, body: text });
  }
  return resp.json() as Promise<unknown>;
}

async function graphDelete(token: string, path: string) {
  const resp = await fetch(`${GRAPH_BASE}${path}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw Object.assign(new Error(`Graph API error: ${resp.status}`), { status: resp.status, body: text });
  }
}

function handleError(res: Response, err: unknown) {
  if (err instanceof Error && "status" in err) {
    const status = (err as { status: number }).status;
    res.status(status).json({ error: err.message });
  } else {
    res.status(500).json({ error: "Internal server error" });
  }
}

function mapMessage(msg: Record<string, unknown>, folder?: string) {
  const from = (msg.from as Record<string, Record<string, string>> | null)?.emailAddress;
  const toRecipients = ((msg.toRecipients as Array<Record<string, Record<string, string>>> | null) ?? []).map(
    (r) => ({ name: r.emailAddress?.name ?? null, address: r.emailAddress?.address ?? "" })
  );
  const ccRecipients = ((msg.ccRecipients as Array<Record<string, Record<string, string>>> | null) ?? []).map(
    (r) => ({ name: r.emailAddress?.name ?? null, address: r.emailAddress?.address ?? "" })
  );
  const flagStatus = (msg.flag as Record<string, string> | null)?.flagStatus;
  return {
    id: msg.id as string,
    subject: (msg.subject as string | null) ?? null,
    bodyPreview: (msg.bodyPreview as string | null) ?? null,
    body: (msg.body as Record<string, string> | null)?.content ?? null,
    isRead: (msg.isRead as boolean) ?? false,
    isDraft: (msg.isDraft as boolean) ?? false,
    receivedDateTime: (msg.receivedDateTime as string | null) ?? null,
    sentDateTime: (msg.sentDateTime as string | null) ?? null,
    from: { name: from?.name ?? null, address: from?.address ?? "" },
    toRecipients,
    ccRecipients,
    conversationId: (msg.conversationId as string | null) ?? null,
    hasAttachments: (msg.hasAttachments as boolean) ?? false,
    importance: (msg.importance as "low" | "normal" | "high") ?? "normal",
    folder: folder ?? null,
    isFlagged: flagStatus === "flagged",
  };
}

const router = Router();

const MESSAGE_SELECT =
  "id,subject,bodyPreview,isRead,isDraft,receivedDateTime,sentDateTime,from,toRecipients,ccRecipients,conversationId,hasAttachments,importance,flag";

router.get("/email/messages", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = ListMessagesQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid query params" }); return; }

  const { folder, top = 50, skip = 0, search, filter } = parsed.data;
  const graphFolder = FOLDER_MAP[folder] ?? folder;

  try {
    const params: Record<string, string> = {
      "$select": MESSAGE_SELECT,
      "$top": String(top),
      "$skip": String(skip),
    };
    if (search) {
      params["$search"] = `"${search}"`;
    } else {
      params["$orderby"] = "receivedDateTime desc";
    }
    if (filter) params["$filter"] = filter;

    const data = await graphGet(
      token,
      `/me/mailFolders/${graphFolder}/messages`,
      params,
      { "ConsistencyLevel": "eventual" },
    ) as Record<string, unknown>;
    const messages = (data.value as Array<Record<string, unknown>> ?? []).map((m) => mapMessage(m, folder));
    const total = (data["@odata.count"] as number | null) ?? messages.length;

    res.json({ messages, total, hasMore: skip + messages.length < total });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/messages/:id", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = GetMessageParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  try {
    const data = await graphGet(token, `/me/messages/${parsed.data.id}`, {
      "$select": `${MESSAGE_SELECT},body`,
    }) as Record<string, unknown>;
    res.json(mapMessage(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.delete("/email/messages/:id", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = DeleteMessageParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  try {
    await graphDelete(token, `/me/messages/${parsed.data.id}`);
    res.status(204).send();
  } catch (err) {
    handleError(res, err);
  }
});

router.patch("/email/messages/:id/read", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const paramsParsed = MarkMessageReadParams.safeParse(req.params);
  const bodyParsed = MarkMessageReadBody.safeParse(req.body);
  if (!paramsParsed.success || !bodyParsed.success) { res.status(400).json({ error: "Invalid input" }); return; }

  try {
    const data = await graphPatch(token, `/me/messages/${paramsParsed.data.id}`, {
      isRead: bodyParsed.data.isRead,
    }) as Record<string, unknown>;
    res.json(mapMessage(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/messages/:id/move", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const paramsParsed = MoveMessageParams.safeParse(req.params);
  const bodyParsed = MoveMessageBody.safeParse(req.body);
  if (!paramsParsed.success || !bodyParsed.success) { res.status(400).json({ error: "Invalid input" }); return; }

  try {
    const data = await graphPost(token, `/me/messages/${paramsParsed.data.id}/move`, {
      destinationId: bodyParsed.data.destinationFolderId,
    }) as Record<string, unknown>;
    res.json(mapMessage(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/messages/:id/reply", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const paramsParsed = ReplyToMessageParams.safeParse(req.params);
  const bodyParsed = ReplyToMessageBody.safeParse(req.body);
  if (!paramsParsed.success || !bodyParsed.success) { res.status(400).json({ error: "Invalid input" }); return; }

  try {
    const draft = await graphPost(token, `/me/messages/${paramsParsed.data.id}/createReply`, {}) as Record<string, unknown>;
    const draftId = draft?.id as string;
    const updated = await graphPatch(token, `/me/messages/${draftId}`, {
      body: { contentType: "html", content: bodyParsed.data.body },
      ...(bodyParsed.data.toRecipients?.length
        ? { toRecipients: bodyParsed.data.toRecipients.map((r) => ({ emailAddress: r })) }
        : {}),
    }) as Record<string, unknown>;
    await graphPost(token, `/me/messages/${draftId}/send`, {});
    res.status(201).json(mapMessage(updated));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/messages/:id/forward", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const paramsParsed = ForwardMessageParams.safeParse(req.params);
  const bodyParsed = ForwardMessageBody.safeParse(req.body);
  if (!paramsParsed.success || !bodyParsed.success) { res.status(400).json({ error: "Invalid input" }); return; }

  try {
    const draft = await graphPost(token, `/me/messages/${paramsParsed.data.id}/createForward`, {}) as Record<string, unknown>;
    const draftId = draft?.id as string;
    await graphPatch(token, `/me/messages/${draftId}`, {
      body: { contentType: "html", content: bodyParsed.data.body },
      toRecipients: bodyParsed.data.toRecipients.map((r) => ({ emailAddress: r })),
    });
    await graphPost(token, `/me/messages/${draftId}/send`, {});
    res.status(201).json(mapMessage(draft));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/messages/:id/archive", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = ArchiveMessageParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  try {
    const data = await graphPost(token, `/me/messages/${parsed.data.id}/move`, {
      destinationId: "archive",
    }) as Record<string, unknown>;
    res.json(mapMessage(data, "archive"));
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/send", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = SendEmailBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid input", details: parsed.error }); return; }

  try {
    const { subject, body, toRecipients, ccRecipients, bccRecipients, importance } = parsed.data;
    await graphPost(token, "/me/sendMail", {
      message: {
        subject,
        body: { contentType: "html", content: body },
        toRecipients: toRecipients.map((r) => ({ emailAddress: r })),
        ccRecipients: (ccRecipients ?? []).map((r) => ({ emailAddress: r })),
        bccRecipients: (bccRecipients ?? []).map((r) => ({ emailAddress: r })),
        importance: importance ?? "normal",
      },
      saveToSentItems: true,
    });
    res.status(202).json({ success: true, messageId: null });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/conversations/:conversationId", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = GetConversationParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  try {
    const data = await graphGet(token, "/me/messages", {
      "$filter": `conversationId eq '${parsed.data.conversationId}'`,
      "$select": MESSAGE_SELECT,
      "$orderby": "receivedDateTime asc",
    }) as Record<string, unknown>;
    const messages = (data.value as Array<Record<string, unknown>> ?? []).map((m) => mapMessage(m));
    res.json({ messages, total: messages.length, hasMore: false });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/search", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = SearchMessagesQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  try {
    const data = await graphGet(token, "/me/messages", {
      "$search": `"${parsed.data.q}"`,
      "$select": MESSAGE_SELECT,
      "$top": String(parsed.data.top ?? 25),
    }, { "ConsistencyLevel": "eventual" }) as Record<string, unknown>;
    const messages = (data.value as Array<Record<string, unknown>> ?? []).map((m) => mapMessage(m));
    res.json({ messages, total: messages.length, hasMore: false });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/stats", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const folderDefs = [
    { folder: "inbox", displayName: "Inbox" },
    { folder: "sentItems", displayName: "Sent Items" },
    { folder: "drafts", displayName: "Drafts" },
    { folder: "outbox", displayName: "Outbox" },
    { folder: "archive", displayName: "Archive" },
    { folder: "deletedItems", displayName: "Deleted Items" },
    { folder: "junkemail", displayName: "Junk" },
  ];

  try {
    const results = await Promise.all(
      folderDefs.map(async ({ folder, displayName }) => {
        try {
          const data = await graphGet(token, `/me/mailFolders/${folder}`) as Record<string, unknown>;
          return {
            folder,
            displayName,
            unreadCount: (data.unreadItemCount as number) ?? 0,
            totalCount: (data.totalItemCount as number) ?? 0,
          };
        } catch {
          return { folder, displayName, unreadCount: 0, totalCount: 0 };
        }
      })
    );

    const totalUnread = results.reduce((sum, r) => sum + r.unreadCount, 0);
    res.json({ folders: results, totalUnread });
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/analysis/mailbox", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const systemPrompt = (req.body as Record<string, unknown>)?.systemPrompt as string | undefined;
  if (!systemPrompt || systemPrompt.trim().length === 0) {
    res.status(400).json({ error: "systemPrompt is required. Set your system prompt before running analysis." });
    return;
  }

  try {
    const data = await graphGet(token, "/me/mailFolders/inbox/messages", {
      "$select": "id,subject,bodyPreview,from,receivedDateTime,isRead,importance",
      "$top": "20",
      "$orderby": "receivedDateTime desc",
    }) as Record<string, unknown>;

    const messages = ((data.value as Array<Record<string, unknown>>) ?? []).map((msg) => {
      const from = (msg.from as Record<string, Record<string, string>> | null)?.emailAddress;
      return {
        subject: (msg.subject as string | null) ?? "(no subject)",
        from: from?.address ?? "unknown",
        fromName: from?.name ?? "",
        preview: (msg.bodyPreview as string | null) ?? "",
        receivedDateTime: (msg.receivedDateTime as string | null) ?? "",
        isRead: (msg.isRead as boolean) ?? false,
        importance: (msg.importance as string) ?? "normal",
      };
    });

    const emailList = messages
      .map((m, i) =>
        `${i + 1}. Subject: "${m.subject}" | From: ${m.fromName || m.from} <${m.from}> | Date: ${m.receivedDateTime} | Read: ${m.isRead} | Importance: ${m.importance}\n   Preview: ${m.preview.slice(0, 200)}`
      )
      .join("\n\n");

    const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: systemPrompt.trim(),
          },
          {
            role: "user",
            content: `Analyze my inbox (${messages.length} most recent messages):\n\n${emailList}`,
          },
        ],
      }),
    });

    if (!aiRes.ok) {
      res.status(502).json({ error: "AI analysis failed" });
      return;
    }

    const aiData = await aiRes.json() as Record<string, unknown>;
    const content = (aiData.choices as Array<Record<string, Record<string, string>>>)?.[0]?.message?.content ?? "{}";
    const analysis = JSON.parse(content) as Record<string, unknown>;

    res.json({
      overallSummary: (analysis.overallSummary as string) ?? "Unable to generate summary.",
      unreadCount: (analysis.unreadCount as number) ?? 0,
      urgentMessages: (analysis.urgentMessages as Array<{ subject: string; from: string; reason: string }>) ?? [],
      topSenders: (analysis.topSenders as Array<{ email: string; name: string; count: number }>) ?? [],
      actionItems: (analysis.actionItems as string[]) ?? [],
      categories: (analysis.categories as Array<{ name: string; count: number; description: string }>) ?? [],
      sentiment: (analysis.sentiment as string) ?? "neutral",
      recommendation: (analysis.recommendation as string) ?? "",
      analyzedCount: messages.length,
    });
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/messages/:id/ai-analysis", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const parsed = AnalyzeMessageParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid params" }); return; }

  const systemPrompt = (req.body as Record<string, unknown>)?.systemPrompt as string | undefined;
  if (!systemPrompt || systemPrompt.trim().length === 0) {
    res.status(400).json({ error: "systemPrompt is required. Set your system prompt before running analysis." });
    return;
  }

  try {
    const msg = await graphGet(token, `/me/messages/${parsed.data.id}`, {
      "$select": "id,subject,bodyPreview,body,from,receivedDateTime",
    }) as Record<string, unknown>;

    const bodyText = ((msg.body as Record<string, string> | null)?.content ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 3000);

    const subject = (msg.subject as string | null) ?? "(no subject)";
    const from = (msg.from as Record<string, Record<string, string>> | null)?.emailAddress?.address ?? "unknown";

    const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: systemPrompt.trim(),
          },
          {
            role: "user",
            content: `Subject: ${subject}\nFrom: ${from}\n\n${bodyText}`,
          },
        ],
      }),
    });

    if (!aiRes.ok) {
      res.status(502).json({ error: "AI analysis failed" });
      return;
    }

    const aiData = await aiRes.json() as Record<string, unknown>;
    const content = (aiData.choices as Array<Record<string, Record<string, string>>>)?.[0]?.message?.content ?? "{}";
    const analysis = JSON.parse(content) as Record<string, unknown>;

    res.json({
      summary: (analysis.summary as string) ?? "No summary available.",
      sentiment: (analysis.sentiment as string) ?? "neutral",
      actionItems: (analysis.actionItems as string[]) ?? [],
      suggestedReply: (analysis.suggestedReply as string | null) ?? null,
      priority: (analysis.priority as string) ?? "medium",
      keyTopics: (analysis.keyTopics as string[]) ?? [],
    });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/messages/:id/attachments", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const id = req.params.id as string;
  try {
    const data = await graphGet(token, `/me/messages/${id}/attachments`, {
      "$select": "id,name,contentType,size",
    }) as Record<string, unknown>;
    const attachments = (data.value as Array<Record<string, unknown>> ?? []).map((a) => ({
      id: a.id as string,
      name: (a.name as string) ?? "attachment",
      contentType: (a.contentType as string) ?? "application/octet-stream",
      size: (a.size as number) ?? 0,
    }));
    res.json({ attachments });
  } catch (err) {
    handleError(res, err);
  }
});

router.get("/email/messages/:id/attachments/:attachmentId", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const { id, attachmentId } = req.params as { id: string; attachmentId: string };
  try {
    const data = await graphGet(token, `/me/messages/${id}/attachments/${attachmentId}`) as Record<string, unknown>;
    const contentBytes = data.contentBytes as string | null;
    const contentType = (data.contentType as string) ?? "application/octet-stream";
    const name = (data.name as string) ?? "attachment";

    if (!contentBytes) {
      res.status(404).json({ error: "Attachment has no content" });
      return;
    }

    const buffer = Buffer.from(contentBytes, "base64");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader("Content-Length", String(buffer.length));
    res.send(buffer);
  } catch (err) {
    handleError(res, err);
  }
});

router.patch("/email/messages/:id/flag", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const id = req.params.id as string;
  const { flagged } = req.body as { flagged: boolean };

  try {
    const data = await graphPatch(token, `/me/messages/${id}`, {
      flag: { flagStatus: flagged ? "flagged" : "notFlagged" },
    }) as Record<string, unknown>;
    res.json(mapMessage(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.patch("/email/messages/:id/importance", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }

  const id = req.params.id as string;
  const { importance } = req.body as { importance: "low" | "normal" | "high" };
  if (!["low", "normal", "high"].includes(importance)) {
    res.status(400).json({ error: "importance must be low, normal, or high" });
    return;
  }

  try {
    const data = await graphPatch(token, `/me/messages/${id}`, { importance }) as Record<string, unknown>;
    res.json(mapMessage(data));
  } catch (err) {
    handleError(res, err);
  }
});

// ── Inbox Rules (Microsoft Graph messageRules) ────────────────────────────────

function mapRule(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    displayName: r.displayName as string,
    sequence: (r.sequence as number) ?? 0,
    isEnabled: (r.isEnabled as boolean) ?? true,
    hasError: (r.hasError as boolean) ?? false,
    isReadOnly: (r.isReadOnly as boolean) ?? false,
    conditions: (r.conditions as Record<string, unknown>) ?? {},
    actions: (r.actions as Record<string, unknown>) ?? {},
  };
}

router.get("/email/rules", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }
  try {
    const data = await graphGet(token, "/me/mailFolders/inbox/messageRules") as { value: Record<string, unknown>[] };
    res.json({ rules: (data.value ?? []).map(mapRule) });
  } catch (err) {
    handleError(res, err);
  }
});

router.post("/email/rules", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }
  try {
    const body = req.body as Record<string, unknown>;
    const data = await graphPost(token, "/me/mailFolders/inbox/messageRules", body) as Record<string, unknown>;
    res.status(201).json(mapRule(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.patch("/email/rules/:id", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }
  const id = req.params.id as string;
  try {
    const body = req.body as Record<string, unknown>;
    const data = await graphPatch(token, `/me/mailFolders/inbox/messageRules/${id}`, body) as Record<string, unknown>;
    res.json(mapRule(data));
  } catch (err) {
    handleError(res, err);
  }
});

router.delete("/email/rules/:id", async (req: Request, res: Response) => {
  const token = getToken(req);
  if (!token) { res.status(401).json({ error: "No access token" }); return; }
  const id = req.params.id as string;
  try {
    await graphDelete(token, `/me/mailFolders/inbox/messageRules/${id}`);
    res.status(204).send();
  } catch (err) {
    handleError(res, err);
  }
});

export default router;
