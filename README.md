# Ori

Ori は、タスクと作業の進み具合を一か所に置く個人用ワークスペースです。Home で次にやることを選び、Board で進捗を整理し、Focus で作業を進められます。Journal・ルーティン・Vitals で日々の記録を残し、Agents 画面で外部エージェントの状況を確認し、Research で X の投稿を調べられます。

メッセージへの返信は別プロジェクトの beeper-agent-bridge と標準の Beeper MCP に、SNS のタイムライン閲覧は別のクライアント Noren に任せています。Ori はメッセージの監視・返信案・送信と、タイムラインの閲覧を扱いません。

機能の詳細や開発用コマンドは[技術リファレンス](docs/technical-reference.md)にまとめています。

- herdr-core の外部エージェントを一覧する場合は、[エージェントダッシュボードの接続手順](docs/herdr-dashboard.md)を参照してください。Agents 画面で本人の対応待ち・作業計画・タイムラインを確認できます。
- Xiaomi Smart Scale S200 の体重を常時稼働 Linux 端末で受信する場合は、[S200 コレクターの設定手順](docs/xiaomi-s200-collector.md)を参照してください。スマホや Home Assistant を常駐させずに、測定をローカルへ保存し Ori の体重グラフへ取り込みます。

## Docker で試す

Docker Engine/Desktop と Docker Compose があれば、Web UI と永続タスクを試せます。Git を使わない場合はソースをダウンロードして展開してください。

```sh
git clone https://github.com/yutakobayashidev/ori.git
cd ori
docker compose up -d --build --wait
```

起動前に [OIDC ログイン](docs/login.md) と [Docker の認証設定](docs/docker.md) を設定します。`http://localhost:3000` を開き、Pocket ID でログインしてください。許可した owner だけが利用できます。設定・更新・バックアップは [Docker ガイド](docs/docker.md)を参照してください。

## Linux / Nix で動かす

flake は Nix パッケージ `twitter-lite` と NixOS モジュール `services.twitter-lite` を提供します。設定例は[技術リファレンスの NixOS service](docs/technical-reference.md#nixos-service)、DB のバックアップと復元は[共有ストレージ](docs/storage-and-oauth.md)を参照してください。

## MCP で接続する

AI クライアントからは HTTP MCP の `/mcp` でタスクを読み書きできます。ツール・認証・アクセス境界は [HTTP MCP](docs/http-mcp.md) を参照してください。タスクの作成・状態変更・時間の変更は、MCP Events の署名付き Webhook と muse-link 経由の Muse へ通知できます。イベントの内容と環境変数は [MCP Events](docs/mcp-events.md) を参照してください。

**安全上の前提:** Ori の `/mcp` はブラウザの owner ログインを迂回します。信頼できる単一 owner の private な接続に限定し、公開インターネットへ匿名公開しないでください。鍵・会話 ID・住所・個人用 URL は公開設定に入れません。

## 使い始めたら

- [Ori 内の Codex 実行](docs/docker.md#add-ai-execution): Board からの作業委任と Research に使う任意機能。Home 上部でアカウントの利用枠とリセット時刻も確認できます
- [MCP telemetry](docs/telemetry.md): OpenTelemetry traces and metrics for Grafana
- [開発コマンド](docs/technical-reference.md#commands) / [実装と運用の詳細](docs/technical-reference.md)

<a id="workspaces-and-current-status"></a>

## 現在の機能と確認範囲

Homeの入力欄は、TypeSafe Jevで自然な日本語をタスク・日記に分類し、複数タスク・期限を提案します。日記は接頭辞不要でJournalへ追加し、JSTの日付別Markdownに追記保存します。保存先は既定で`~/.local/state/twitter-lite/journal/YYYY-MM-DD.md`です。`TWITTER_LITE_JOURNAL_DIR`で変更でき、訂正も元の記録を上書きせず追記します。日程はToday / Tomorrow / This week / Anytimeから選択できます。内容を編集して確定するとActivityへまとめて保存します。`/`でカードの種類を選ぶ手動入力も利用できます。設定とバックアップ方法は[Home入力ガイド](docs/home-task-composer.md)を参照してください。

Home は今日の完了を元の位置にコンパクトに残し、過去分は検索できる完了履歴から確認・復元できます。Board の Done 列は今日の完了を初期表示し、過去分も開けます。当日の判定には端末のローカル日付を使います。

タスク Activity、owner ログイン、Board、Focus、Journal は永続化されています。ルーティンはHomeからCodexとの対話で行為ごとに作成し、複数件の一括登録・動的フォーム・朝夜それぞれの実行予定と記録を扱います。日々の記録はHome内で行い、Doneは1クリック、測定はインラインフォームで保存します。血圧や体重などは共通の指標へ紐づけ、朝・夜や別ルーティンの測定値を同じ時系列グラフで確認できます。[ルーティン作成](docs/routine-builder.md)を参照してください。Vitalsにはプロトタイプの制限があります。カレンダー同期や life / Rensheng との自動連携は未実装です。[機能別の状況](docs/technical-reference.md#workspaces-and-current-status)を確認してください。

夜のルーティンは午前4時まで前日分として扱い、実際の記録日時と対象日を分けて保存します。Doneや測定記録は取り消せます。取り消しは元の記録を削除せず追記します。

Research は X のリレー（`TWITTER_RELAY_BASE_URL`）だけを情報源にします。調査用のデッキは Research が作成し、利用者は保存・名前変更・列の並べ替えと削除を行えます。列を手動で追加する機能はありません。
