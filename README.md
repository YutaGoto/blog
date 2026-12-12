# YutaGoto / blog

[![action](https://github.com/YutaGoto/blog/actions/workflows/test.yml/badge.svg)](https://github.com/YutaGoto/blog/actions)
[![action](https://github.com/YutaGoto/blog/actions/workflows/ci.yml/badge.svg)](https://github.com/YutaGoto/blog/actions)

エンジニアの.ごっちの日記リポジトリ

## dev

```sh
bun run dev
```

## Jev検索のローカル実験

1. `.env.example` を `.env` にコピーし、`TYPESAFE_API_KEY` を設定します。
2. 開発サーバーを起動し、トップページを開きます。フォームは開発時のみ表示されます。

   ```sh
   bun run dev
   ```

検索語と各記事のタイトル・説明・タグがTypeSafe APIに送信されます。APIキーは
ローカルの開発サーバー内でのみ使い、ブラウザーや本番ビルドには含めません。
検索結果は開発サーバーのメモリにキャッシュします。従来のCLI検索は
`bun run jev:search -- "深夜ラジオっぽい"` で実行できます。
