import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import { handleApi } from "../http/handle";
import { HTTP_ROUTES } from "../http/routes";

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

for (const entry of HTTP_ROUTES) {
  app.http(entry.name, {
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    authLevel: "anonymous",
    route: entry.route,
    handler,
  });
}
