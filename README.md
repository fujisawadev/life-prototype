# life-prototype

置いておくと「話していない間も暮らしていて、自分から話しかけてくる」キャラクターの試作です。手のひらサイズの会話デバイス（Waveshare ESP32-S3-AUDIO-Board、前は M5Stack AtomS3R）と、スマホのブラウザの両方で話せます。

- 作った人：矢野（PM。エンジニアではありません）と Claude Code。2026年12月2日〜4日に作りました
- 目的：体験を確かめるための試作です。製品のコードとしての設計や安全対策は、これから詰める前提です
- 引き継ぎで知っておいてほしいこと（本体のアクティベーション、常に話せる構成とサーバーの選び方、AI の切り替え、既知の課題）は [docs/HANDOFF.md](docs/HANDOFF.md) にまとめています

## 構成

npm workspaces のモノレポです。アプリ本体は TypeScript です。

```
packages/core   会話と暮らしの中身（DB、会話エンジン、キャラの内側の状態、heartbeat、頼まれごと、キャラ生成）
apps/voice      音声サーバー（Node の http + ws）。本体とブラウザの音声、OTA／アクティベーション、定期実行
apps/web        Next.js 16（App Router）＋ React 19 ＋ Tailwind v4。LP、アプリ画面、API
firmware        本体のファーム。xiaozhi-esp32 v2.6.0 を改造したもの（C++ / ESP-IDF）。ビルドは firmware/sotto/README.md
```

| サービス | 役割 | 主なエンドポイント |
|---|---|---|
| voice | 本体（xiaozhi-esp32 のファーム）との WebSocket、ブラウザの「押して話す」、30分ごとの heartbeat、1分ごとのお知らせ配信 | `/xiaozhi/ota/`、`/xiaozhi/ota/activate`、`wss /xiaozhi/v1/`（本体）、`wss /browser`、`/health` |
| web | 画面と REST API（キャラ、記憶、暮らし、設定、アクティベーションの番号入力、キャラ生成） | `/api/*` |
| Postgres | すべての状態 | 起動時に `ensureSchema()` がテーブルを作る（マイグレーションの仕組みはまだない） |

### 外部サービス

| 用途 | サービス | 使っている場所 |
|---|---|---|
| 会話・暮らし・記録・生成 | Anthropic Claude（Haiku 5.5 / Sonnet 5.5） | `packages/core` |
| 聞き取り（STT） | Soniox `stt-rt-v6`（話し終わりの自動判定つき） | `apps/voice/src/stt.ts` |
| 声（TTS） | Soniox `tts-rt-v2` | `apps/voice/src/tts.ts` |
| 天気 | Open-Meteo（キー不要） | `packages/core/src/weather.ts` |

## 手元で動かす

Node 22 と Postgres が必要です。

```bash
npm install
cp .env.example .env      # キーを入れる
npm run dev:voice         # :8787
node --env-file=.env --run dev:web  # :3000
```

### 環境変数

| 変数 | どこで使う | 内容 |
|---|---|---|
| `DATABASE_URL` | web, voice | Postgres の接続先 |
| `PGSSL` | web, voice | `1` で SSL 接続 |
| `ANTHROPIC_API_KEY` | web, voice | Claude |
| `SONIOX_API_KEY` | web, voice | 聞き取りと声（web は声の試聴に使う） |
| `SONIOX_MODEL` / `SONIOX_TTS_MODEL` | voice | 省略可。モデルの差し替え用 |
| `TTS_CONCURRENCY` | voice | 声の合成の同時数（既定 1。Soniox の上限に合わせている） |
| `PUBLIC_HOST` | voice | OTA が本体に返す WebSocket の行き先のホスト名 |
| `DEVICE_TOKEN` | voice | 本体に渡すトークン（いまはサーバー側で検証していない） |
| `TEAM_PASSCODE` | web | **必須**。アカウントを作るときに入れるチームの合言葉。知っている人だけが登録できる |
| `SESSION_SECRET` | web, voice | **必須**。ログインの cookie と、ブラウザから voice につなぐ通行証の署名の鍵。web と voice で**同じ値**にする（長いランダムな文字列） |
| `VOICE_WS_URL` | web | ブラウザがつなぐ voice の WebSocket の URL（実行時に設定） |
| `NEXT_PUBLIC_VOICE_WS` | web | `VOICE_WS_URL` が未設定のときの WebSocket の URL（ビルド時に設定） |
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | voice | 旧構成の名残。使っていない |

## デプロイ（いま）

Railway に web・voice・Postgres の3サービスを置いています（リージョンは US West）。`Dockerfile.web` と `Dockerfile.voice` でビルドし、`railway up --service <name>` で上げています。会社の環境に移すときは、どこに置いても動くはずです。ただし、本体から話しかける構成にするなら、置き場所の選び方が変わります（[docs/HANDOFF.md](docs/HANDOFF.md) の「常に話せる構成」）。

## Cloudflare の社内検証

会社の `amdy-ai-toy-sotto` アカウントにある [社内検証用 Worker](https://amdy-ai-toy-sotto-staging.amdy-ai-toy-sotto.workers.dev/) は、Cloudflare Access で `@algomatic-dynamics.com` のメール認証を必須にしています。

Cloudflare の Workers Builds で会社 GitHub の `main` を選び、リポジトリ直下から `npx --yes wrangler@4.172.1 deploy` を実行します。[`wrangler.jsonc`](wrangler.jsonc) が web と voice のコンテナをビルドし、Workers Builds は push ごとに両方を反映します。ブラウザは同じホストの `/browser` で voice に接続します。

`DATABASE_URL`、`ANTHROPIC_API_KEY`、`SONIOX_API_KEY`、`TEAM_PASSCODE`、`SESSION_SECRET` は Worker のシークレットに設定します。空の Postgres を設定すると、起動時にテーブルが作られます。Cron が毎分 voice のヘルスチェックを実行し、停止していれば起動します。
