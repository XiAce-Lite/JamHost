import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import { handleApi } from "../http/handle";

const routes: { name: string; route: string }[] = [
  { name: "me", route: "me" },
  { name: "geocode", route: "geocode" },
  { name: "events", route: "events" },
  { name: "eventById", route: "events/{id}" },
  { name: "participants", route: "events/{id}/participants" },
  { name: "participantById", route: "events/{id}/participants/{userId}" },
  { name: "eventInvites", route: "events/{id}/invites" },
  { name: "eventInviteByToken", route: "events/{id}/invites/{token}" },
  { name: "inviteByToken", route: "invites/{token}" },
  { name: "acceptInvite", route: "invites/{token}/accept" },
  { name: "songs", route: "events/{id}/songs" },
  { name: "songById", route: "events/{id}/songs/{songId}" },
  { name: "joinSong", route: "events/{id}/songs/{songId}/join" },
  { name: "releasePart", route: "events/{id}/songs/{songId}/release" },
  { name: "partTransferable", route: "events/{id}/songs/{songId}/transferable" },
  { name: "handoffPart", route: "events/{id}/songs/{songId}/handoff" },
  { name: "boardTopics", route: "events/{id}/board/topics" },
  { name: "boardTopicById", route: "events/{id}/board/topics/{topicId}" },
  { name: "boardTransferTopic", route: "events/{id}/board/transfer-topic" },
  { name: "boardMessages", route: "events/{id}/board/topics/{topicId}/messages" },
  { name: "boardRead", route: "events/{id}/board/topics/{topicId}/read" },
  { name: "songOrder", route: "events/{id}/song-order" },
  { name: "songMinutes", route: "events/{id}/song-minutes" },
  { name: "confirmedOrder", route: "events/{id}/confirmed-order" },
  { name: "plannedStart", route: "events/{id}/songs/{songId}/planned-start" },
  { name: "pushVapid", route: "push/vapid-public-key" },
  { name: "pushSubscriptions", route: "push/subscriptions" },
];

function requestUrl(req: HttpRequest): URL {
  try {
    return new URL(req.url);
  } catch {
    return new URL(req.url, "http://localhost");
  }
}

async function handler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  let body: unknown;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const text = await req.text();
    if (text) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        return { status: 400, jsonBody: { error: "JSON の形式が正しくありません", code: "validation" } };
      }
    }
  }
  try {
    const url = requestUrl(req);
    const result = await handleApi({
      method: req.method,
      pathname: url.pathname,
      query: url.searchParams,
      principalHeader: req.headers.get("x-ms-client-principal"),
      userAgent: req.headers.get("user-agent"),
      body,
    });
    return {
      status: result.status,
      jsonBody: result.body,
      headers: { "Cache-Control": "no-store" },
    };
  } catch (error) {
    context.error(error instanceof Error ? error.message : "unhandled");
    return { status: 500, jsonBody: { error: "サーバーエラーが発生しました", code: "error" } };
  }
}

for (const entry of routes) {
  app.http(entry.name, {
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    authLevel: "anonymous",
    route: entry.route,
    handler,
  });
}
