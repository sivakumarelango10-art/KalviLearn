/**
 * Rules shared by the student pages, the judge and Content Studio for the questions under Learn > Coding.
 *
 * A stored Learn question is a `Problem` row without a belt and without a lesson, whose `subdivision` is the title of one
 * of the Learn topics below. Its languages are the languages it has starter code for.
 */
export type LearnLanguage = 'python' | 'nodejs' | 'java' | 'cpp'

export interface LearnTopicName {
  slug: string
  title: string
}

/** Same topics as src/data/learn/coding/topics.ts, which also holds icons and is therefore not used on the server. */
export const LEARN_TOPICS: LearnTopicName[] = [
  { slug: 'variables-data-types', title: 'Variables & Data Types' },
  { slug: 'basic-arithmetic-operations', title: 'Basic Arithmetic Operations' },
  { slug: 'conditionals-control-flow', title: 'Conditionals / Control Flow' },
  { slug: 'loops', title: 'Loops' },
  { slug: 'nested-loops', title: 'Nested Loops' },
  { slug: 'functions', title: 'Functions' },
  { slug: 'scope', title: 'Scope' },
  { slug: 'arrays-1d-lists', title: '1D Arrays / Lists' },
  { slug: 'strings-as-arrays', title: 'Strings as Arrays' },
  { slug: 'arrays-2d-matrices', title: '2D Arrays / Matrices' },
  { slug: 'linear-search', title: 'Linear Search' },
  { slug: 'binary-search', title: 'Binary Search' },
  { slug: 'sorting', title: 'Sorting' },
  { slug: 'sets', title: 'Sets' },
  { slug: 'two-pointers', title: 'Two Pointers' },
  { slug: 'dictionaries-hash-maps', title: 'Dictionaries / Hash Maps' },
  { slug: 'recursion', title: 'Recursion' },
  { slug: 'trees-bst', title: 'Trees / BST' },
  { slug: 'graphs', title: 'Graphs' },
  { slug: 'dynamic-programming', title: 'Dynamic Programming' },
  { slug: 'dsa-algorithms', title: 'DSA Algorithms' },
  { slug: 'oop-classes-objects', title: 'OOP — Classes & Objects' },
  { slug: 'oop-methods', title: 'OOP — Methods' },
  { slug: 'oop-inheritance', title: 'OOP — Inheritance' },
]

/** What the topic pages show for each question. */
export interface LearnQuestionCard {
  id: string
  slug: string
  topicSlug: string
  title: string
  order: number
  difficulty: 'Easy' | 'Medium' | 'Hard'
  problemStatement: string
  languages: LearnLanguage[]
}

/** The stored questions students can open, and the built-in ones an admin took offline. */
export interface StoredLearnCatalog {
  questions: LearnQuestionCard[]
  closed: string[]
}

export const learnQuestionId = (topicSlug: string, slug: string): string => `learn:${topicSlug}:${slug}`

export function findLearnTopic(titleOrSlug?: string | null): LearnTopicName | undefined {
  const wanted = (titleOrSlug || '').trim().toLowerCase()
  return LEARN_TOPICS.find((t) => t.slug === wanted || t.title.toLowerCase() === wanted)
}

/** The Learn topic a stored question belongs to, or undefined when it is a Practice or lesson question. */
export function getLearnTopicOf(problem: {
  beltId?: string | null
  learningUnitId?: string | null
  subdivision?: string | null
}): LearnTopicName | undefined {
  return problem.beltId || problem.learningUnitId ? undefined : findLearnTopic(problem.subdivision)
}

const STARTER_KEYS: Array<[LearnLanguage, string[]]> = [
  ['python', ['python']],
  ['nodejs', ['javascript', 'nodejs']],
  ['java', ['java']],
  ['cpp', ['cpp']],
]

/** Starter code by the language names the workspace uses. */
export function toLearnStarterCodes(stored: Record<string, string> | null | undefined): Partial<Record<LearnLanguage, string>> {
  const codes: Partial<Record<LearnLanguage, string>> = {}
  for (const [language, keys] of STARTER_KEYS) {
    const key = keys.find((k) => typeof stored?.[k] === 'string')
    if (key) codes[language] = stored![key]
  }
  return codes
}

/** A question without any starter code is open to every language. */
export function getLearnLanguages(stored: Record<string, string> | null | undefined): LearnLanguage[] {
  const languages = Object.keys(toLearnStarterCodes(stored)) as LearnLanguage[]
  return languages.length > 0 ? languages : STARTER_KEYS.map(([language]) => language)
}
