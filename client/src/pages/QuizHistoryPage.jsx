import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, History, RefreshCw, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { api } from '../api/client.js';
import { AlertBanner, Badge, Button, Card, EmptyState, LoadingSkeleton, PageHeader } from '../components/UI.jsx';
import { MathMarkdown } from '../components/MathMarkdown.jsx';

export function QuizHistoryPage() {
  const [searchParams] = useSearchParams();
  const initialAttemptId = searchParams.get('attempt') ? Number(searchParams.get('attempt')) : null;
  const initialQuizId = searchParams.get('quiz') ? Number(searchParams.get('quiz')) : null;

  const [attempts, setAttempts] = useState([]);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [wrongOnly, setWrongOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const detailReqRef = useRef(0);

  const loadDetail = useCallback(async (attemptId) => {
    const reqId = ++detailReqRef.current;
    setDetailLoading(true);
    setError('');
    try {
      const res = await api.getAttemptDetail(attemptId);
      if (detailReqRef.current === reqId) {
        setSelectedDetail(res);
      }
    } catch (err) {
      if (detailReqRef.current === reqId) {
        setError(err.message || 'Failed to load attempt breakdown.');
      }
    } finally {
      if (detailReqRef.current === reqId) {
        setDetailLoading(false);
      }
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAttemptHistory();
      const list = res.attempts || [];
      setAttempts(list);
      const matched =
        (initialAttemptId && list.find((a) => a.id === initialAttemptId)) ||
        (initialQuizId && list.find((a) => a.quiz_id === initialQuizId)) ||
        list[0];
      if (matched?.id) {
        loadDetail(matched.id);
      }
    } catch (err) {
      setError(err.message || 'Failed to load quiz history.');
    } finally {
      setLoading(false);
    }
  }, [initialAttemptId, initialQuizId, loadDetail]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  if (loading) {
    return (
      <div>
        <PageHeader title="Quiz History" subtitle="Loading your completed quizzes..." />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  const wrongCount = selectedDetail ? selectedDetail.items.filter((i) => !i.is_correct).length : 0;
  const displayedItems = selectedDetail
    ? wrongOnly
      ? selectedDetail.items.filter((i) => !i.is_correct)
      : selectedDetail.items
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quiz History & Mistake Review"
        subtitle="Inspect past scores, review wrong answers with explanations, and retake any quiz."
        actions={
          <Link to="/quiz">
            <Button>
              <Sparkles className="h-4 w-4" /> Generate New Quiz
            </Button>
          </Link>
        }
      />

      {error && !attempts.length ? (
        <div className="space-y-4">
          <AlertBanner type="error" title="Could not load quiz history">
            {error}
          </AlertBanner>
          <Button onClick={loadHistory}>
            <RefreshCw className="h-4 w-4" /> Retry
          </Button>
        </div>
      ) : (
        <>
          {error && <AlertBanner type="error">{error}</AlertBanner>}

          {!attempts.length ? (
            <EmptyState
              icon={History}
              title="No completed quizzes yet"
              description="Generate and finish a practice quiz to save your scores and review explanations here."
              action={
                <Link to="/quiz">
                  <Button>Take Your First Quiz</Button>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-5">
          {/* Attempts list */}
          <div className="space-y-3 lg:col-span-2">
            {attempts.map((a) => {
              const active = selectedDetail?.attempt?.id === a.id;
              return (
                <Card
                  key={a.id}
                  onClick={() => loadDetail(a.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      loadDetail(a.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`cursor-pointer transition ${
                    active ? 'border-indigo-500 ring-1 ring-indigo-500' : 'hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">{a.title}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {a.subject} · {a.topic} · {new Date(a.completed_at).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge variant={a.score_percent >= 80 ? 'emerald' : a.score_percent >= 60 ? 'amber' : 'rose'}>
                      {a.score_percent}%
                    </Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {a.correct_count}/{a.total_questions} correct · {a.difficulty}
                    </span>
                    <div className="flex items-center gap-2">
                      {a.is_synthetic && <Badge variant="amber">Demo Seed</Badge>}
                      <Link
                        to={`/quiz?retake=${a.quiz_id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <RotateCcw className="h-3 w-3" /> Retake
                      </Link>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Selected Attempt Review */}
          <Card className="lg:col-span-3">
            {detailLoading ? (
              <LoadingSkeleton rows={3} />
            ) : !selectedDetail ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Select a quiz attempt on the left to review answers.</p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-semibold">{selectedDetail.attempt.title}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedDetail.attempt.topic} · Score: {selectedDetail.attempt.score_percent}% (
                      {selectedDetail.attempt.correct_count}/{selectedDetail.attempt.total_questions}) ·{' '}
                      {new Date(selectedDetail.attempt.completed_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={wrongOnly ? 'primary' : 'outline'}
                      onClick={() => setWrongOnly((w) => !w)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {wrongOnly ? `Showing Wrong Only (${wrongCount})` : `Review Wrong Answers (${wrongCount})`}
                    </Button>
                    <Link to={`/quiz?retake=${selectedDetail.attempt.quiz_id}`}>
                      <Button size="sm" variant="secondary">
                        <RotateCcw className="h-3.5 w-3.5" /> Retake
                      </Button>
                    </Link>
                  </div>
                </div>

                {!selectedDetail.items.length ? (
                  <AlertBanner type="info" title="No question responses recorded">
                    This quiz attempt does not have individual question items saved.
                  </AlertBanner>
                ) : !displayedItems.length ? (
                  <AlertBanner type="success" title="No wrong answers in this attempt!">
                    You answered every question correctly on this quiz.
                  </AlertBanner>
                ) : (
                  <div className="space-y-3">
                    {displayedItems.map((item) => (
                      <div
                        key={item.question_id}
                        className={`rounded-xl border p-4 text-sm ${
                          item.is_correct
                            ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                            : 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium">
                            Q{item.question_index + 1}. {item.question_text}
                          </p>
                          {item.is_correct ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                          )}
                        </div>
                        <p className="mt-2 text-xs">
                          Your answer:{' '}
                          <span className="font-semibold">{item.user_answer || '(blank)'}</span> · Correct answer:{' '}
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {item.correct_answer}
                          </span>
                        </p>
                        {item.explanation && (
                          <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                            <MathMarkdown content={item.explanation} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
        </>
      )}
    </div>
  );
}

