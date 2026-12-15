import path from "path";
import { FileStore } from "./file";
import { TableStore } from "./table";
import type { Store } from "./types";

let singleton: Store | undefined;

function createStore(): Store {
  const backend = (process.env.DATA_BACKEND || "file").toLowerCase();
  const inAzure = Boolean(process.env.WEBSITE_INSTANCE_ID);
  if (backend === "table") {
    // AZURE_STORAGE_CONNECTION_STRING は旧設定向けのフォールバック（削除しない）
    const connection =
      process.env.APP_STORAGE_CONNECTION_STRING || process.env.AZURE_STORAGE_CONNECTION_STRING || "";
    if (!connection) {
      throw new Error("APP_STORAGE_CONNECTION_STRING が未設定です");
    }
    return new TableStore(connection);
  }
  if (inAzure) {
    throw new Error("Azure 上では DATA_BACKEND=table と APP_STORAGE_CONNECTION_STRING が必要です");
  }
  const file = process.env.DATA_FILE || path.join(__dirname, "..", "..", ".data", "db.json");
  return new FileStore(file);
}

export function getStore(): Store {
  if (!singleton) singleton = createStore();
  return singleton;
}
