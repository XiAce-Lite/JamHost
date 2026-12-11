# Jam Host

招待された人だけが参加できる、セッション（ジャム）の管理アプリです。サイト名は Jam Host、画面の操作文言は日本語です。希望曲の登録と、空いているパートへの便乗ができます。

画面に出る名前は Jam Host です。npm のパッケージ名は小文字の `jam-host`（API は `jam-host-api`）のままです。GitHub のリポジトリ名は `JamHost`、手元の作業フォルダは `D:\Documents\GitHub\jam-host` を想定しています。

初めて公開するときは、下の「1」から「8」の順に進めてください。ストレージの接続文字列とデプロイ トークンは、この README にもソースにも書きません。手順中の `<your-github-username>` は自分の GitHub ユーザー名、`https://<your-swa-app>.azurestaticapps.net` は Azure が発行した自分の URL に読み替えます。

このリポジトリは [MIT License](LICENSE) のオープンソースです。Copyright (c) 2026 XiAceLite。

## 1. GitHub リポジトリの作成方法

1. <https://github.com/new> を開く。
2. Owner を自分の GitHub アカウント（`<your-github-username>`）にする。
3. Repository name に `JamHost` と入力する。公開 URL は `https://github.com/<your-github-username>/JamHost` になる。
4. 公開設定は **Public** を選ぶ。
5. **Add a README**、**.gitignore**、**license** にはチェックを入れない。README と `.gitignore` は手元のフォルダにすでにある。ここで追加すると、最初の push が競合する。
6. **Create repository** を押す。中身が空のリポジトリができる。表示された `https://github.com/<your-github-username>/JamHost.git` を控える。

## 2. ローカルリポジトリをリモートに紐づけてプッシュする手順

PowerShell で、ソースがあるフォルダへ移動する。`&&` は使わない。

```powershell
cd D:\Documents\GitHub\jam-host
```

まだ Git 管理でないときだけ、初期化する。`git status` が通るフォルダでは `git init` は不要。

```powershell
git init
```

変更を載せて、最初のブランチ名を `main` にする。

```powershell
git add .
git commit -m "feat: Jam Host の初期コミット"
git branch -M main
```

`git add .` の前に、`.env`、`api/local.settings.json`、`node_modules`、`dist` が `.gitignore` に入っていることを確認する。秘密や依存パッケージはコミットしない。

空の GitHub リポジトリを `origin` にして、`main` を送る。

```powershell
git remote add origin https://github.com/<your-github-username>/JamHost.git
git push -u origin main
```

すでに `origin` があるときは `git remote add` を繰り返さない。送り先を直すときは次を使う。

```powershell
git remote set-url origin https://github.com/<your-github-username>/JamHost.git
```

続けて開発用ブランチ `develop` を作り、同じ内容を送る。これで `main` と `develop` の2本がそろう。

```powershell
git checkout -b develop
git push -u origin develop
```

## 3. Azure Static Web Apps の作成（新規／既存を使う場合）と GitHub 連携の方法

画面と API は Azure Static Web Apps で動く。GitHub Actions の `.github/workflows/azure-static-web-apps.yml` がデプロイする。Azure の画面が別のワークフローファイルを作ると、同じアプリへ二重にデプロイしようとするので、自動生成された方は使わない。

### 新しく作る場合

1. [Azure Portal](https://portal.azure.com/) で **リソースの作成** を開く。
2. **Static Web App**（静的 Web アプリ）を選んで作成する。
3. ホスティング プランは **Free** を選ぶ。ログインは Azure が用意する組み込みの Microsoft ログインを使うので、Entra のアプリ登録は要らない（節 5）。このリポジトリの `staticwebapp.config.json` には `auth` ブロックを置いていない。
4. デプロイのソースは **その他 / Other** にする。この選び方なら Azure はワークフローを作らず、デプロイ トークンだけを発行する。
5. 作成後、対象リソースの **概要** を開き、**デプロイ トークンの管理** からトークンをコピーする。この値は GitHub の Secret にだけ置き、チャットや README には貼らない。
6. GitHub をソースに選んで作成した場合、Azure が `.github/workflows/` に別の `azure-static-web-apps-*.yml` を追加することがある。リポジトリには既に `.github/workflows/azure-static-web-apps.yml` がある。自動生成されたファイルはコミットせず、既存の1本だけを残す。

### 既にある Static Web Apps を使う場合

1. Azure Portal で、使う Static Web App のリソースを開く。
2. 左のメニューまたは上部の **概要** を開く。
3. **デプロイ トークンの管理** を押し、表示されたトークンをコピーする。
4. トークンは次の節の `AZURE_STATIC_WEB_APPS_API_TOKEN` に登録する。ポータル側で GitHub を再接続して新しいワークフローを作らない。

発行されたサイトの URL は `https://<your-swa-app>.azurestaticapps.net` の形になる。**概要** の URL を控える。

## 4. GitHub Secrets に登録が必要なもの

1. `https://github.com/<your-github-username>/JamHost` を開く。
2. **Settings → Secrets and variables → Actions** を開く。
3. **New repository secret** を押す。
4. Name に `AZURE_STATIC_WEB_APPS_API_TOKEN`、Secret に前の節でコピーしたデプロイ トークンを貼って保存する。

Free プランでは `AZURE_TENANT_ID` は登録しない。ログインを単一の Entra テナントに限る設定は、Standard プランのカスタム認証でだけ使えるため。

## 5. 組み込みの Microsoft ログインと Azure SWA の App Settings（環境変数）設定

Free プランは、Azure が用意する組み込みの Microsoft ログイン（`/.auth/login/aad`）を使います。このため、Entra のアプリ登録、クライアント ID、クライアント シークレットは不要です。`staticwebapp.config.json` に `auth` ブロックは置きません。ローカルの `npm run start:local` はモックログインなので、Azure の設定は不要です。

注意：組み込みログインは、個人の Microsoft アカウントを含む任意の Microsoft アカウントでサインインできます。テナントで絞ることはできません。参加するには招待が必要ですが、サインインできた人は誰でもセッションを作成できます。

### Table Storage の接続文字列

1. Azure Portal で汎用 v2 のストレージ アカウントを開く。無ければ作成する。
2. **セキュリティとネットワーク** → **アクセス キー** を開く。
3. **接続文字列** をコピーする。これが `APP_STORAGE_CONNECTION_STRING` になる。キーそのものは README や Git に書かない。

アプリの起動時に `JamUsers`、`JamEvents`、`JamMembers`、`JamUserMembers`、`JamInvites`、`JamEventInvites`、`JamSongs` を作る。

### Static Web Apps の環境変数

1. Azure Portal で対象の Static Web App を開く。
2. **設定 → 環境変数**（画面によっては **Configuration / Application settings**）を開く。
3. 次を追加して保存する。値の列はポータルでコピーしたもので、この表には書かない。

| 名前 | 値 |
| --- | --- |
| `DATA_BACKEND` | `table` |
| `APP_STORAGE_CONNECTION_STRING` | ストレージ アカウントの接続文字列 |

`DATA_BACKEND=table` を忘れると、本番の API は起動時に停止する。Azure 上のファイル保存は、インスタンスが消えるとデータも消えるため使わない。

## 6. `main` ブランチへのプッシュで自動デプロイされることの確認方法

`main` へ push するか、`develop` から `main` へ Pull Request をマージすると、`.github/workflows/azure-static-web-apps.yml` が動く。Actions の画面から **Run workflow** で同じワークフローを手動実行することもできる。

1. `https://github.com/<your-github-username>/JamHost/actions` を開く。
2. 左の一覧から **Azure Static Web Apps**（ファイルは `.github/workflows/azure-static-web-apps.yml`）を選ぶ。
3. 最新の実行を開き、ジョブ **Test, build, and deploy** が緑のチェックになるまで待つ。
4. ジョブの中の **Deploy to Azure Static Web Apps** も緑であることを確認する。赤のときはログを開き、Secret の名前が `AZURE_STATIC_WEB_APPS_API_TOKEN` であることと、テストまたはビルドの失敗箇所を見る。トークンの中身はログに出さない。
5. ブラウザで `https://<your-swa-app>.azurestaticapps.net` を開く。
6. Microsoft アカウントでログインし、ホームが表示されること、イベントを作成できることを確認する。ログインできないときは、`staticwebapp.config.json` に `auth` ブロックが残っていないか、ログインの URL が `/.auth/login/aad` になっているかを見直す。カスタム認証は Free では使えない。

ワークフローは Node.js 22 で `npm ci`、`npm ci --prefix api`、`npm test`、`npm run build`、`npm run build --prefix api` を実行してから、ビルド済みの `dist` と `api` をアップロードする。

## 7. `develop` ブランチでの開発の流れ

普段の作業は `develop` で行う。`develop` への push は本番へ出ない。`.github/workflows/ci.yml` がテストとビルドだけを実行する。`main` または `develop` 向けの Pull Request でも同じ CI が動く。

```powershell
cd D:\Documents\GitHub\jam-host
git checkout develop
npm run start:local
```

ブラウザで <http://localhost:4280> を開き、モックログインで確認する。止めるときはそのウィンドウで Ctrl+C です。

確認できたら `develop` へ送る。

```powershell
git add .
git commit -m "feat: 変更内容"
git push
```

GitHub の **Actions** で **CI**（`.github/workflows/ci.yml`）が緑になることを確認する。このワークフローは Azure へデプロイしない。

本番へ出すときは、GitHub で **Pull requests → New pull request** を開き、base を `main`、compare を `develop` にして作成する。CI が通ったら **Merge pull request** を押す。マージは `main` への push になるので、節 6 のデプロイが自動で始まる。

## 8. GitHub Pages でのリダイレクト設定（`https://<your-github-username>.github.io/JamHost/`）

アプリ本体は Azure Static Web Apps のままです。`https://<your-github-username>.github.io/JamHost/` は、そこへ飛ばす短い公開 URL です。Pages には API もデータも置かない。

リポジトリ内の `docs/index.html` と `docs/404.html` には自分の Azure URL を直書きせず、GitHub Actions（`.github/workflows/pages.yml`）の配信時だけ Variable の `SWA_URL` で差し替えます。

1. `https://github.com/<your-github-username>/JamHost` の **Settings → Secrets and variables → Actions → Variables** を開く。
2. **New repository variable** を押し、Name に `SWA_URL`、Value に節 3 で控えた Azure Static Web Apps の URL（例: `https://<your-swa-app>.azurestaticapps.net`）を入れて保存する。
3. **Settings → Pages** を開き、Source を **GitHub Actions** に変更する。
4. **Actions → Deploy GitHub Pages** を開き、**Run workflow** で実行する（`main` への `docs/` 更新でも自動で動く）。
5. しばらく待って `https://<your-github-username>.github.io/JamHost/` を開く。Azure Static Web Apps の URL へ移ることを確認する。
6. `https://<your-github-username>.github.io/JamHost/?invite=...` のようにクエリを付けて開き、移動先にも同じ `?invite=...` が残ることを確認する。`/JamHost` より後ろのパス（例: `/invite/<トークン>`）と `#` 以降も転送する。

`docs/.nojekyll` があるので、GitHub Pages は Jekyll で HTML を加工しない。JavaScript が無い場合は `meta refresh` とページ内のリンクで、Azure のトップへ移る。

## 秘密情報

ストレージの接続文字列とデプロイ トークンは、ソースにもコミットする設定ファイルにも書きません。

- ローカルの API は、Git に含めない `api/local.settings.json` を読みます。`api/local.settings.json.example` を同じフォルダへコピーして作ります。`npm run start:local` は、ファイルが無いときだけ example をコピーします。
- ルートの `.env` も Git に含めません。項目の見本は [`.env.example`](.env.example) です。値は空のままです。
- 本番の値は Azure Static Web Apps のアプリケーション設定に入れます。名前は `APP_STORAGE_CONNECTION_STRING` と `DATA_BACKEND` です。
- コミット済みの `staticwebapp.config.json` には `auth` ブロックがなく、秘密の値も入っていません。

Azure Static Web Apps（SWA）に載せる想定です。API は SWA のマネージド Functions（Node / TypeScript）、データは Azure Table Storage です。ローカルでは `swa start` とモックログイン、アプリデータは JSON ファイルで動きます。

## データストアに Table Storage を選んだ理由

曲・参加者・招待は「イベント ID でまとめて取る」「トークンで 1 件取る」だけです。集計や全文検索はありません。この形は Table Storage のパーティション / 行キーと一致します。

- Cosmos DB（サーバーレス）は待っているだけでも課金が乗りやすく、無料枠はサブスクリプションで 1 つです。すでに別の用途で使っていることがあります。
- Table Storage は汎用ストレージアカウントに含まれ、この規模（1 セッションおおよそ 30 人）ならほぼ無料です。
- ローカルは Azurite で同じテーブル API を使えます。開発の既定はファイル（`api/.data/db.json`）なので、クラウドのアカウントがなくても `swa start` できます。

Azure 上でファイル保存は使えません。インスタンスが消えるとデータも消えるため、本番では起動時にエラーにします。

## アーキテクチャ

```text
ブラウザ (React + Vite)
    │  Cookie（SWA 認証）
    ▼
Azure Static Web Apps
    ├─ 静的ファイル（ログインページ以外は authenticated）
    ├─ /.auth/*  Microsoft ログイン（組み込み、Free プラン）
    └─ /api/*    マネージド Functions
                    │
                    ▼
              認可（参加者でなければ 404）
                    │
                    ▼
         Table Storage（ローカルは JSON ファイル）
```

画面で隠すだけでは足りないので、一覧・詳細・曲・招待のすべてを API で拒否します。招待されていないユーザーには 403 ではなく **404** を返し、セッションの存在を知らせません。参加者だが管理者ではない操作（編集や招待の発行）は 403 です。

## データモデル

| 実体 | キー | 内容 |
| --- | --- | --- |
| ユーザー | ユーザー ID | 表示名（ログイン ID とは別）、メール |
| セッション | セッション ID | タイトル、日付、OPEN / START / END、会場、住所、緯度経度、参加費、1杯目、オーダー、その他費用、説明、定員（最大 30）、主催者、削除フラグ |
| 参加 | セッション ID + ユーザー ID | 役割（主催 / 共同管理者 / 参加者）、表示名 |
| 参加の逆引き | ユーザー ID + セッション ID | ホームの「自分のセッション」用 |
| 招待 | 推測しにくいトークン | 期限、回数上限、使用回数、無効化、メール限定（任意） |
| 曲 | セッション ID + 曲 ID | 曲名、アーティスト、キー、メモ、参考 URL、状態、並び順、担当パート |

パートは `Vo / Cho / Gt1 / Gt2 / Ba / Drs / Key1 / Key2 / Other` です。標準パートは 1 人だけ。`Other` は自由記入で、表記が違えば複数置けます。各担当に「譲渡可能」を付けられます。空いているパートか、譲渡可能なパートだけ便乗できます。

曲名の重複は、空白や全角半角をそろえた曲名の一致です。見送りにした曲は重複とみなしません。アーティストが違っても曲名が同じなら重複です。

終了判定は終了時刻（日本時間）です。終了後は参照だけです。削除は論理削除で、ストレージには残しますが API からは出しません。

## ローカル開発

必要なもの:

- Node.js 20 以上
- Azure Functions Core Tools v4（`func`）。入っていなければ起動スクリプトが `api` 配下へ入れます
- SWA CLI。入っていなければ `npx` で起動します
- Azurite（Functions ホストが内部ストレージを要求するため。アプリデータ自体はファイルです）。起動スクリプトが立ち上げます

Windows（PowerShell）では、リポジトリを `D:\Documents\GitHub\jam-host` に置いてから次を実行します。`&&` は使いません。

```powershell
cd D:\Documents\GitHub\jam-host
npm install
npm install --prefix api
npm test
npm run start:local
```

`npm run start:local` は `node scripts/start-local.mjs` です。依存関係が無ければ入れ、Azurite を起動し、フロントと API をビルドしてから次と同等のコマンドを実行します。

```powershell
swa start dist --api-location api --port 4280 --swa-config-location local
```

ブラウザで <http://localhost:4280> を開きます。止めるときはそのウィンドウで Ctrl+C です。

macOS / Linux でも同じ `npm run start:local` を使います。

ローカル用の `local/staticwebapp.config.json` は、本番と同じルート保護ですが、401 の転送先だけが違います（ローカルは `/login`、本番は `/.auth/login/aad`）。ローカルではログインページのモック入力を使うためです。本番用の `staticwebapp.config.json` は `auth` ブロックがなく、そのままデプロイします。

開発サーバーを分けたい場合は、PowerShell を 3 つ開きます。

```powershell
npx azurite --silent --location api/.azurite --skipApiVersionCheck
```

```powershell
npm start --prefix api
```

```powershell
npx swa start http://localhost:5173 --api-location api --run "npm run dev"
```

3 つ目の前に、別のウィンドウで `npm run dev` は不要です。`swa start` の `--run` が Vite を起動します。

アプリデータの保存先は `api/.data/db.json` です（`DATA_BACKEND=file`、既定）。このフォルダは Git に含めません。

テーブル実装をローカルで試すときは、追跡されない `api/local.settings.json` の `DATA_BACKEND` を `table` にし、`APP_STORAGE_CONNECTION_STRING` に Azurite か自分のストレージの接続文字列を書きます。example の `AzureWebJobsStorage` は Azurite 用のエイリアス `UseDevelopmentStorage=true` です。クラウドの接続文字列は example にも README にも書きません。

### モックログインで一連の流れを確認する

ローカルの `swa start` は Entra ID に接続しません。未ログインで開くとログインページに、次のボタンが出ます。

- 主催者として入る（`organizer-1` / `organizer@example.com`）
- 参加者として入る（`member-1` / `member@example.com`）
- 招待されていない人として入る（`stranger-1` / `stranger@example.com`）

SWA CLI は API にクレームを渡さないため、最初の表示名はメールの @ より前です。ホーム右上から変更できます。

1. 主催者で入り、「新しいセッションを作る」。
2. 「招待」タブで「招待リンクを作る」。リンクをコピーする。
3. 「別のユーザーに切り替える」を押し、参加者で入る。コピーした `/invite/...` を開いて「参加する」。
4. 「希望曲」で曲を登録する。主催者に戻って、空いているパートに「便乗する」。
5. 招待されていない人でホームを見る。そのセッションは出ません。URL を直接開いても「見つかりません」（API は 404）です。

招待リンクを未ログインで開いた場合は、ログイン後に同じ URL へ戻ります。

サーバー起動中に同じ流れを API だけで確認する:

```powershell
node scripts/local-flow.mjs
```

## テスト

認可は API のサービス層と HTTP ハンドラで検証しています。

```powershell
npm test
```

見ていること:

- 未ログインは 401
- 招待されていないユーザーは一覧に出ず、詳細・曲・更新は 404
- 招待の受諾で参加者になり、曲の登録と空パートへの便乗ができる
- 埋まっているパートは 409。譲渡可能なら引き継げる
- 無効・期限切れ・回数上限・別メール宛の招待は拒否
- 定員、共同管理者、終了後の読み取り専用、論理削除、曲名の重複

手元の SWA CLI から載せる場合（PowerShell）は、デプロイ トークンを聞かれたら貼ります。トークンはコマンドの引数に残しません。

```powershell
npm run build
npm run build:api
swa deploy ./dist --api-location ./api --env production
```

## 招待の渡し方

自動ではメールを送りません。主催者（または共同管理者）がリンクをコピーするか、QR コードを見せます。詳しい設定で、期限・回数・特定のメールアドレスだけ、に絞れます。メールアドレスを指定しても送信はしないので、その人にリンクを渡す必要があります。

## 画面

- ホーム: 主催しているセッション、参加するセッション、新規作成。終了分はチェックを入れると表示（参照のみ）。
- セッション作成 / 編集: タイトル、日付、OPEN / START / END（5 分単位。10:00 始まりで 1:00〜7:00 は除く）、会場、住所、OpenStreetMap、参加費、1杯目、オーダー（1ドリンク / 1ドリンク or 1フード / 1フード / オーダー不要）、その他費用、説明、定員。
- 案内 / 希望曲 / 招待（管理者）。参加者を共同管理者にできる。
- 希望曲: 送るとすぐ採用として載る。重複は「すでに希望曲としてリストアップされています」。空パートへ便乗できる。譲渡可能パートは奪わず、掲示板で相談してから担当者か管理者が渡す。
- 掲示板: イベントごとのトピックとチャット。`パート譲渡の相談` はイベントに1つだけ自動で用意され、譲渡可能なパートからはその投稿欄に下書きが入ります。通常トピックは作成者か管理者が、固定トピックは管理者だけが削除できます。管理者が固定トピックを消したあとは、譲渡の相談を押したときだけ作り直します。`@表示名` の未読はタブに件数が出ます。招待された人だけが見られます。
- 表示名はプロフィールで変更する。ログイン ID とは別です。

地図の検索は [Nominatim](https://nominatim.openstreetmap.org/) を API 経由で呼ぶので、外向き HTTPS が必要です。見つからなくても住所の文字だけで保存できます。利用ポリシーに合わせ、連続検索はしないでください。

## 残しているもの

- 招待メールの自動送信（送付基盤がないため）
- いいね / 投票
- 削除したセッションを画面から戻す操作（データは残る）
- 複数インスタンスにまたがるパート取り合いの厳密なロック（同一プロセス内では直列化。同時入力はまれ、という前提）
- リアルタイム更新（操作のあと再読み込み）
- 単一の Entra テナントへのログイン制限（Standard プランのカスタム認証が必要）
- ログインできた人を、アプリ側で絞る仕組み（今は誰でもセッションを作成できる）
