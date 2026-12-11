// CI の作業コピーだけで common をテナント ID に差し替える。結果はコミットしない。
import fs from "node:fs";

const file = process.argv[2] || "staticwebapp.config.json";
const marker = "https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration";
const tenant = (process.env.AZURE_TENANT_ID || "").trim();

if (!tenant) {
  console.log("AZURE_TENANT_ID は未設定です。OpenID の issuer は common のままにします。");
  process.exit(0);
}

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!guid.test(tenant)) {
  console.error("AZURE_TENANT_ID は GUID だけを指定してください。値は出力しません。");
  process.exit(1);
}

const text = fs.readFileSync(file, "utf8");
if (!text.includes(marker)) {
  console.error(`${file} に common の OpenID エンドポイントがありません。差し替えを中止しました。`);
  process.exit(1);
}

fs.writeFileSync(file, text.replace(marker, `https://login.microsoftonline.com/${tenant}/v2.0/.well-known/openid-configuration`));
console.log("デプロイ用の作業コピーで OpenID issuer を差し替えました。このファイルはコミットしないでください。");
