/* Jam Host service worker: Web Push の表示とクリック遷移 */
self.addEventListener("push", (event) => {
  let data = { title: "Jam Host", body: "新しい通知があります", url: "/" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    try {
      const text = event.data ? event.data.text() : "";
      if (text) data.body = text;
    } catch {
      /* ignore */
    }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Jam Host", {
      body: data.body || "",
      data: { url: data.url || "/" },
      icon: "/favicon.svg",
      badge: "/favicon.svg",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url ? event.notification.data.url : "/";
  const target = new URL(raw, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(target);
              return;
            } catch {
              /* fall through */
            }
          }
          client.postMessage({ type: "jam-host-navigate", url: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
