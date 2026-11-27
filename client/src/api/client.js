const TOKEN_KEY = 'studybuddy_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/health'),

  // Auth
  register: (body) => request('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  demoLogin: () => request('/auth/demo', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateSettings: (body) => request('/auth/settings', { method: 'PATCH', body: JSON.stringify(body) }),

  // Dashboard
  getDashboard: () => request('/dashboard'),

  // Chat
  getConversations: () => request('/chat/conversations'),
  getConversation: (id) => request(`/chat/conversations/${id}`),
  deleteConversation: (id) => request(`/chat/conversations/${id}`, { method: 'DELETE' }),
  askQuestion: (body) => request('/chat/ask', { method: 'POST', body: JSON.stringify(body) }),
  chatQuickAction: (body) => request('/chat/quick-action', { method: 'POST', body: JSON.stringify(body) }),

  // Documents / RAG KB
  getDocuments: () => request('/documents'),
  addTextNote: (body) => request('/documents/text', { method: 'POST', body: JSON.stringify(body) }),
  uploadDocument: (formData) => request('/documents/upload', { method: 'POST', body: formData }),
  deleteDocument: (id) => request(`/documents/${id}`, { method: 'DELETE' }),
  searchDocuments: (query) => request('/documents/search', { method: 'POST', body: JSON.stringify({ query }) }),

  // Quizzes
  generateQuiz: (payload) =>
    payload instanceof FormData
      ? request('/quizzes/generate', { method: 'POST', body: payload })
      : request('/quizzes/generate', { method: 'POST', body: JSON.stringify(payload) }),
  getQuizzes: () => request('/quizzes'),
  getQuiz: (id) => request(`/quizzes/${id}`),
  checkAnswer: (quizId, body) => request(`/quizzes/${quizId}/check`, { method: 'POST', body: JSON.stringify(body) }),
  submitQuiz: (quizId, body) => request(`/quizzes/${quizId}/submit`, { method: 'POST', body: JSON.stringify(body) }),
  getAttemptHistory: () => request('/quizzes/attempts/history'),
  getAttemptDetail: (attemptId) => request(`/quizzes/attempts/${attemptId}`),

  // Recommendations & Spaced Repetition
  getRecommendations: () => request('/recommendations'),
  generateStudyPlan: (cadence) =>
    request('/recommendations/study-plan', { method: 'POST', body: JSON.stringify({ cadence }) }),
  completeReview: (scheduleId, confidenceScore = 0.85) =>
    request(`/recommendations/reviews/${scheduleId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ confidenceScore })
    })
};

