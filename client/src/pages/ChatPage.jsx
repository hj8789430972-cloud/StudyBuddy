import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Lightbulb,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { AlertBanner, Badge, Button, Card, EmptyState, LoadingSkeleton, PageHeader } from '../components/UI.jsx';
import { MathMarkdown } from '../components/MathMarkdown.jsx';

const LEVELS = [
  { id: 'simple', label: 'Simple' },
  { id: 'standard', label: 'Standard' },
  { id: 'advanced', label: 'Advanced' }
];

export function ChatPage() {
  const { user, aiStatus } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConvId = searchParams.get('c') ? Number(searchParams.get('c')) : null;

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(initialConvId);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [subject, setSubject] = useState('');
  const [level, setLevel] = useState(user?.preferred_level || 'standard');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingConv, setLoadingConv] = useState(false);
  const [sending, setSending] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [error, setError] = useState('');

  const bottomRef = useRef(null);

  const loadConversations = async () => {
    try {
      const res = await api.getConversations();
      setConversations(res.conversations || []);
    } catch (err) {
      setError(err.message || 'Failed to load chat history.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingConv(true);
    setError('');
    api
      .getConversation(activeConvId)
      .then((res) => {
        if (!active) return;
        setMessages(res.messages || []);
        if (res.conversation?.explanation_level) {
          setLevel(res.conversation.explanation_level);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load conversation.');
      })
      .finally(() => {
        if (active) setLoadingConv(false);
      });
    return () => {
      active = false;
    };
  }, [activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setSearchParams({});
    setError('');
  };

  const handleSelectConv = (id) => {
    setActiveConvId(id);
    setSearchParams({ c: String(id) });
  };

  const handleDeleteConv = async (id, e) => {
    e.stopPropagation();
    try {
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        handleNewChat();
      }
    } catch (err) {
      setError(err.message || 'Failed to delete conversation.');
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || sending) return;

    setError('');
    setSending(true);

    try {
      const res = await api.askQuestion({
        conversationId: activeConvId,
        question: trimmed,
        explanationLevel: level,
        subject: subject.trim() || undefined
      });
      setQuestion('');
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (!activeConvId && res.conversation?.id) {
        setActiveConvId(res.conversation.id);
        setSearchParams({ c: String(res.conversation.id) });
      }
      loadConversations();
    } catch (err) {
      setError(err.message || 'Could not send question.');
    } finally {
      setSending(false);
    }
  };

  const handleQuickAction = async (messageId, actionType) => {
    if (actionLoadingId || sending) return;
    setError('');
    setActionLoadingId(`${messageId}-${actionType}`);
    try {
      const res = await api.chatQuickAction({
        messageId,
        actionType,
        explanationLevel: level
      });
      setMessages((prev) => [...prev, res.message]);
    } catch (err) {
      setError(err.message || 'Quick action failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Ask Anything (Q&A)"
        subtitle="Step-by-step explanations with conversation memory, LaTeX math, code blocks, and note citations."
        actions={
          <Badge variant={aiStatus.aiMode === 'claude' ? 'teal' : 'amber'}>
            {aiStatus.aiMode === 'claude' ? 'Claude API Active' : 'Mock AI Mode (RAG Enabled)'}
          </Badge>
        }
      />

      {error && <AlertBanner type="error">{error}</AlertBanner>}

      <div className="grid gap-5 lg:grid-cols-4">
        {/* Conversation History Sidebar */}
        <Card className="flex flex-col gap-3 lg:col-span-1 lg:max-h-[74vh]">
          <Button onClick={handleNewChat} className="w-full">
            <MessageSquarePlus className="h-4 w-4" /> New Study Chat
          </Button>

          <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
            <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Recent Chats</p>
            {loadingList ? (
              <LoadingSkeleton rows={2} />
            ) : !conversations.length ? (
              <p className="px-1 py-4 text-xs text-slate-500 dark:text-slate-400">
                No saved conversations yet. Ask your first question!
              </p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  onClick={() => handleSelectConv(c.id)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSelectConv(c.id)}
                  role="button"
                  tabIndex={0}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                    activeConvId === c.id
                      ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate">{c.title}</p>
                    <p className="truncate text-[11px] text-slate-400">{c.subject}</p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteConv(c.id, e)}
                    className="rounded p-1 text-slate-400 opacity-0 hover:bg-rose-100 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-rose-950"
                    aria-label={`Delete conversation ${c.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Main Chat Area */}
        <Card className="flex min-h-[68vh] flex-col justify-between p-0 lg:col-span-3 lg:max-h-[74vh]">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2" role="group" aria-label="Explanation level">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Level:</span>
              {LEVELS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setLevel(lvl.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    level === lvl.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Optional subject (e.g. Calculus)"
              aria-label="Optional subject"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs sm:w-52 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {loadingConv ? (
              <LoadingSkeleton rows={3} />
            ) : !messages.length ? (
              <EmptyState
                icon={BookOpen}
                title="Ask any study question"
                description="Try asking about the Chain Rule, Binary Search time complexity, Bayes' Theorem, or anything from your uploaded notes."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      'Explain the Chain Rule in calculus with an example',
                      'Why is binary search O(log n)?',
                      'How does Bayes theorem update prior beliefs?'
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => setQuestion(sample)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                }
              />
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white'
                        : 'w-full border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge variant="indigo">{msg.explanation_level}</Badge>
                          <Badge variant={msg.ai_mode === 'claude' ? 'teal' : 'amber'}>
                            {msg.ai_mode === 'claude' ? 'Claude API' : 'Mock AI Mode'}
                          </Badge>
                          {msg.insufficientEvidence && (
                            <Badge variant="rose">
                              <AlertTriangle className="h-3 w-3" /> Low KB Evidence
                            </Badge>
                          )}
                        </div>

                        <MathMarkdown content={msg.content} />

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                              <FileText className="h-3.5 w-3.5 text-teal-600" />
                              Retrieved Sources ({msg.citations.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {msg.citations.map((cit, i) => (
                                <span
                                  key={i}
                                  title={cit.excerpt}
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  [{i + 1}] {cit.title} ({cit.score})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Quick-action buttons */}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={Boolean(actionLoadingId) || sending}
                            onClick={() => handleQuickAction(msg.id, 'explain_differently')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <RefreshCw className="h-3 w-3 text-indigo-600" />
                            {actionLoadingId === `${msg.id}-explain_differently` ? 'Thinking...' : 'Explain differently'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(actionLoadingId) || sending}
                            onClick={() => handleQuickAction(msg.id, 'example')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Lightbulb className="h-3 w-3 text-teal-600" />
                            {actionLoadingId === `${msg.id}-example` ? 'Thinking...' : 'Give an example'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(actionLoadingId) || sending}
                            onClick={() => handleQuickAction(msg.id, 'summarize')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Sparkles className="h-3 w-3 text-amber-500" />
                            {actionLoadingId === `${msg.id}-summarize` ? 'Summarizing...' : 'Summarize'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="h-2 w-2 animate-ping rounded-full bg-indigo-500" />
                Searching your notes and drafting a {level} explanation...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input composer */}
          <form onSubmit={handleAsk} className="border-t border-slate-200 p-3 sm:p-4 dark:border-slate-800">
            <div className="flex gap-2">
              <label htmlFor="chat-question-input" className="sr-only">
                Ask a study question
              </label>
              <input
                id="chat-question-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a follow-up or a new question..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <Button type="submit" disabled={!question.trim() || sending}>
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

