# RailCord（X風SNS版）

鉄道ファン向けの X 風 SNS Web アプリ。
黒基調ダークテーマ＋エメラルドのアクセントで、タイムライン・フォロー・
いいね／リポスト・返信・通知・DM・ブックマークを
Firebase（Google＋メールログイン、Firestore リアルタイム同期）で動かします。

旧 Discord 風版（サーバー／チャンネル／フォーラムUI）は廃止しました。
旧コレクション（servers / channels / messages 等）は読みませんが、削除もしていません。

公開先: https://okaka-service.github.io/TrainCord/

## ファイル一覧

GitHub リポジトリ `Okaka-service/TrainCord` にそのまま置ける構成です。

| ファイル | 内容 |
|---|---|
| `package.json` | 依存関係（react / react-dom / lucide-react / firebase、開発用に vite / tailwindcss v3 など） |
| `vite.config.js` | Vite 設定。`base: '/TrainCord/'` |
| `index.html` | エントリー HTML（タイトル RailCord） |
| `tailwind.config.js` / `postcss.config.js` | Tailwind CSS v3 の設定 |
| `src/main.jsx` | React の起動、`index.css` の読み込み |
| `src/index.css` | Tailwind directives と黒基調テーマ |
| `src/firebase.js` | Firebase 初期化（firebaseConfig 直接書き込み）、Google／メアド用関数。アプリ内ブラウザ対策済み |
| `src/VerdantCord.jsx` | アプリ本体（X風SNS全体） |
| `README.md` | このファイル |

既存の `.github/workflows/deploy.yml` はそのまま使えます
（`npm install` → `npm run build`、lockファイルなし前提）。

## 機能

- 左ナビ（ホーム／検索／通知／メッセージ／ブックマーク／スペース／プロフィール）、
  スマホでは下部ナビ＋投稿ボタン＋トップバーのアバターから開くドロワー
  （プロフィール／ブックマーク／スペース／ログアウト）
- ホーム「おすすめ／フォロー中」タブ、280文字投稿、画像添付・貼り付け（圧縮）、投票
- 投稿カード: 公式バッジ、@ハンドル、相対時刻、#ハッシュタグ・@メンション・URLリンク化、
  返信／リポスト／いいね／ブックマーク／共有、自分の投稿の削除
- 投稿詳細と返信、フォロー／フォロワー、プロフィール編集
  （表示名・ハンドル・自己紹介・アイコン画像・バナー画像。画像は中央クロップ＋圧縮）
- 検索（投稿・ユーザー・ハッシュタグ）、トレンド、おすすめユーザー
- 通知（いいね・リポスト・返信・フォロー・メンション、未読ドット、既読化）
- DM（1対1、リアルタイム同期）
- スペース: 鉄道サウンドボード（Web Audio API合成）と参加中ユーザー表示。
  実際の音声通話ではありません

## GitHub への反映手順

1. リポジトリ `Okaka-service/TrainCord` を開く
2. 上のファイル一覧の各ファイルをブラウザUIで作成／編集してコミットする
   （`src/` 配下はファイル名欄に `src/VerdantCord.jsx` のようにパスごと入力）
3. 「Actions」タブでビルドが緑色のチェックになるのを確認する
4. GitHub Pages の URL（`/TrainCord/`）を開く。古い表示の場合は再読み込みする

## 公式（official）バッジについて

`users/{uid}` の `role` が `"official"` のユーザーには公式バッジが付きます。
付ける場合は、Firebase コンソールの Firestore Database → `users` →
自分のドキュメントで `role` の値を `member` から `official` に書き換えて保存し、
アプリを再読み込みしてください。既存の公式ユーザーはそのまま引き継がれます
（アプリ側は不足フィールドだけを補い、`role` を上書きしません）。

## データ設計（Firestore）

- `users/{uid}` … displayName / handle / bio / photoURL / bannerURL / role /
  followers[] / following[] / bookmarks[] / inSpace / lastSeen / createdAt
- `posts/{postId}` … 1件＝1ドキュメント。authorId / text / imageDataUrl /
  poll / replyToId / likes[] / reposts[] / replyCount / createdAt
- `notifications/{id}` … toUid / fromUid / type / postId / text / read / createdAt
- `dmConversations/{conversationId}` … participants（2人のuidをソートして結合したID）/ lastMessage
- `dmMessages/{id}` … conversationId / participants / senderId / text / createdAt

Firestore ルールは「ログイン済みのみ読み書き可」です。
いいね／リポスト／フォロー／投票はトランザクションで更新します。

## 既知の制限

- スペースは実際の音声通話（WebRTC）ではありません。参加中表示の共有と、
  自分の端末だけでのサウンドボード再生です。
- 画像は縮小・圧縮して data URL として投稿に保存します
  （Firestore 1ドキュメント 1MB 上限対策）。大きな画像はエラーになります。
- タイムライン取得は直近300件までです。おすすめは新着順です
  （本家Xのような推薦アルゴリズムはありません）。
- アイコン（400×400）とバナー（1500×500）は中央クロップ＋圧縮して
  data URL として保存します。大きな画像はエラーになります。
- ログイン済みなら誰でも投稿・フォロー等ができます。
  荒らし対策（ルールの細分化）は第2段階です。
