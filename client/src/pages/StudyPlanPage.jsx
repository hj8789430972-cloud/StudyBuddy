import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrainCircuit, CalendarClock, CheckCircle2, Clock, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../api/client.js';
import { AlertBanner, Badge, Button, Card, EmptyState, LoadingSkeleton, PageHeader } from '../components/UI.jsx';

export function StudyPlanPage() {
  const [data, setData] = useState(null);
  const [cadence, setCadence] = useState('weekly');
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [completingId, setCompletingId] = useState(null);
  const [error, setError] = useState('');

  const loadData = async () => {
    setError('');
    try {
      const res = await api.getRecommendations();
      setData(res);
      if (res.studyPlan?.cadence) setCadence(res.studyPlan.cadence);
    } catch (err) {
      setError(err.message || 'Failed to load study recommendations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRegeneratePlan = async (targetCadence) => {
    setRegenerating(true);
    setError('');
    try {
      const res = await api.generateStudyPlan(targetCadence);
      setCadence(targetCadence);
      setData((prev) => ({ ...(prev || {}), studyPlan: res.studyPlan }));
    } catch (err) {
      setError(err.message || 'Could not regenerate study plan.');
    } finally {
      setRegenerating(false);
    }
  };

  const handleCompleteReview = async (scheduleId) => {
    setCompletingId(scheduleId);
    setError('');
    try {
      await api.completeReview(scheduleId, 0.88);
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not mark review complete.');
    } finally {
      setCompletingId(null);
    }
  };

  if (loading) {
    return (
      <div>
        <PageHeader title="Study Plan & Recommendations" subtitle="Analyzing topic mastery and review intervals..." />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Personalized Study Plan" />
        <AlertBanner type="error" title="Could not load study plan">
          {error}
        </AlertBanner>
        <Button onClick={() => { setLoading(true); loadData(); }}>
          <RefreshCw className="h-4 w-4" /> Retry
        </Button>
      </div>
    );
  }

  const { weakAreas = [], developingAreas = [], strongAreas = [], spacedRepetitionQueue = [], dueCount = 0, studyPlan } = data || {};

  return (
    <div className="space-y-6">
      <PageHeader
        title="Personalized Study Plan"
        subtitle="Topic mastery via Bayesian Knowledge Tracing (BKT) and spaced-repetition scheduling."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={cadence === 'daily' ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={cadence === 'daily'}
              disabled={regenerating}
              onClick={() => handleRegeneratePlan('daily')}
            >
              Daily Plan
            </Button>
            <Button
              variant={cadence === 'weekly' ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={cadence === 'weekly'}
              disabled={regenerating}
              onClick={() => handleRegeneratePlan('weekly')}
            >
              Weekly Plan
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={regenerating}
              onClick={() => handleRegeneratePlan(cadence)}
            >
              <RefreshCw className={`h-4 w-4 ${regenerating ? 'animate-spin' : ''}`} />
              {regenerating ? 'Generating...' : 'Generate New Plan'}
            </Button>
          </div>
        }
      />

      {error && <AlertBanner type="error">{error}</AlertBanner>}

      {/* Weak vs Strong Areas */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BrainCircuit className="h-5 w-5 text-rose-500" />
              Focus Areas (Weak & Developing)
            </h2>
            <Badge variant="rose">{weakAreas.length + developingAreas.length} topic(s)</Badge>
          </div>

          {weakAreas.length + developingAreas.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No weak areas detected yet. Keep taking quizzes to calibrate your mastery profile.
            </p>
          ) : (
            <div className="space-y-3">
              {[...weakAreas, ...developingAreas].map((t) => (
                <div
                  key={t.topic}
                  className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{t.topic}</p>
                      <p className="text-xs text-slate-500">
                        {t.subject} · {t.attemptsCount} attempt(s) · {t.questionsAskedCount} chat Q(s)
                      </p>
                    </div>
                    <Link to={`/quiz?topic=${encodeURIComponent(t.topic)}&subject=${encodeURIComponent(t.subject)}`}>
                      <Button size="sm" variant="outline">
                        Practice
                      </Button>
                    </Link>
                  </div>
                  <div className="mt-2.5 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>BKT Mastery</span>
                      <span className="font-semibold">{Math.round(t.bktMastery * 100)}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full ${t.bktMastery < 0.55 ? 'bg-rose-500' : 'bg-amber-500'}`}
                        style={{ width: `${Math.round(t.bktMastery * 100)}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Baseline weighted accuracy: {Math.round(t.baselineAccuracy * 100)}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              Strong / Mastered Areas
            </h2>
            <Badge variant="emerald">{strongAreas.length} mastered</Badge>
          </div>

          {!strongAreas.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Topics reach Mastered status once your estimated BKT mastery hits 80% or higher.
            </p>
          ) : (
            <div className="space-y-3">
              {strongAreas.map((t) => (
                <div
                  key={t.topic}
                  className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">{t.topic}</p>
                      <p className="text-xs text-slate-500">
                        {t.subject} · {t.correctCount}/{t.attemptsCount} correct
                      </p>
                    </div>
                    <Badge variant="emerald">{Math.round(t.bktMastery * 100)}% BKT</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Spaced Repetition Scheduler */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <CalendarClock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Spaced Repetition Review Queue
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Topics with low mastery or missed questions are scheduled sooner.
            </p>
          </div>
          <Badge variant={dueCount > 0 ? 'rose' : 'teal'}>
            {dueCount} due now
          </Badge>
        </div>

        {!spacedRepetitionQueue.length ? (
          <EmptyState
            icon={CalendarClock}
            title="No scheduled reviews yet"
            description="Complete a quiz to automatically populate your spaced-repetition calendar."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {spacedRepetitionQueue.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{item.topic}</span>
                    <Badge
                      variant={
                        item.status === 'completed' ? 'emerald' : item.isDue ? 'rose' : 'teal'
                      }
                    >
                      {item.status === 'completed' ? 'Completed' : item.isDue ? 'Due now' : 'Scheduled'}
                    </Badge>
                    <span className="text-xs text-slate-500">
                      Interval: {item.intervalDays}d · Lapses: {item.lapses}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {item.reason} · Next review: {new Date(item.nextReviewAt).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    to={`/quiz?topic=${encodeURIComponent(item.topic)}&subject=${encodeURIComponent(item.subject)}`}
                  >
                    <Button size="sm" variant="outline">
                      <Sparkles className="h-3.5 w-3.5" /> Quiz
                    </Button>
                  </Link>
                  {item.status !== 'completed' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={completingId === item.id}
                      onClick={() => handleCompleteReview(item.id)}
                    >
                      {completingId === item.id ? 'Saving...' : 'Mark Complete'}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Personalized Daily / Weekly Schedule */}
      {studyPlan && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold capitalize">{studyPlan.cadence} Study Schedule</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{studyPlan.focusSummary}</p>
            </div>
            <Badge variant="indigo">
              <Clock className="h-3.5 w-3.5" /> Total: {studyPlan.totalEstimatedMinutes} mins
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {studyPlan.sessions.map((s, idx) => (
              <div
                key={idx}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <span>{s.slot}</span>
                    <span>{s.estimatedMinutes} min</span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">{s.topic}</h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{s.recommendedAction}</p>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">{s.reason}</p>
                </div>

                <Link
                  to={`/quiz?topic=${encodeURIComponent(s.practiceQuizConfig?.topic || s.topic)}&subject=${encodeURIComponent(s.practiceQuizConfig?.subject || s.subject || 'General')}`}
                  className="mt-3 inline-flex items-center text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                >
                  Launch {s.practiceQuizConfig?.difficulty || 'medium'} practice quiz →
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

