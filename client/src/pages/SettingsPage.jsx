import { useEffect, useRef, useState } from 'react';
import { FileText, FileUp, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { AlertBanner, Badge, Button, Card, EmptyState, LoadingSkeleton, PageHeader } from '../components/UI.jsx';

export function SettingsPage() {
  const { user, aiStatus, updateUserSettings } = useAuth();
  const { theme, setTheme } = useTheme();

  const [name, setName] = useState(user?.name || '');
  const [preferredLevel, setPreferredLevel] = useState(user?.preferred_level || 'standard');
  const [dailyGoal, setDailyGoal] = useState(user?.daily_goal_minutes || 30);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileError, setProfileError] = useState('');

  // Knowledge Base Documents
  const [docs, setDocs] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsLoadError, setDocsLoadError] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubject, setNoteSubject] = useState('General');
  const [noteTopic, setNoteTopic] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [docError, setDocError] = useState('');
  const [docMsg, setDocMsg] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setPreferredLevel(user.preferred_level || 'standard');
    setDailyGoal(user.daily_goal_minutes || 30);
  }, [user]);

  const loadDocs = async () => {
    setLoadingDocs(true);
    setDocsLoadError('');
    try {
      const res = await api.getDocuments();
      setDocs(res.documents || []);
    } catch (err) {
      setDocsLoadError(err.message || 'Failed to load knowledge base.');
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileError('');

    const trimmedName = name.trim();
    const goalNum = Number(dailyGoal);
    if (trimmedName.length < 2) {
      setProfileError('Display name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(goalNum) || goalNum < 10 || goalNum > 240) {
      setProfileError('Daily study goal must be between 10 and 240 minutes.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateUserSettings({
        name: trimmedName,
        preferred_level: preferredLevel,
        theme,
        daily_goal_minutes: Math.round(goalNum)
      });
      setProfileMsg('Profile and study preferences saved.');
    } catch (err) {
      setProfileError(err.message || 'Failed to save settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const clearSelectedFile = () => {
    setUploadFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    setDocError('');
    setDocMsg('');

    const trimmedTitle = noteTitle.trim();
    const trimmedSubject = noteSubject.trim() || 'General';
    const trimmedTopic = noteTopic.trim();
    const trimmedContent = noteContent.trim();

    if (!uploadFile) {
      if (trimmedTitle.length < 2) {
        setDocError('Document title must be at least 2 characters.');
        return;
      }
      if (trimmedSubject.length < 2) {
        setDocError('Subject must be at least 2 characters.');
        return;
      }
      if (trimmedContent.length < 30) {
        setDocError('Notes content must be at least 30 characters.');
        return;
      }
    }

    setUploading(true);
    try {
      if (uploadFile) {
        const fd = new FormData();
        fd.append('file', uploadFile);
        fd.append('title', trimmedTitle || uploadFile.name);
        fd.append('subject', trimmedSubject);
        fd.append('topic', trimmedTopic || trimmedTitle || 'General');
        const res = await api.uploadDocument(fd);
        setDocMsg(`Indexed "${res.title}" into ${res.chunkCount} searchable RAG chunk(s).`);
        clearSelectedFile();
      } else {
        const res = await api.addTextNote({
          title: trimmedTitle,
          subject: trimmedSubject,
          topic: trimmedTopic.length >= 2 ? trimmedTopic : trimmedTitle,
          content: trimmedContent
        });
        setDocMsg(`Indexed "${res.title}" into ${res.chunkCount} searchable RAG chunk(s).`);
        setNoteContent('');
      }
      setNoteTitle('');
      setNoteTopic('');
      await loadDocs();
    } catch (err) {
      setDocError(err.message || 'Could not index document.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDoc = async (id) => {
    setDeletingId(id);
    setDocError('');
    try {
      await api.deleteDocument(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setDocError(err.message || 'Could not delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Knowledge Base"
        subtitle="Customize your learning defaults, theme, and upload lecture notes or PDFs for RAG citations."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Profile & Study Preferences */}
        <Card>
          <h2 className="mb-4 text-base font-semibold">Profile & Study Preferences</h2>
          {profileError && (
            <AlertBanner type="error" className="mb-4">
              {profileError}
            </AlertBanner>
          )}
          {profileMsg && (
            <AlertBanner type="success" className="mb-4">
              {profileMsg}
            </AlertBanner>
          )}
          <form onSubmit={handleSaveProfile} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pref-name" className="mb-1 block text-sm font-medium">
                  Display Name
                </label>
                <input
                  id="pref-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="pref-email" className="mb-1 block text-sm font-medium">
                  Email Address
                </label>
                <input
                  id="pref-email"
                  type="email"
                  value={user?.email || ''}
                  readOnly
                  disabled
                  className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pref-level" className="mb-1 block text-sm font-medium">
                  Default Explanation Level
                </label>
                <select
                  id="pref-level"
                  value={preferredLevel}
                  onChange={(e) => setPreferredLevel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="simple">Simple</option>
                  <option value="standard">Standard</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-goal" className="mb-1 block text-sm font-medium">
                  Daily Goal (minutes)
                </label>
                <input
                  id="pref-goal"
                  type="number"
                  min={10}
                  max={240}
                  value={dailyGoal}
                  onChange={(e) => setDailyGoal(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-medium">Appearance</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={theme === 'light'}
                  variant={theme === 'light' ? 'primary' : 'outline'}
                  onClick={() => setTheme('light')}
                >
                  Light Mode
                </Button>
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={theme === 'dark'}
                  variant={theme === 'dark' ? 'primary' : 'outline'}
                  onClick={() => setTheme('dark')}
                >
                  Dark Mode
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center justify-between">
                <span className="font-medium">AI Engine Status</span>
                <Badge variant={aiStatus.aiMode === 'claude' ? 'teal' : 'amber'}>
                  {aiStatus.aiMode === 'claude' ? `Claude (${aiStatus.model})` : 'Mock AI Mode'}
                </Badge>
              </div>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Set <code className="font-mono">ANTHROPIC_API_KEY</code> in <code className="font-mono">.env</code> on the server to switch from Mock AI Mode to live Claude API responses.
              </p>
            </div>

            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Preferences'}
            </Button>
          </form>
        </Card>

        {/* Upload Notes / PDF to RAG Knowledge Base */}
        <Card>
          <h2 className="mb-4 text-base font-semibold">Upload Notes to Knowledge Base (RAG)</h2>
          {docError && <AlertBanner type="error" className="mb-3">{docError}</AlertBanner>}
          {docMsg && <AlertBanner type="success" className="mb-3">{docMsg}</AlertBanner>}

          <form onSubmit={handleAddNote} noValidate className="space-y-3.5">
            <div>
              <label htmlFor="kb-title" className="mb-1 block text-sm font-medium">
                Document Title {!uploadFile && '*'}
              </label>
              <input
                id="kb-title"
                type="text"
                required={!uploadFile}
                minLength={2}
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="e.g. Organic Chemistry Week 3 Lecture"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="kb-subject" className="mb-1 block text-sm font-medium">
                  Subject
                </label>
                <input
                  id="kb-subject"
                  type="text"
                  value={noteSubject}
                  onChange={(e) => setNoteSubject(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="kb-topic" className="mb-1 block text-sm font-medium">
                  Topic
                </label>
                <input
                  id="kb-topic"
                  type="text"
                  value={noteTopic}
                  onChange={(e) => setNoteTopic(e.target.value)}
                  placeholder="e.g. Stereochemistry"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="kb-file" className="mb-1 block text-sm font-medium">
                Upload PDF / TXT / MD File
              </label>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="kb-file"
                  className="flex flex-1 cursor-pointer items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                >
                  <FileUp className="h-4 w-4 shrink-0 text-indigo-600" />
                  <span className="truncate">
                    {uploadFile ? uploadFile.name : 'Select PDF or text notes (optional if pasting below)'}
                  </span>
                  <input
                    ref={fileInputRef}
                    id="kb-file"
                    type="file"
                    accept=".pdf,.txt,.md,application/pdf,text/plain"
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                </label>
                {uploadFile && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={clearSelectedFile}
                    aria-label="Clear selected file"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>

            {!uploadFile && (
              <div>
                <label htmlFor="kb-content" className="mb-1 block text-sm font-medium">
                  Or Paste Notes Content
                </label>
                <textarea
                  id="kb-content"
                  rows={4}
                  required={!uploadFile}
                  minLength={30}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Paste syllabus, textbook summary, or class notes (min 30 chars)..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}

            <Button type="submit" disabled={uploading}>
              <Plus className="h-4 w-4" />
              {uploading ? 'Indexing Chunks...' : 'Index into Knowledge Base'}
            </Button>
          </form>
        </Card>
      </div>

      {/* Indexed Knowledge Base Table */}
      <Card>
        <h2 className="mb-4 text-base font-semibold">Indexed Study Materials ({docs.length})</h2>
        {loadingDocs ? (
          <LoadingSkeleton rows={2} />
        ) : docsLoadError ? (
          <div className="space-y-3">
            <AlertBanner type="error" title="Could not load knowledge base">
              {docsLoadError}
            </AlertBanner>
            <Button size="sm" variant="outline" onClick={loadDocs}>
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </div>
        ) : !docs.length ? (
          <EmptyState
            icon={FileText}
            title="No study materials indexed"
            description="Upload a PDF, TXT, or Markdown file or paste lecture notes above to enable source-cited answers."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {docs.map((doc) => (
              <div key={doc.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    <span className="text-sm font-medium">{doc.title}</span>
                    <Badge variant={doc.user_id ? 'teal' : 'indigo'}>
                      {doc.user_id ? 'Your Notes' : 'Curated KB'}
                    </Badge>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{doc.chunk_count} chunks</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                    {doc.subject} · {doc.topic} · License: {doc.license}
                  </p>
                </div>
                {doc.user_id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={deletingId === doc.id}
                    onClick={() => handleDeleteDoc(doc.id)}
                    aria-label={`Delete ${doc.title}`}
                  >
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

