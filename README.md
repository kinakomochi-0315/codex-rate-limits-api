# Codex Rate Limits API

Codex App Server の `account/rateLimits/read` を呼び出し、現在の Codex レートリミット状況を `GET /api/codex-rate-limits` で返す最小 API です。

このリポジトリには実運用のトークンや認証情報を含めません。実行時の秘密情報は `.env` に置き、Git には `.env.example` だけを公開します。

## Requirements

- [Bun](https://bun.sh/)
- Codex CLI
- API を動かす OS ユーザーでの `codex login`

## API

### `GET /api/codex-rate-limits`

`Authorization: Bearer <token>` が `RATE_LIMITS_API_TOKEN` と一致した場合、Codex App Server の `account/rateLimits/read` の `result` をそのまま返します。

```bash
curl -H "Authorization: Bearer your-token-here" http://localhost:3000/api/codex-rate-limits
```

主なステータスコード:

- `200`: レートリミット情報の取得成功
- `401`: Bearer トークンなし、または不一致
- `502`: Codex App Server の起動または RPC 呼び出しに失敗
- `504`: Codex App Server からの応答がタイムアウト

## Setup

```bash
bun install
cp .env.example .env
```

`.env` の `RATE_LIMITS_API_TOKEN` は公開しない値に変更してください。`.env` は `.gitignore` で除外済みです。

Codex App Server の型は、`GET /api/codex-rate-limits` に必要な範囲だけを `src/codexAppServerTypes.ts` に抽出しています。プロトコル変更を確認したい場合は、一時ディレクトリに `codex app-server generate-ts --out <DIR>` を出力して差分を確認してください。

## Development

```bash
bun run dev
```

```bash
curl -i http://localhost:3000/api/codex-rate-limits
curl -H "Authorization: Bearer change-me" http://localhost:3000/api/codex-rate-limits
```

## Environment Variables

- `RATE_LIMITS_API_TOKEN`: `Authorization: Bearer <token>` と照合する必須トークン。公開リポジトリへ実値をコミットしないでください
- `PORT`: HTTP サーバーのポート。未指定時は `3000`
- `CODEX_BIN`: `codex` コマンドのパス。未指定時は `codex`

## Notes for Public Use

- この API は Codex App Server をローカルで起動できるユーザー向けの薄いラッパーです。
- 多人数利用や永続キャッシュは実装していません。
- 外部公開する場合は、必ず HTTPS 終端、アクセス制限、十分に長い `RATE_LIMITS_API_TOKEN` を別途設定してください。

## Validation

```bash
bun test
bun run format
```

## License

このプロジェクトは MIT License のもとで公開されています。詳細は [LICENSE](./LICENSE) を参照してください。
