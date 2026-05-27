# Codex Rate Limits API

Codex App Server の `account/rateLimits/read` を呼び出し、現在のレートリミット状況を `GET /api` で返す最小APIです。

## Setup

```bash
bun install
cp .env.example .env
```

`.env` の `RATE_LIMITS_API_TOKEN` を任意の値に変更してください。APIを動かすOSユーザーで、事前に `codex login` が完了している必要があります。

Codex App Serverの型は、`GET /api` に必要な範囲だけを `src/codexAppServerTypes.ts` に抽出しています。プロトコル変更を確認したい場合は、一時ディレクトリに `codex app-server generate-ts --out <DIR>` を出力して差分を確認してください。

## Development

```bash
bun run dev
```

```bash
curl -i http://localhost:3000/api
curl -H "Authorization: Bearer change-me" http://localhost:3000/api
```

## Environment Variables

- `RATE_LIMITS_API_TOKEN`: `Authorization: Bearer <token>` と照合する必須トークン
- `PORT`: HTTPサーバーのポート。未指定時は `3000`
- `CODEX_BIN`: `codex` コマンドのパス。未指定時は `codex`

## Validation

```bash
bun test
bun run format
```
