import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

export type Post = {
  slug: string
  title: string
  description?: string
  tags: string[]
  date: string
}

export type ScoredPost = {
  post: Post
  score: number
}

type ScoreQuestion = {
  type: "score"
  instructions: string
  criteria: string[]
}

export const jevBatchSize = 200

const criteria = [
  "内容が検索キーワードと正反対、またはまったく関係がない",
  "関連性がほとんどない",
  "少し関連しているが、主題ではない",
  "ある程度関連している",
  "かなり関連しており、検索結果として適切",
  "検索キーワードを最もよく表す、非常に関連性の高い記事",
]

const postsDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src/content/posts",
)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const readFrontmatter = (raw: string, filePath: string): Post => {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)

  if (!match) {
    throw new Error(`Frontmatter is missing: ${filePath}`)
  }

  const data: unknown = parse(match[1])

  if (!isRecord(data) || typeof data.title !== "string") {
    throw new Error(`A valid title is missing: ${filePath}`)
  }

  if (typeof data.date !== "string") {
    throw new Error(`A valid date is missing: ${filePath}`)
  }

  const description =
    typeof data.description === "string" ? data.description : undefined
  const tags = Array.isArray(data.tags)
    ? data.tags.filter((tag): tag is string => typeof tag === "string")
    : []
  const relativePath = relative(postsDirectory, filePath).replaceAll("\\", "/")
  const slug = relativePath.replace(/\/index\.md$/, "").replace(/\.md$/, "")

  return {
    slug,
    title: data.title,
    date: data.date,
    tags,
    ...(description ? { description } : {}),
  }
}

const markdownFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true })
  const nestedFiles = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name)

      if (entry.isDirectory()) {
        return markdownFiles(path)
      }

      return entry.isFile() && entry.name.endsWith(".md") ? [path] : []
    }),
  )

  return nestedFiles.flat()
}

export const loadPosts = async (): Promise<Post[]> => {
  const files = await markdownFiles(postsDirectory)
  const posts = await Promise.all(
    files.map(async (filePath) =>
      readFrontmatter(await readFile(filePath, "utf8"), filePath),
    ),
  )

  return posts.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  )
}

const scoreBatch = async (
  query: string,
  posts: Post[],
  apiKey: string,
): Promise<ScoredPost[]> => {
  const questions: Record<string, ScoreQuestion> = {}
  const postByQuestionId = new Map<string, Post>()

  posts.forEach((post, index) => {
    const id = `post_${index}`
    const details = [
      `タイトル: ${post.title}`,
      `概要: ${post.description ?? "なし"}`,
      `タグ: ${post.tags.length > 0 ? post.tags.join("、") : "なし"}`,
    ].join("\n")

    questions[id] = {
      type: "score",
      instructions: `次の記事の情報をもとに、検索キーワードとの意味上の関連度を評価してください。\n${details}`,
      criteria,
    }
    postByQuestionId.set(id, post)
  })

  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "jev-latest",
      state: query,
      questions,
    }),
    signal: AbortSignal.timeout(30_000),
  })
  const responseText = await response.text()

  if (!response.ok) {
    throw new Error(
      `TypeSafe API returned ${response.status}: ${responseText.slice(0, 1000)}`,
    )
  }

  let responseBody: unknown

  try {
    responseBody = JSON.parse(responseText)
  } catch {
    throw new Error("TypeSafe API returned invalid JSON")
  }

  if (!isRecord(responseBody)) {
    throw new Error("TypeSafe API response is missing answers")
  }

  const answers = responseBody.answers

  if (!isRecord(answers)) {
    throw new Error("TypeSafe API response is missing answers")
  }

  return [...postByQuestionId.entries()].map(([id, post]) => {
    const answer = answers[id]

    if (
      !isRecord(answer) ||
      typeof answer.score !== "number" ||
      !Number.isFinite(answer.score)
    ) {
      throw new Error(
        `TypeSafe API response is missing a valid score for ${id}`,
      )
    }

    return { post, score: answer.score }
  })
}

export const scorePosts = async (
  query: string,
  posts: Post[],
  apiKey: string,
): Promise<ScoredPost[]> => {
  const batches: Post[][] = []

  for (let index = 0; index < posts.length; index += jevBatchSize) {
    batches.push(posts.slice(index, index + jevBatchSize))
  }

  const batchResults = await Promise.all(
    batches.map((batch) => scoreBatch(query, batch, apiKey)),
  )

  return batchResults.flat().sort((a, b) => b.score - a.score)
}
