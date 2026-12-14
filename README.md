# RailCord / VerdantCord（作り直し版）

鉄道ファン向け Discord 風コミュニティ Web アプリ。
元の `src/VerdantCord.jsx` が消失したため、引き継ぎ仕様から
Firebase（Google＋メールログイン、Firestore リアルタイム同期）込みで作り直した版です。

## ファイル一覧

GitHub リポジトリ `Okaka-service/TrainCord` にそのまま置ける構成です。

| ファイル | 内容 |
|---|---|
| `package.json` | 依存関係（react / react-dom / lucide-react / firebase、開発用に vite / tailwindcss v3 など） |
| `vite.config.js` | Vite 設定。`base: '/TrainCord/'` |
| `index.html` | エントリー HTML（タイトル RailCord） |
| `tailwind.config.js` / `postcss.config.js` | Tailwind CSS v3 の設定 |
| `src/main.jsx` | React の起動、`index.css` の読み込み |
| `src/index.css` | Tailwind directives とスクロールバー等の最小カスタム |
| `src/firebase.js` | Firebase 初期化（firebaseConfig 直接書き込み）、Google／メアド用関数 |
| `src/VerdantCord.jsx` | アプリ本体（認証・チャット・フォーラム・ボイス・サウンドボード） |
| `README.md` | このファイル |

既存の `.github/workflows/deploy.yml` はそのまま使えます
（`npm install` → `npm run build`、lockファイルなし前提）。

## GitHub への反映手順

ローカルに Git は入れない方針なので、GitHub のブラウザ UI で行います。

1. リポジトリ `Okaka-service/TrainCord` を開く
2. 上のファイル一覧の各ファイルを「Add file → Create new file」
   （既存ファイルは鉛筆アイコンで編集）で作り、中身を貼り付けてコミットする
   - `src/` 配下のファイルは、ファイル名欄に `src/VerdantCord.jsx` のように
     パスごと入力するとフォルダごと作れます
3. 「Actions」タブでビルドが緑色のチェックになるのを確認する
4. GitHub Pages の URL（`/TrainCord/`）を開く。古い表示の場合は
   ブラウザの再読み込み（キャッシュクリア）をする

## 初回ログイン後に公式（official）権限を付ける手順

公式告知 `/announce` は、`users/{uid}` の `role` が `"official"` の人だけが使えます。

1. 公開ページで、おかか本人の Google またはメールアドレスで一度ログインする
   （これで Firestore に `users` ドキュメントが自動作成されます）
2. [Firebase コンソール](https://console.firebase.google.com/project/railcord/firestore) の
   Firestore Database → `users` コレクションを開く
3. 自分の表示名のドキュメントを選ぶ
4. `role` フィールドの値を `member` から `official` に書き換えて保存する
5. アプリを再読み込みすると、名前に「公式」バッジが付き、
   `/announce 告知文` が使えるようになります

## データ設計（Firestore）

- `users/{uid}` … displayName / photoURL / role / lastSeen
- `servers/{serverId}` … name / icon / ownerId（初期サーバーは固定ID `main`）
- `channels/{channelId}` … serverId / name / type（text・forum・voice）/ topic
  （初期チャンネルは固定ID。無ければ初回ログイン時に自動作成）
- `messages/{messageId}` … 1件＝1ドキュメント。channelId / authorId /
  text / type（text・announce・poll）/ imageDataUrl / reactions / pinned / poll
- `forumTopics/{topicId}` / `forumComments/{commentId}` … フォーラム
- `voicePresence/{channelId}_{uid}` … ボイス入室状態・ミュート状態

Firestore ルールは「ログイン済みのみ読み書き可」です。

## 既知の制限

- ボイスは擬似接続です。入室状態とミュート表示は共有されますが、
  実際の音声通話（WebRTC）は未実装です。カメラ／画面共有は
  自分のプレビュー表示のみで、他の人には送信されません。
  サウンドボードの音も自分の端末でのみ再生されます。
- 画像は縮小・圧縮して data URL としてメッセージに保存します
  （Firestore 1ドキュメント 1MB 上限対策）。大きな画像はエラーになります。
  将来 Firebase Storage へ分けるのが第2段階です。
- メッセージ表示は直近300件までです。
- ログイン済みなら誰でもサーバー／チャンネル作成やピン留めができます。
  荒らし対策（ルールの細分化、権限チェック）は第2段階です。
- 表示名・アイコンの変更は表示名のみ対応です（アイコンは Google のものを使用）。
