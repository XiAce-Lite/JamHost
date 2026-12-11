export class ApiError extends Error {
  status: number;
  code?: string;
  existingSongId?: string;

  constructor(status: number, message: string, body: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = typeof body.code === "string" ? body.code : undefined;
    this.existingSongId = typeof body.existingSongId === "string" ? body.existingSongId : undefined;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers, credentials: "include" });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  if (text) {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = { error: "ログインが必要です" };
    }
  }
  if (response.status === 401 || (response.redirected && response.url.includes("/.auth/login"))) {
    const back = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(back)}`);
    throw new ApiError(401, "ログインが必要です", body);
  }
  if (!response.ok) {
    const message = typeof body.error === "string" ? body.error : "処理に失敗しました";
    throw new ApiError(response.status, message, body);
  }
  return body as T;
}
