import React, { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Globe, Mail } from 'lucide-react'
import { BrandLogo } from '@/components/common/BrandLogo'
import { PublicFooter } from '@/components/common/PublicFooter'
import { SINC } from '@/config/site'

const TOPICS = [
  'Variables and data types',
  'Conditionals and loops',
  'Functions, scope and recursion',
  'Arrays, strings and matrices',
  'Searching and sorting',
  'Sets and hash maps',
  'Trees and graphs',
  'Dynamic programming',
  'Object-oriented programming',
]

const linkClass =
  'font-medium text-neutral-900 underline underline-offset-2 hover:text-[#ED2A2B] transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900'

/** Public product page: what Sinc Learn is, who it is for and who makes it. Prerendered for search engines. */
export const AboutPage: React.FC = () => {
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className="min-h-screen w-full bg-neutral-50 font-sans text-neutral-900 selection:bg-red-100 selection:text-red-900">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-neutral-200/80 px-4 sm:px-8 py-3.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" aria-label="Sinc Learn Home">
            <BrandLogo size="sm" orientation="horizontal" />
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-neutral-900 focus:ring-offset-2"
          >
            <span>Open Sinc Learn</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white border border-neutral-200/90 rounded-3xl p-6 sm:p-12 shadow-sm space-y-10">
          <div className="border-b border-neutral-200/80 pb-8 space-y-4">
            <h1 className="text-2xl sm:text-4xl font-extrabold text-neutral-900 tracking-tight">
              Learn programming by writing code
            </h1>
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-2xl">
              Sinc Learn is an online coding practice platform for students. Read a lesson, write your solution in the
              browser, and check it against automated test cases.
            </p>
          </div>

          <div className="space-y-10 text-sm text-neutral-700 leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">Programming courses, topic by topic</h2>
              <p>
                Courses explain each idea with theory, worked examples and code in several languages. The coding track
                then gives you problems on the same ground, from first programs to data structures and algorithms:
              </p>
              <ul className="list-disc pl-5 grid sm:grid-cols-2 gap-x-8 gap-y-1.5 text-neutral-600">
                {TOPICS.map((topic) => (
                  <li key={topic}>{topic}</li>
                ))}
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">
                Coding practice in Python, Java, C++ and Node.js
              </h2>
              <p>
                Pick a language and solve problems in a full code editor, with nothing to install. Run your code on the
                sample cases, try inputs of your own, then submit it to be checked against hidden test cases that cover
                the edge cases.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">Progress you can see</h2>
              <p>
                Solved problems earn XP and move you up through the belts, and a daily streak shows how regularly you
                practise. Accepted solutions are saved, so you can revise a problem or attempt it again later.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">For mentors and campuses</h2>
              <p>
                Mentors can follow their students&apos; submissions and see who needs help. Campus managers get
                analytics and leaderboards for their campus.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">Who can sign in</h2>
              <p>
                Sinc Learn is open to registered students, mentors and campus staff, who sign in with their Google
                account. Read the{' '}
                <Link to="/terms-and-conditions" className={linkClass}>
                  Terms &amp; Conditions
                </Link>{' '}
                for eligibility and the{' '}
                <Link to="/privacy-policy" className={linkClass}>
                  Privacy Policy
                </Link>{' '}
                for how your data is handled.
              </p>
            </section>

            <section className="p-6 bg-neutral-50 rounded-2xl border border-neutral-200/90 space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900">A Product of SINC</h2>
              <p>
                Sinc Learn is part of the SINC ecosystem, and is developed and maintained by the SINC Team. SINC, the{' '}
                {SINC.fullName}, is a technology community based in Bengaluru.
              </p>
              <ul className="space-y-2 pt-1">
                <li className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#ED2A2B] flex-shrink-0" aria-hidden="true" />
                  <a href={SINC.url} target="_blank" rel="noopener" className={linkClass}>
                    sincommunity.in
                  </a>
                </li>
                <li className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#ED2A2B] flex-shrink-0" aria-hidden="true" />
                  <a href={`mailto:${SINC.email}`} className={linkClass}>
                    {SINC.email}
                  </a>
                </li>
              </ul>
            </section>
          </div>
        </article>
      </main>

      <PublicFooter />
    </div>
  )
}
