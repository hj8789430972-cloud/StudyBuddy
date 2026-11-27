import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowRight,
  BookCheck,
  BrainCircuit,
  CalendarClock,
  GraduationCap,
  LineChart,
  MessageSquareText,
  Moon,
  Sparkles,
  Sun
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { AlertBanner, Badge, Button, Card } from '../components/UI.jsx';

export function LandingPage() {
  const { user, loginDemo, aiStatus } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');

  const handleDemo = async () => {
    if (demoLoading) return;
    setDemoLoading(true);
    setDemoError('');
    try {
      await loginDemo();
      navigate('/dashboard');
    } catch (err) {
      setDemoError(err.message || 'Could not start demo session. Please check the server connection.');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 text-lg font-bold">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white">
            <GraduationCap className="h-5 w-5" />
          </span>
          <span>StudyBuddy</span>
        </Link>

        <div className="flex items-center gap-2.5">
          <Badge variant={aiStatus.aiMode === 'claude' ? 'teal' : 'amber'} className="hidden sm:inline-flex">
            {aiStatus.aiMode === 'claude' ? 'Claude API Ready' : 'Mock AI Mode Available'}
          </Badge>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          {user ? (
            <Button onClick={() => navigate('/dashboard')}>
              Open Dashboard <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <>
              <Link to="/auth">
                <Button variant="ghost">Log in</Button>
              </Link>
              <Link to="/auth?mode=signup">
                <Button>Get started</Button>
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6 lg:pt-16">
        <section className="mx-auto max-w-3xl text-center">
          <Badge variant="indigo" className="mb-4">
            <Sparkles className="h-3.5 w-3.5" /> RAG Notes · BKT Mastery · Spaced Repetition
          </Badge>
          <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
            Calm, focused AI studying that adapts to what you actually know.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-300">
            Ask step-by-step questions with math and code rendering, generate quizzes straight from your PDF notes,
            and follow a spaced-repetition plan backed by Bayesian Knowledge Tracing.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" onClick={handleDemo} disabled={demoLoading}>
              {demoLoading ? 'Signing in...' : 'Try Demo Student Account'} <ArrowRight className="h-4 w-4" />
            </Button>
            <Link to="/auth?mode=signup">
              <Button size="lg" variant="outline">
                Create Free Account
              </Button>
            </Link>
          </div>
          {demoError && (
            <AlertBanner type="error" className="mx-auto mt-4 max-w-md text-left">
              {demoError}
            </AlertBanner>
          )}
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Demo credentials: <code className="font-mono">alex@studybuddy.edu</code> / <code className="font-mono">StudyBuddy123!</code>
          </p>
        </section>

        <section className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Core features">
          <Card>
            <div className="mb-3 inline-flex rounded-xl bg-indigo-50 p-2.5 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold">Ask Anything + RAG</h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Simple, Standard, or Advanced explanations with LaTeX, code blocks, source citations, and quick actions.
            </p>
          </Card>

          <Card>
            <div className="mb-3 inline-flex rounded-xl bg-teal-50 p-2.5 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300">
              <BookCheck className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold">Interactive Quiz Generator</h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Upload a PDF or enter any topic for instant feedback, full explanations, retakes, and wrong-answer review.
            </p>
          </Card>

          <Card>
            <div className="mb-3 inline-flex rounded-xl bg-indigo-50 p-2.5 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold">BKT Mastery Tracking</h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Estimates topic mastery over time using Bayesian Knowledge Tracing and identifies weak vs. strong areas.
            </p>
          </Card>

          <Card>
            <div className="mb-3 inline-flex rounded-xl bg-teal-50 p-2.5 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300">
              <CalendarClock className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold">Spaced Repetition & Trends</h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Schedules reviews earlier when mistakes happen and tracks streaks and quiz scores in one clean dashboard.
            </p>
          </Card>
        </section>

        <section className="mt-12 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <LineChart className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                Transparent AI & Validated Educational Pipelines
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Built with reproducible preprocessing for RACE, ASSISTments, and EdNet datasets, plus offline RAG & BKT evaluation scripts.
              </p>
            </div>
            <Button variant="outline" onClick={handleDemo} disabled={demoLoading}>
              {demoLoading ? 'Starting Demo...' : 'Explore Live Demo'}
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

