import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Flame,
  History,
  MessageSquareText,
  Sparkles,
  Target
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { AlertBanner, Badge, Button, Card, EmptyState, LoadingSkeleton, PageHeader } from '../components/UI.jsx';
import { TrendChart } from '../components/TrendChart.jsx';

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .getDashboard()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Loading your study progress..." />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader title="Dashboard" />
        <AlertBanner type="error" title="Could not load dashboard">
          {error}
        </AlertBanner>
      </div>
    );
  }

  const { stats, performanceTrend, recentActivity, continueCard, topWeakTopic, nextDueReview } = data;
  const hasSyntheticDemo = performanceTrend.some((p) => p.isSyntheticDemo);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${user?.name?.split(' ')[0] || 'Student'}`}
        subtitle="Track your quiz mastery, spaced-repetition queue, and recent study sessions."
        actions={
          <>
            <Link to="/chat">
              <Button variant="outline">
                <MessageSquareText className="h-4 w-4" /> Ask Anything
              </Button>
            </Link>
            <Link to="/quiz">
              <Button>
                <Sparkles className="h-4 w-4" /> New Quiz
              </Button>
            </Link>
          </>
        }
      />

      {/* Continue where you left off */}
      {continueCard && (
        <Card className="border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-white to-teal-50/70 dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-teal-950/30">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Badge variant="indigo" className="mb-2">
                Continue where you left off
              </Badge>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{continueCard.title}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">{continueCard.subtitle}</p>
            </div>
            <Link to={continueCard.targetPath}>
              <Button>
                {continueCard.actionLabel} <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Study Streak</span>
            <Flame className="h-5 w-5 text-amber-500" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold">{stats.streakDays} day{stats.streakDays === 1 ? '' : 's'}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Keep studying daily to grow your streak</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Quizzes Taken</span>
            <BookOpen className="h-5 w-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold">{stats.quizzesTaken}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{stats.dueReviewsCount} topic(s) due for review</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Average Score</span>
            <Target className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold">{stats.avgScore}%</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Across completed quiz attempts</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Topics Mastered</span>
            <Award className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold">
            {stats.topicsMastered}
            <span className="text-base font-normal text-slate-400"> / {stats.totalTopicsTracked}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">BKT mastery ≥ 80%</p>
        </Card>
      </div>

      {/* Chart + Next Review Focus */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Performance Trend</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Recent quiz attempt scores over time</p>
            </div>
            {hasSyntheticDemo && (
              <Badge variant="amber">Includes clearly labeled demo seed attempts</Badge>
            )}
          </div>
          <TrendChart data={performanceTrend} />
        </Card>

        <Card className="flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold">Recommended Next Step</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Selected via BKT mastery & spaced repetition
            </p>

            {nextDueReview ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={nextDueReview.isDue ? 'rose' : 'teal'}>
                    {nextDueReview.isDue ? 'Due now' : 'Upcoming'}
                  </Badge>
                  <span className="text-xs font-medium text-slate-500">
                    Mastery: {Math.round(nextDueReview.bktMastery * 100)}%
                  </span>
                </div>
                <p className="mt-2 font-semibold text-slate-900 dark:text-white">{nextDueReview.topic}</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{nextDueReview.reason}</p>
              </div>
            ) : topWeakTopic ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="font-semibold">{topWeakTopic.topic}</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Current BKT mastery: {Math.round(topWeakTopic.bktMastery * 100)}%
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Take a quiz or ask a question to unlock personalized spaced-repetition recommendations.
              </p>
            )}
          </div>

          <div className="mt-5 flex gap-2">
            <Link to="/study-plan" className="flex-1">
              <Button variant="outline" className="w-full">
                View Study Plan
              </Button>
            </Link>
            {nextDueReview && (
              <Link
                to={`/quiz?topic=${encodeURIComponent(nextDueReview.topic)}&subject=${encodeURIComponent(nextDueReview.subject)}`}
                className="flex-1"
              >
                <Button className="w-full">Practice</Button>
              </Link>
            )}
          </div>
        </Card>
      </div>

      {/* Recent Activity */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent Activity</h2>
          <Link to="/history" className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400">
            View Quiz History
          </Link>
        </div>

        {!recentActivity.length ? (
          <EmptyState
            icon={History}
            title="No study activity yet"
            description="Ask a question in Q&A Chat or take your first generated quiz to start tracking progress."
            action={
              <Link to="/chat">
                <Button>Start Studying</Button>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentActivity.map((act) => (
              <li key={act.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{act.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {act.topic || act.activity_type} · {new Date(act.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
                <Link
                  to={act.target_path}
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Open →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

