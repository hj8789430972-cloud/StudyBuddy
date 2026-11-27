import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  FileUp,
  RotateCcw,
  Sparkles,
  XCircle
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { AlertBanner, Badge, Button, Card, LoadingSkeleton, PageHeader } from '../components/UI.jsx';

export function QuizGeneratorPage() {
  const { aiStatus } = useAuth();
  const [searchParams] = useSearchParams();
  const retakeQuizId = searchParams.get('retake') ? Number(searchParams.get('retake')) : null;

  const [topic, setTopic] = useState(searchParams.get('topic') || '');
  const [subject, setSubject] = useState(searchParams.get('subject') || 'General');
  const [notesText, setNotesText] = useState('');
  const [file, setFile] = useState(null);
  const [count, setCount] = useState(5);
  const [difficulty, setDifficulty] = useState('medium');
  const [questionType, setQuestionType] = useState('multiple_choice');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  // Active quiz state
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const [feedbackMap, setFeedbackMap] = useState({});
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finalResult, setFinalResult] = useState(null);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [questionStartAt, setQuestionStartAt] = useState(Date.now());
  const [timings, setTimings] = useState({});

  useEffect(() => {
    if (!retakeQuizId) return;
    setGenerating(true);
    api
      .getQuiz(retakeQuizId)
      .then((res) => {
        setActiveQuiz(res.quiz);
        setQuestions(res.questions || []);
        setCurrentIdx(0);
        setAnswers({});
        setFeedbackMap({});
        setFinalResult(null);
        setStartedAt(Date.now());
        setQuestionStartAt(Date.now());
      })
      .catch((err) => setError(err.message || 'Could not load quiz for retake.'))
      .finally(() => setGenerating(false));
  }, [retakeQuizId]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!topic.trim()) {
      setError('Please enter a topic for your quiz.');
      return;
    }
    setError('');
    setGenerating(true);
    setFinalResult(null);

    try {
      let res;
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('topic', topic.trim());
        fd.append('subject', subject.trim() || 'General');
        fd.append('count', String(count));
        fd.append('difficulty', difficulty);
        fd.append('questionType', questionType);
        res = await api.generateQuiz(fd);
      } else {
        res = await api.generateQuiz({
          topic: topic.trim(),
          subject: subject.trim() || 'General',
          notesText,
          count: Number(count),
          difficulty,
          questionType
        });
      }

      setActiveQuiz(res.quiz);
      setQuestions(res.questions || []);
      setCurrentIdx(0);
      setAnswers({});
      setFeedbackMap({});
      setTimings({});
      setStartedAt(Date.now());
      setQuestionStartAt(Date.now());
    } catch (err) {
      setError(err.message || 'Failed to generate quiz.');
    } finally {
      setGenerating(false);
    }
  };

  const currentQuestion = questions[currentIdx];

  const handleSelectAnswer = (qId, val) => {
    if (feedbackMap[qId]) return; // Locked after instant check
    setAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  const handleInstantCheck = async () => {
    if (!currentQuestion || checking) return;
    const userAnswer = (answers[currentQuestion.id] || '').trim();
    if (!userAnswer) return;

    setChecking(true);
    setError('');
    const elapsed = Math.max(1, Math.round((Date.now() - questionStartAt) / 1000));
    setTimings((prev) => ({ ...prev, [currentQuestion.id]: elapsed }));

    try {
      const fb = await api.checkAnswer(activeQuiz.id, {
        questionId: currentQuestion.id,
        userAnswer
      });
      setFeedbackMap((prev) => ({ ...prev, [currentQuestion.id]: fb }));
    } catch (err) {
      setError(err.message || 'Could not verify answer.');
    } finally {
      setChecking(false);
    }
  };

  const handleNext = () => {
    if (currentIdx + 1 < questions.length) {
      setCurrentIdx((i) => i + 1);
      setQuestionStartAt(Date.now());
    }
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const durationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const payload = {
        durationSeconds,
        answers: questions.map((q) => ({
          questionId: q.id,
          userAnswer: answers[q.id] || '',
          responseTimeSeconds: timings[q.id] || 12
        }))
      };
      const res = await api.submitQuiz(activeQuiz.id, payload);
      setFinalResult(res);
    } catch (err) {
      setError(err.message || 'Could not submit quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setActiveQuiz(null);
    setQuestions([]);
    setFinalResult(null);
    setAnswers({});
    setFeedbackMap({});
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quiz Generator"
        subtitle="Generate custom practice quizzes from any topic, pasted notes, or PDF uploads with instant explanations."
        actions={
          <Badge variant={aiStatus.aiMode === 'claude' ? 'teal' : 'amber'}>
            {aiStatus.aiMode === 'claude' ? 'Claude Structured JSON' : 'Mock AI Quiz Engine'}
          </Badge>
        }
      />

      {error && <AlertBanner type="error">{error}</AlertBanner>}

      {generating && <LoadingSkeleton rows={3} />}

      {/* Setup Form */}
      {!generating && !activeQuiz && (
        <Card className="max-w-3xl">
          <form onSubmit={handleGenerate} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="quiz-topic" className="mb-1.5 block text-sm font-medium">
                  Topic *
                </label>
                <input
                  id="quiz-topic"
                  type="text"
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Calculus: Chain Rule, Cellular Respiration"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="quiz-subject" className="mb-1.5 block text-sm font-medium">
                  Subject
                </label>
                <input
                  id="quiz-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Mathematics, Biology, CS"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="quiz-count" className="mb-1.5 block text-sm font-medium">
                  Questions
                </label>
                <select
                  id="quiz-count"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {[3, 5, 8, 10, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} questions
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="quiz-difficulty" className="mb-1.5 block text-sm font-medium">
                  Difficulty
                </label>
                <select
                  id="quiz-difficulty"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>

              <div>
                <label htmlFor="quiz-type" className="mb-1.5 block text-sm font-medium">
                  Question Format
                </label>
                <select
                  id="quiz-type"
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="multiple_choice">Multiple Choice</option>
                  <option value="true_false">True / False</option>
                  <option value="short_answer">Short Answer</option>
                  <option value="mixed">Mixed</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="quiz-notes" className="mb-1.5 block text-sm font-medium">
                Paste Study Notes (Optional)
              </label>
              <textarea
                id="quiz-notes"
                rows={4}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder="Paste lecture notes, definitions, or reading passages here..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="quiz-file" className="mb-1.5 block text-sm font-medium">
                Or Upload PDF / Text Notes (Optional)
              </label>
              <label
                htmlFor="quiz-file"
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                <FileUp className="h-5 w-5 text-indigo-600" />
                <span>{file ? `Selected: ${file.name}` : 'Choose a .pdf, .txt, or .md file (max 5 MB)'}</span>
                <input
                  id="quiz-file"
                  type="file"
                  accept=".pdf,.txt,.md,application/pdf,text/plain"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
            </div>

            <Button type="submit" size="lg">
              <Sparkles className="h-4 w-4" /> Generate Interactive Quiz
            </Button>
          </form>
        </Card>
      )}

      {/* Interactive Quiz Runner */}
      {!generating && activeQuiz && !finalResult && currentQuestion && (
        <Card className="max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-semibold">{activeQuiz.title}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Question {currentIdx + 1} of {questions.length} · {currentQuestion.subtopic}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="indigo">{currentQuestion.question_type.replace('_', ' ')}</Badge>
              <Button variant="ghost" size="sm" onClick={handleReset}>
                Cancel
              </Button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-indigo-600 to-teal-500 transition-all"
              style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
            />
          </div>

          <p className="text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100">
            {currentQuestion.question_text}
          </p>

          {/* Answer Controls */}
          {currentQuestion.question_type === 'short_answer' ? (
            <div>
              <label htmlFor="short-answer-input" className="mb-1.5 block text-xs font-medium text-slate-500">
                Your Answer
              </label>
              <input
                id="short-answer-input"
                type="text"
                disabled={Boolean(feedbackMap[currentQuestion.id])}
                value={answers[currentQuestion.id] || ''}
                onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                placeholder="Type your concise answer..."
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          ) : (
            <div className="space-y-2.5" role="radiogroup" aria-label="Answer options">
              {(currentQuestion.options || []).map((opt) => {
                const selected = answers[currentQuestion.id] === opt;
                const fb = feedbackMap[currentQuestion.id];
                const isRightOption = fb && fb.correctAnswer === opt;
                const isWrongSelected = fb && selected && !fb.isCorrect;

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={Boolean(fb)}
                    onClick={() => handleSelectAnswer(currentQuestion.id, opt)}
                    className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition ${
                      isRightOption
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : isWrongSelected
                          ? 'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                          : selected
                            ? 'border-indigo-600 bg-indigo-50/80 text-indigo-900 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200'
                            : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span>{opt}</span>
                    {isRightOption && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                    {isWrongSelected && <XCircle className="h-4 w-4 text-rose-600" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Instant Feedback Box */}
          {feedbackMap[currentQuestion.id] && (
            <AlertBanner
              type={feedbackMap[currentQuestion.id].isCorrect ? 'success' : 'error'}
              title={
                feedbackMap[currentQuestion.id].isCorrect
                  ? 'Correct!'
                  : `Not quite — Correct answer: ${feedbackMap[currentQuestion.id].correctAnswer}`
              }
            >
              {feedbackMap[currentQuestion.id].explanation}
            </AlertBanner>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {!feedbackMap[currentQuestion.id] ? (
              <Button
                type="button"
                variant="secondary"
                disabled={!answers[currentQuestion.id]?.trim() || checking}
                onClick={handleInstantCheck}
              >
                {checking ? 'Checking...' : 'Check Answer'}
              </Button>
            ) : (
              <span className="text-xs text-slate-500">Answer recorded</span>
            )}

            {currentIdx + 1 < questions.length ? (
              <Button type="button" onClick={handleNext}>
                Next Question <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                disabled={submitting || questions.some((q) => !answers[q.id]?.trim())}
                onClick={handleSubmitQuiz}
              >
                {submitting ? 'Saving Results...' : 'Finish & Save Score'}
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Final Score Screen */}
      {finalResult && (
        <Card className="max-w-3xl space-y-6">
          <div className="flex flex-col items-center border-b border-slate-200 pb-6 text-center dark:border-slate-800">
            <div className="mb-3 rounded-2xl bg-indigo-50 p-3 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Award className="h-8 w-8" />
            </div>
            <h2 className="text-2xl font-bold">Score: {finalResult.scorePercent}%</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {finalResult.correctCount} out of {finalResult.totalQuestions} correct · Updated BKT Mastery:{' '}
              <strong>{Math.round(finalResult.updatedBktMastery * 100)}%</strong>
            </p>
            <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">
              Next spaced repetition review scheduled for{' '}
              {new Date(finalResult.nextReview.nextReviewAt).toLocaleDateString()} ({finalResult.nextReview.intervalDays} day(s))
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Question Review</h3>
            {finalResult.breakdown.map((item, i) => (
              <div
                key={item.questionId}
                className={`rounded-xl border p-4 text-sm ${
                  item.isCorrect
                    ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                    : 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">
                    {i + 1}. {item.questionText}
                  </p>
                  <Badge variant={item.isCorrect ? 'emerald' : 'rose'}>
                    {item.isCorrect ? 'Correct' : 'Incorrect'}
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                  Your answer: <span className="font-semibold">{item.userAnswer || '(blank)'}</span> · Correct:{' '}
                  <span className="font-semibold">{item.correctAnswer}</span>
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.explanation}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button onClick={handleReset}>
              <RotateCcw className="h-4 w-4" /> Create Another Quiz
            </Button>
            <Link to="/study-plan">
              <Button variant="outline">View Updated Study Plan</Button>
            </Link>
            <Link to="/history">
              <Button variant="ghost">Go to Quiz History</Button>
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}

