import { loadEnv } from "vite"
import { loadPosts, scorePosts } from "./jev-search-core.mts"

const apiRoute = "/__local/jev-search/api"
const maxBodyBytes = 4096
const maxCachedQueries = 20

const sendJson = (response, status, body) => {
  response.statusCode = status
  response.setHeader("Content-Type", "application/json; charset=utf-8")
  response.setHeader("Cache-Control", "no-store")
  response.end(JSON.stringify(body))
}

const readJsonBody = async (request) => {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    const buffer = Buffer.from(chunk)
    size += buffer.byteLength

    if (size > maxBodyBytes) {
      throw new Error("リクエストが大きすぎます")
    }

    chunks.push(buffer)
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

export default function jevSearchDevPlugin() {
  let localEnv = {}

  return {
    name: "local-jev-search",
    apply: "serve",
    configResolved(config) {
      localEnv = loadEnv(config.mode, config.root, "")
    },
    configureServer(server) {
      const cache = new Map()
      let postsPromise

      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://localhost")

        if (url.pathname !== apiRoute) {
          next()
          return
        }

        if (request.method !== "POST") {
          sendJson(response, 405, { error: "POSTで検索してください" })
          return
        }

        void (async () => {
          const contentType = request.headers["content-type"]

          if (
            typeof contentType !== "string" ||
            !contentType.startsWith("application/json")
          ) {
            sendJson(response, 415, {
              error: "Content-Type: application/json が必要です",
            })
            return
          }

          let body

          try {
            body = await readJsonBody(request)
          } catch (error) {
            sendJson(response, 400, {
              error:
                error instanceof Error
                  ? error.message
                  : "JSONを読み取れませんでした",
            })
            return
          }

          if (
            typeof body !== "object" ||
            body === null ||
            typeof body.query !== "string"
          ) {
            sendJson(response, 400, { error: "検索語を指定してください" })
            return
          }

          const query = body.query.trim()

          if (!query || query.length > 200) {
            sendJson(response, 400, {
              error: "検索語は1〜200文字で入力してください",
            })
            return
          }

          const apiKey =
            process.env.TYPESAFE_API_KEY || localEnv.TYPESAFE_API_KEY
          console.log(query)

          if (!apiKey) {
            sendJson(response, 503, {
              error:
                ".env に TYPESAFE_API_KEY を設定して開発サーバーを再起動してください",
            })
            return
          }

          const cachedResults = cache.get(query)

          if (cachedResults) {
            cache.delete(query)
            cache.set(query, cachedResults)
            sendJson(response, 200, {
              total: cachedResults.length,
              cached: true,
              results: cachedResults.slice(0, 30).map(({ post, score }) => ({
                slug: post.slug,
                title: post.title,
                score,
              })),
            })
            return
          }

          try {
            postsPromise ??= loadPosts()
            const posts = await postsPromise
            const scoredPosts = await scorePosts(query, posts, apiKey)

            cache.set(query, scoredPosts)

            if (cache.size > maxCachedQueries) {
              const oldestQuery = cache.keys().next().value
              if (oldestQuery) cache.delete(oldestQuery)
            }

            sendJson(response, 200, {
              total: scoredPosts.length,
              cached: false,
              results: scoredPosts.slice(0, 30).map(({ post, score }) => ({
                slug: post.slug,
                title: post.title,
                score,
              })),
            })
          } catch (error) {
            console.error("[local-jev-search] Search failed", error)
            sendJson(response, 502, {
              error:
                error instanceof Error
                  ? `検索に失敗しました: ${error.message}`
                  : "検索に失敗しました",
            })
          }
        })()
      })
    },
  }
}
