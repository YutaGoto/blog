import { jevBatchSize, loadPosts, scorePosts } from "./jev-search-core.mts"

const main = async (): Promise<void> => {
  const query = process.argv.slice(2).join(" ").trim()

  if (query === "--help" || query === "-h") {
    console.log(
      '使い方: bun run jev:search -- "検索したい言葉"\n.env に TYPESAFE_API_KEY を設定してください。',
    )
    return
  }

  if (!query) {
    throw new Error(
      '検索語を指定してください。例: bun run jev:search -- "深夜ラジオっぽい"',
    )
  }

  const apiKey = process.env.TYPESAFE_API_KEY

  if (!apiKey) {
    throw new Error(
      "TYPESAFE_API_KEY が未設定です。.env に設定してください。APIキー: https://console.typesafe.ai/keys",
    )
  }

  const posts = await loadPosts()
  const results = await scorePosts(query, posts, apiKey)

  console.log(`検索語: ${query}`)
  console.log(
    `評価記事数: ${results.length} / APIリクエスト数: ${Math.ceil(results.length / jevBatchSize)}`,
  )
  console.log(`上位 ${Math.min(30, results.length)} 件:`)

  for (const { post, score } of results.slice(0, 30)) {
    const slug = post.slug.split("/").map(encodeURIComponent).join("/")
    console.log(
      `${score.toFixed(2)}  https://blog.yougoto.dev/posts/${slug}  ${post.title}`,
    )
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Jev search failed: ${message}`)
  process.exitCode = 1
})
