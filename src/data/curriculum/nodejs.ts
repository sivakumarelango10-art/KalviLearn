import { getPracticeBank } from '../practiceBank'
import { LanguageCurriculum, LanguageBelt, LanguageProblem } from './types'
import { isPracticeArchiveEnabled } from '../../lib/featureFlags'

function buildBelts(): LanguageBelt[] {
  const archiveEnabled = isPracticeArchiveEnabled()
  return getPracticeBank().map((rawBelt) => {
    const meta = {
      order: rawBelt.order,
      name: `${rawBelt.name} (${rawBelt.title})`,
      title: rawBelt.title,
      description: rawBelt.description,
      color: rawBelt.color,
    }

    const problems: LanguageProblem[] = rawBelt.problems
      .filter((p) => !archiveEnabled || p.isActive !== false)
      .map((p) => ({
        id: `nodejs_${p.slug}`,
        slug: p.slug,
        legacySlug: p.legacySlug,
        learningUnitId: p.learningUnitId || p.id,
        language: 'nodejs',
        belt: rawBelt.order,
        beltName: meta.name,
        beltTitle: meta.title,
        beltColor: meta.color,
        beltDescription: meta.description,
        order: p.order,
        globalNumber: p.globalNumber,
        subdivision: p.subdivision,
        title: p.title,
        description: p.description,
        inputFormat: p.inputFormat,
        outputFormat: p.outputFormat,
        constraints: p.constraints,
        explanation: p.explanation,
        exampleExplanation: p.exampleExplanation,
        examples: p.examples || [],
        difficulty: p.difficulty as 'Easy' | 'Medium' | 'Hard',
        xp: 50,
        isActive: p.isActive !== false,
        canonicalProblemId: p.canonicalProblemId || null,
        starterCode:
          p.starterCodes?.javascript ||
          'const fs = require("fs");\n\nfunction solve() {\n    const input = fs.readFileSync(0, "utf-8").trim();\n    if (!input) return;\n}\n\nsolve();\n',
        testCases: p.testCases || [],
      }))

    return {
      order: rawBelt.order,
      name: meta.name,
      title: meta.title,
      description: meta.description,
      color: meta.color,
      language: 'nodejs',
      problems,
    }
  })
}

export const nodejsCurriculum: LanguageCurriculum = {
  language: 'nodejs',
  name: 'Node.js',
  badgeName: 'Node 18',
  description: 'Build fast, scalable algorithms using JavaScript in the Node.js V8 runtime environment.',
  monacoLanguage: 'javascript',
  runnerLanguage: 'javascript',
  get belts() {
    return buildBelts()
  },
}
