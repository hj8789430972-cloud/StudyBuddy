import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';

let anthropicClient = null;

function getAnthropicClient() {
  if (!config.anthropicApiKey) {
    throw new Error('Claude AI service is not configured on this server.');
  }
  if (!anthropicClient) {
    anthropicClient = new Anthropic({
      apiKey: config.anthropicApiKey,
      timeout: 35_000,
      maxRetries: 2
    });
  }
  return anthropicClient;
}

function sanitizeAnthropicError(err) {
  const status = err?.status || err?.statusCode;
  const rawMsg = String(err?.message || '').toLowerCase();

  if (status === 401 || status === 403 || rawMsg.includes('api key') || rawMsg.includes('authentication')) {
    return 'Claude API authentication failed. Please check the server AI configuration.';
  }
  if (status === 429 || rawMsg.includes('rate limit')) {
    return 'Claude AI is temporarily rate-limited. Please wait a moment and try again.';
  }
  if (status === 402 || rawMsg.includes('credit') || rawMsg.includes('billing')) {
    return 'Claude API account has insufficient credits. Falling back to local Mock AI Mode.';
  }
  if (err?.name === 'AbortError' || rawMsg.includes('timeout')) {
    return 'Claude AI request timed out. Falling back to local Mock AI Mode.';
  }
  return 'Claude AI is temporarily unavailable. Falling back to local Mock AI Mode.';
}

async function callAnthropic({ system, messages, maxTokens = 1400, temperature = 0.4 }) {
  const client = getAnthropicClient();
  try {
    const response = await client.messages.create({
      model: config.claudeModel,
      max_tokens: maxTokens,
      temperature,
      system,
      messages
    });

    const text = (response.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    if (!text) {
      throw new Error('Empty response received from Claude');
    }
    return text;
  } catch (err) {
    throw new Error(sanitizeAnthropicError(err));
  }
}

function isAmbiguousQuery(question) {
  const q = String(question || '').trim().toLowerCase();
  if (q.length < 10) return true;
  const vaguePatterns = [
    /^(explain|help|teach|what is|how does|tell me about)\s+(it|this|that|chapter \d+|topic|more)\??$/,
    /^(help me|i don'?t understand|confused|what\?+)$/
  ];
  return vaguePatterns.some((re) => re.test(q));
}

function buildLevelInstruction(level) {
  if (level === 'simple') {
    return 'Explain at a Simple level: use intuitive everyday analogies, short sentences, avoid unnecessary jargon, and walk through one small step at a time.';
  }
  if (level === 'advanced') {
    return 'Explain at an Advanced level: use rigorous formal notation (LaTeX where helpful), edge cases, underlying proofs/mechanisms, and deeper conceptual connections.';
  }
  return 'Explain at a Standard level: clear step-by-step reasoning, balanced technical terms with definitions, and concise examples.';
}

function formatRagContext(citations) {
  if (!citations || !citations.length) {
    return 'No matching passages were found in the student notes or curated knowledge base.';
  }
  return citations
    .map(
      (c, i) =>
        `[${i + 1}] Title: "${c.title}" (${c.subject} / ${c.topic}, Source: ${c.sourceReference}, Score: ${c.score})\n${c.excerpt}`
    )
    .join('\n\n');
}

function cleanKbExcerpt(text) {
  return String(text || '')
    .replace(/^\[[^\]]+\]\s*Q:\s*/gm, '**Question:** ')
    .replace(/\nAnswer:\s*/g, '\n**Answer:** ')
    .replace(/\nExplanation:\s*/g, '\n**Explanation:** ')
    .trim();
}

function buildTopicExample(question, topicHint, level) {
  const qCombined = `${question} ${topicHint}`.toLowerCase();

  if (/dbms|normalization|1nf|2nf|3nf|bcnf|database/i.test(qCombined)) {
    return `### DBMS Normalization Example (*Mock AI Mode · ${level}*)\n\nSuppose we have an unnormalized table \`StudentCourses(StudentID, StudentName, CourseList)\` where \`CourseList\` stores \`"CS101, MATH201"\`:\n\n1. **1NF (Atomic Values):** Split repeating groups so each cell holds one value:\n   - \`(1, "Alex", "CS101")\`, \`(1, "Alex", "MATH201")\`\n2. **2NF (No Partial Dependency):** Composite key is \`(StudentID, CourseID)\`. \`StudentName\` depends only on \`StudentID\`, so move it to \`Students(StudentID, StudentName)\` and keep \`Enrollments(StudentID, CourseID)\`.\n3. **3NF (No Transitive Dependency):** If \`Students\` has \`DeptID -> DeptName\`, move \`Departments(DeptID, DeptName)\` into its own table so non-key attributes depend *only* on the primary key.`;
  }

  if (/binary search|c\+\+|cpp/i.test(qCombined) && /c\+\+|cpp|program|code|binary search/i.test(qCombined)) {
    return `### Binary Search in C++ (*Mock AI Mode · ${level}*)\n\n\`\`\`cpp\n#include <iostream>\n#include <vector>\nusing namespace std;\n\nint binarySearch(const vector<int>& arr, int target) {\n    int left = 0, right = static_cast<int>(arr.size()) - 1;\n    while (left <= right) {\n        int mid = left + (right - left) / 2; // prevents overflow\n        if (arr[mid] == target) return mid;\n        if (arr[mid] < target) left = mid + 1;\n        else right = mid - 1;\n    }\n    return -1;\n}\n\nint main() {\n    vector<int> nums = {2, 5, 8, 12, 16, 23, 38};\n    cout << "Index of 16: " << binarySearch(nums, 16) << endl; // Outputs 4\n    return 0;\n}\n\`\`\`\n\n- **Precondition:** Input array must be sorted.\n- **Complexity:** Time $O(\\log n)$, auxiliary space $O(1)$.`;
  }

  if (/newton|second law|f\s*=\s*ma|force|acceleration/i.test(qCombined)) {
    return `### Newton's Second Law Example (*Mock AI Mode · ${level}*)\n\nNewton's Second Law states $\\vec{F}_{\\text{net}} = m\\vec{a}$.\n\n**Worked Example:** A $4\\text{ kg}$ block rests on a frictionless surface and is pulled by a net horizontal force of $12\\text{ N}$.\n1. **Identify knowns:** $m = 4\\text{ kg}$, $F_{\\text{net}} = 12\\text{ N}$.\n2. **Solve for acceleration:**\n   $$a = \\frac{F_{\\text{net}}}{m} = \\frac{12\\text{ N}}{4\\text{ kg}} = 3\\text{ m/s}^2$$\n3. **Interpretation:** Doubling the net force doubles $a$; doubling the mass halves $a$.`;
  }

  if (/photosynthesis|chloroplast|calvin|chlorophyll/i.test(qCombined)) {
    return `### Photosynthesis Worked Overview (*Mock AI Mode · ${level}*)\n\n$$6\\text{CO}_2 + 6\\text{H}_2\\text{O} + \\text{light energy} \\longrightarrow \\text{C}_6\\text{H}_{12}\\text{O}_6 + 6\\text{O}_2$$\n\n1. **Light-Dependent Reactions (Thylakoid Membrane):** Chlorophyll absorbs photons, splits $\\text{H}_2\\text{O}$ (releasing $\\text{O}_2$), and produces $\\text{ATP}$ and $\\text{NADPH}$.\n2. **Calvin Cycle (Stroma):** Uses $\\text{ATP}$ and $\\text{NADPH}$ to fix $\\text{CO}_2$ via RuBisCO into G3P, which forms glucose ($\\text{C}_6\\text{H}_{12}\\text{O}_6$).`;
  }

  if (/probability|bayes|coin|dice|sample space/i.test(qCombined)) {
    return `### Probability Worked Example (*Mock AI Mode · ${level}*)\n\nFor equally likely outcomes, $P(E) = \\frac{|E|}{|S|}$.\n\n**Example:** What is the probability of rolling an even number on a fair 6-sided die?\n1. **Sample space:** $S = \\{1, 2, 3, 4, 5, 6\\}$, so $|S| = 6$.\n2. **Favorable event:** $E = \\{2, 4, 6\\}$, so $|E| = 3$.\n3. **Compute probability:**\n   $$P(E) = \\frac{3}{6} = \\frac{1}{2} = 0.50\\ (50\\%)$$`;
  }

  if (/derivative|calculus|chain rule|limit|integral/i.test(qCombined)) {
    return `### Worked Calculus Example (*Mock AI Mode · ${level}*)\n\nDifferentiate $f(x) = (3x^2 + 1)^4$ using the chain rule $\\frac{d}{dx}[g(h(x))] = g'(h(x)) \\cdot h'(x)$:\n\n1. **Outer & inner functions:** $g(u) = u^4 \\implies g'(u) = 4u^3$, $h(x) = 3x^2 + 1 \\implies h'(x) = 6x$.\n2. **Apply the chain rule:**\n   $$f'(x) = 4(3x^2 + 1)^3 \\cdot 6x = 24x(3x^2 + 1)^3$$`;
  }

  return null;
}

function buildMockAnswer({
  question,
  level,
  actionType,
  citations,
  insufficientEvidence,
  previousAssistantMessage
}) {
  const levelLabel = level.charAt(0).toUpperCase() + level.slice(1);
  const citationNote = citations.length
    ? `\n\n**Sources Referenced:**\n${citations
        .map((c, idx) => `- **[${idx + 1}] ${c.title}** (*${c.subject} · ${c.topic}*, relevance \`${c.score}\`)`)
        .join('\n')}`
    : '';

  const evidenceBanner = insufficientEvidence
    ? `> **Insufficient Knowledge Base Evidence:** Your uploaded notes and the curated knowledge base did not have a high-confidence match for this specific query. The response below is a **Mock AI Mode** fallback rather than a source-grounded citation.\n\n`
    : '';

  if (actionType === 'ask' && isAmbiguousQuery(question)) {
    return `### Clarifying Question (*Mock AI Mode · ${levelLabel}*)\n\nYour question (**"${question.trim()}"**) is a bit brief. Could you clarify:\n1. Which **subject or topic** are you studying (e.g., DBMS Normalization, Binary Search, Newton's Laws, Photosynthesis, or Probability)?\n2. Would you like a **conceptual definition**, a **step-by-step derivation**, or a **worked code/math example**?`;
  }

  if (actionType === 'summarize' && previousAssistantMessage) {
    const bullets = previousAssistantMessage
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('>') && !l.startsWith('**Sources'))
      .slice(0, 5)
      .map((l) => `- ${l.replace(/^[-*#\d.]+\s*/, '')}`)
      .join('\n');
    return `${evidenceBanner}### Quick Summary (*Mock AI Mode · ${levelLabel}*)\n\n${bullets || '- Key concept distilled for fast review.'}\n\n**One-line takeaway:** Focus on the core definition, verify the governing rule or condition, and test yourself with a quick practice quiz.${citationNote}`;
  }

  if (actionType === 'example') {
    const topicHint = citations[0]?.topic || question;
    const specialized = buildTopicExample(question, topicHint, levelLabel);
    if (specialized) {
      return `${evidenceBanner}${specialized}${citationNote}`;
    }
    return `${evidenceBanner}### Concrete Example (*Mock AI Mode · ${levelLabel}*)\n\nTo make **${topicHint.slice(0, 80)}** concrete:\n\n1. **Setup:** Start with a small, observable case (e.g., 2–3 variables or a single system state).\n2. **Apply the rule:** Trace how changing one input alters the outcome while keeping the other conditions fixed.\n3. **Verify:** Check the result against boundary values or a known reference case.${citations[0] ? `\n\n> From **[1] ${citations[0].title}**:\n${cleanKbExcerpt(citations[0].excerpt).slice(0, 300)}` : ''}${citationNote}`;
  }

  if (actionType === 'explain_differently') {
    return `${evidenceBanner}### Another Way to Think About It (*Mock AI Mode · ${levelLabel}*)\n\nInstead of memorizing the rule directly, try this mental model:\n\n1. **Core Intuition:** Think of the concept as a cause-and-effect relationship—each step transforms inputs into a simpler intermediate state.\n2. **Boundary Check:** Notice what breaks if you remove the main assumption; that boundary shows *why* the rule exists.\n3. **Active Recall Check:** Try explaining the mechanism aloud in two sentences without looking at your notes.${citations[0] ? `\n\n**Grounded in [1] ${citations[0].title}:**\n${cleanKbExcerpt(citations[0].excerpt).slice(0, 320)}` : ''}${citationNote}`;
  }

  // Standard Q&A answer grounded in retrieved chunks if present
  if (citations.length > 0) {
    const primary = citations[0];
    const secondary = citations[1];
    const levelTone =
      level === 'simple'
        ? 'In plain terms, here is the main idea step by step:'
        : level === 'advanced'
          ? 'At an advanced level, here is the formal breakdown and key conditions:'
          : 'Here is a clear step-by-step explanation grounded in your study materials:';

    const specializedExample =
      /example|program|c\+\+|cpp|code/i.test(question)
        ? `\n\n${buildTopicExample(question, primary.topic, levelLabel) || ''}`
        : '';

    return `${evidenceBanner}### ${primary.topic} (*Mock AI Mode · ${levelLabel}*)\n\n${levelTone}\n\n1. **Core Explanation ([1] ${primary.title}):**\n${cleanKbExcerpt(primary.excerpt)}\n${secondary ? `\n2. **Supporting Context ([2] ${secondary.title}):**\n${cleanKbExcerpt(secondary.excerpt)}\n` : ''}${specializedExample}${citationNote}`;
  }

  return `${evidenceBanner}### General Study Guidance (*Mock AI Mode · ${levelLabel}*)\n\nNo direct passage matched **"${question.slice(0, 90)}"** in your uploaded notes or the local knowledge base.\n\nTo get a source-grounded answer:\n1. **Upload your lecture notes or PDF** in **Settings -> Knowledge Base**, or\n2. **Ask about one of the 7 covered subjects** (Mathematics, Physics, Chemistry, Biology, Computer Science, English, or General Science).\n3. **Enable live Claude AI** on the server for open-ended tutoring beyond the local knowledge base.`;
}

/**
 * Generate a Q&A response using Claude API (or labeled Mock AI Mode when no key is configured).
 */
export async function generateChatResponse({
  question,
  level = 'standard',
  history = [],
  citations = [],
  insufficientEvidence = false,
  actionType = 'ask',
  previousAssistantMessage = ''
}) {
  if (config.isMockAiMode) {
    return {
      content: buildMockAnswer({
        question,
        level,
        actionType,
        citations,
        insufficientEvidence,
        previousAssistantMessage
      }),
      aiMode: 'mock'
    };
  }

  const actionInstruction =
    actionType === 'explain_differently'
      ? 'The student clicked "Explain differently". Present a fresh analogy or alternative intuition while staying accurate.'
      : actionType === 'example'
        ? 'The student clicked "Give an example". Provide a concrete worked example (with LaTeX or code if relevant) and verify the steps.'
        : actionType === 'summarize'
          ? 'The student clicked "Summarize". Distill the previous explanation into concise bullet points and a 1-sentence takeaway.'
          : 'Provide a clear, encouraging, step-by-step educational explanation.';

  const evidenceInstruction = insufficientEvidence
    ? 'IMPORTANT: The local knowledge base did NOT contain strong matching passages for this query. Explicitly start by stating that the uploaded notes / knowledge base do not contain sufficient evidence on this specific point, then provide a helpful general explanation clearly distinguished from cited notes.'
    : 'Use the retrieved knowledge base passages below and cite them inline as [1], [2], etc. Include a short Sources section at the end.';

  const systemPrompt = [
    'You are StudyBuddy, a patient, accurate AI tutor for students.',
    buildLevelInstruction(level),
    actionInstruction,
    evidenceInstruction,
    'If the student question is ambiguous or underspecified (e.g., "explain it" without naming the concept), ask a concise clarifying question instead of guessing.',
    'Use Markdown, KaTeX-compatible LaTeX ($...$ for inline, $$...$$ on its own line for block math), and fenced code blocks where helpful.',
    '',
    'RETRIEVED KNOWLEDGE BASE PASSAGES:',
    formatRagContext(citations)
  ].join('\n');

  const formattedHistory = history.slice(-8).map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content
  }));

  const userPrompt =
    actionType === 'ask'
      ? question
      : `${actionInstruction}\n\nOriginal topic/question: ${question}\nPrevious answer:\n${previousAssistantMessage}`;

  formattedHistory.push({ role: 'user', content: userPrompt });

  try {
    const content = await callAnthropic({
      system: systemPrompt,
      messages: formattedHistory,
      maxTokens: 1400,
      temperature: 0.35
    });
    return { content, aiMode: 'claude' };
  } catch (err) {
    console.warn('[Claude API fallback to mock]:', err.message);
    return {
      content:
        `> **Note:** Claude API request failed (${err.message}). Showing fallback response in Mock Mode.\n\n` +
        buildMockAnswer({
          question,
          level,
          actionType,
          citations,
          insufficientEvidence,
          previousAssistantMessage
        }),
      aiMode: 'mock',
      fallbackError: err.message
    };
  }
}

/**
 * Normalize & validate generated quiz questions.
 */
export function validateQuizQuestions(questions, expectedType = 'mixed') {
  if (!Array.isArray(questions)) return [];
  const valid = [];

  for (const q of questions) {
    if (!q || typeof q.question_text !== 'string' || !q.question_text.trim()) continue;
    if (typeof q.correct_answer !== 'string' || !q.correct_answer.trim()) continue;

    let qType = q.question_type || (expectedType === 'mixed' ? 'multiple_choice' : expectedType);
    if (!['multiple_choice', 'true_false', 'short_answer'].includes(qType)) {
      qType = 'multiple_choice';
    }

    let options = Array.isArray(q.options)
      ? q.options.map((o) => String(o).trim()).filter(Boolean)
      : [];

    if (qType === 'true_false') {
      options = ['True', 'False'];
      const normAns = q.correct_answer.trim().toLowerCase();
      q.correct_answer = normAns === 'false' || normAns === 'f' ? 'False' : 'True';
    } else if (qType === 'multiple_choice') {
      if (options.length < 2) continue;
      // Ensure correct_answer matches one of the options
      const exactMatch = options.find(
        (opt) => opt.toLowerCase() === q.correct_answer.trim().toLowerCase()
      );
      if (!exactMatch) {
        options[0] = q.correct_answer.trim();
      } else {
        q.correct_answer = exactMatch;
      }
    } else {
      options = [];
    }

    valid.push({
      question_type: qType,
      question_text: q.question_text.trim(),
      options,
      correct_answer: q.correct_answer.trim(),
      explanation:
        typeof q.explanation === 'string' && q.explanation.trim()
          ? q.explanation.trim()
          : `The correct answer is ${q.correct_answer.trim()}.`,
      subtopic:
        typeof q.subtopic === 'string' && q.subtopic.trim() ? q.subtopic.trim() : 'Core Concepts'
    });
  }

  return valid;
}

function buildMockQuestions({ topic, subject, notesText, count, difficulty, questionType, kbSamples = [] }) {
  const typesCycle =
    questionType === 'mixed'
      ? ['multiple_choice', 'true_false', 'short_answer']
      : [questionType];

  const sentences = String(notesText || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 35 && s.length < 220);

  const generated = [];

  // First use any matching curated KB questions if available
  for (const sample of kbSamples) {
    if (generated.length >= count) break;
    if (questionType !== 'mixed' && sample.question_type !== questionType) continue;
    generated.push({
      question_type: sample.question_type,
      question_text: sample.question,
      options: sample.options || [],
      correct_answer: sample.correct_answer,
      explanation: sample.explanation,
      subtopic: sample.subtopic || topic
    });
  }

  // Generate note-based or structured questions for remaining slots
  for (let i = generated.length; i < count; i++) {
    const qType = typesCycle[i % typesCycle.length];
    const idx = i + 1;
    const noteSentence = sentences.length ? sentences[i % sentences.length] : null;

    if (noteSentence) {
      const words = noteSentence.split(/\s+/).filter((w) => /^[A-Za-z]{5,}$/.test(w));
      const keyword = (words[Math.floor(words.length / 2)] || topic.split(/\s+/)[0] || 'concept').replace(
        /[^A-Za-z0-9-]/g,
        ''
      );
      const masked = noteSentence.replace(new RegExp(`\\b${keyword}\\b`, 'i'), '_____');

      if (qType === 'true_false') {
        generated.push({
          question_type: 'true_false',
          question_text: `True or False (${difficulty}): According to your notes on ${topic}, "${noteSentence}"`,
          options: ['True', 'False'],
          correct_answer: 'True',
          explanation: `Verified directly from your study notes: "${noteSentence}"`,
          subtopic: topic
        });
      } else if (qType === 'short_answer') {
        generated.push({
          question_type: 'short_answer',
          question_text: `Fill in the missing key term from your ${topic} notes: "${masked}"`,
          options: [],
          correct_answer: keyword,
          explanation: `The full statement from your notes is: "${noteSentence}"`,
          subtopic: topic
        });
      } else {
        generated.push({
          question_type: 'multiple_choice',
          question_text: `Based on your study notes on ${topic}, which term correctly completes: "${masked}"?`,
          options: [keyword, 'Entropy', 'Baseline', 'Invariant'].map((o, k) =>
            k > 0 && o.toLowerCase() === keyword.toLowerCase() ? `${o} (Alt)` : o
          ),
          correct_answer: keyword,
          explanation: `Your notes state: "${noteSentence}"`,
          subtopic: topic
        });
      }
      continue;
    }

    // Topic-based deterministic structured question (clearly labeled Mock AI Mode)
    if (qType === 'true_false') {
      const isTrue = idx % 2 === 1;
      generated.push({
        question_type: 'true_false',
        question_text: isTrue
          ? `True or False: In ${topic} (${subject}), checking boundary conditions and core assumptions helps prevent conceptual errors.`
          : `True or False: In ${topic} (${subject}), memorizing final answers without understanding intermediate steps improves transfer to unfamiliar problems.`,
        options: ['True', 'False'],
        correct_answer: isTrue ? 'True' : 'False',
        explanation: isTrue
          ? `Checking assumptions and boundary cases is essential for reliable problem-solving in ${topic}.`
          : `Rote memorization fails on novel variations; step-by-step reasoning builds transferable mastery in ${topic}.`,
        subtopic: `${topic} Principles`
      });
    } else if (qType === 'short_answer') {
      generated.push({
        question_type: 'short_answer',
        question_text: `In one or two words, what study strategy spaces review intervals wider after correct recall and shorter after mistakes?`,
        options: [],
        correct_answer: 'spaced repetition',
        explanation: `Spaced repetition schedules harder or missed concepts sooner and extends intervals as mastery grows in ${topic}.`,
        subtopic: `${topic} Mastery`
      });
    } else {
      const templates = [
        {
          q: `Which approach is most effective when solving a ${difficulty}-level problem in ${topic}?`,
          opts: [
            'Break the problem into explicit steps and verify assumptions',
            'Skip intermediate derivations and guess from surface keywords',
            'Ignore units, constraints, or edge cases',
            'Apply an unrelated formula without checking preconditions'
          ],
          ans: 'Break the problem into explicit steps and verify assumptions',
          exp: `Decomposing ${topic} problems into explicit steps and verifying preconditions minimizes slip errors.`
        },
        {
          q: `When reviewing mistakes on ${topic} (${subject}), what should you prioritize first?`,
          opts: [
            'Identify the specific misconception or missed prerequisite step',
            'Wait several months before revisiting the topic',
            'Only re-read highlighted titles passively',
            'Avoid testing yourself again on the missed concept'
          ],
          ans: 'Identify the specific misconception or missed prerequisite step',
          exp: `Targeted error diagnosis followed by active retrieval directly improves mastery on ${topic}.`
        },
        {
          q: `How does active recall differ from passive re-reading when studying ${topic}?`,
          opts: [
            'Active recall forces retrieval from memory, strengthening retention',
            'Active recall eliminates the need to understand concepts',
            'Passive re-reading always produces higher long-term exam scores',
            'Active recall only works for memorizing single dates'
          ],
          ans: 'Active recall forces retrieval from memory, strengthening retention',
          exp: `Testing yourself on ${topic} strengthens memory retrieval pathways far better than passive re-reading.`
        }
      ];
      const tpl = templates[i % templates.length];
      generated.push({
        question_type: 'multiple_choice',
        question_text: `[Q${idx} · ${topic}] ${tpl.q}`,
        options: tpl.opts,
        correct_answer: tpl.ans,
        explanation: tpl.exp,
        subtopic: `${topic} Practice`
      });
    }
  }

  return validateQuizQuestions(generated, questionType);
}

/**
 * Generate structured quiz questions via Claude API (strict JSON) or Mock AI Mode fallback.
 */
export async function generateQuizWithAi({
  topic,
  subject = 'General',
  notesText = '',
  count = 5,
  difficulty = 'medium',
  questionType = 'multiple_choice',
  kbSamples = []
}) {
  if (config.isMockAiMode) {
    return {
      questions: buildMockQuestions({ topic, subject, notesText, count, difficulty, questionType, kbSamples }),
      aiMode: 'mock'
    };
  }

  const systemPrompt = [
    'You are StudyBuddy Quiz Engine. Generate high-quality educational quiz questions.',
    'Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):',
    '{',
    '  "questions": [',
    '    {',
    '      "question_type": "multiple_choice" | "true_false" | "short_answer",',
    '      "question_text": "string",',
    '      "options": ["string", ...], // 4 distinct options for multiple_choice, ["True","False"] for true_false, [] for short_answer',
    '      "correct_answer": "string", // must match one element of options verbatim for MC/TF',
    '      "explanation": "string",',
    '      "subtopic": "string"',
    '    }',
    '  ]',
    '}'
  ].join('\n');

  const userPrompt = [
    `Topic: ${topic}`,
    `Subject: ${subject}`,
    `Number of questions: ${count}`,
    `Difficulty: ${difficulty}`,
    `Question type: ${questionType === 'mixed' ? 'mix of multiple_choice, true_false, and short_answer' : questionType}`,
    notesText ? `\nBase questions primarily on these student notes:\n${notesText.slice(0, 6000)}` : ''
  ].join('\n');

  try {
    const raw = await callAnthropic({
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      maxTokens: 2400,
      temperature: 0.3
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    const validated = validateQuizQuestions(parsed.questions, questionType);

    if (!validated.length) {
      throw new Error('Claude returned no valid quiz questions');
    }

    return { questions: validated.slice(0, count), aiMode: 'claude' };
  } catch (err) {
    console.warn('[Claude Quiz fallback to mock]:', err.message);
    return {
      questions: buildMockQuestions({ topic, subject, notesText, count, difficulty, questionType, kbSamples }),
      aiMode: 'mock',
      fallbackError: err.message
    };
  }
}

/**
 * Generate a personalized study coaching summary using Claude API (or deterministic fallback in Mock Mode).
 */
export async function generateStudyCoachSummary({ weakAreas = [], strongAreas = [], cadence = 'weekly', sessions = [] }) {
  const weakList = weakAreas.slice(0, 3).map((w) => `${w.topic} (${Math.round(w.bktMastery * 100)}%)`);
  const strongList = strongAreas.slice(0, 2).map((s) => `${s.topic} (${Math.round(s.bktMastery * 100)}%)`);
  const nextTopic = sessions[0]?.topic || weakAreas[0]?.topic || 'your weakest topic';

  const fallbackSummary = weakList.length
    ? `Focus this ${cadence} cycle on ${weakList.join(', ')} using short active-recall quizzes before reviewing ${strongList.join(', ') || 'stronger topics'}. Start with ${nextTopic}.`
    : `Great progress so far! Keep your momentum by completing a 5-question spaced-repetition check on ${nextTopic}.`;

  if (config.isMockAiMode) {
    return { summary: fallbackSummary, aiMode: 'mock' };
  }

  try {
    const summary = await callAnthropic({
      system: 'You are StudyBuddy, a concise academic coach. Write 2-3 encouraging, actionable sentences based strictly on the student mastery data provided. Do not invent scores.',
      messages: [
        {
          role: 'user',
          content: JSON.stringify({ cadence, weakAreas: weakList, strongAreas: strongList, nextRecommendedTopic: nextTopic })
        }
      ],
      maxTokens: 220,
      temperature: 0.3
    });
    return { summary, aiMode: 'claude' };
  } catch (err) {
    console.warn('[Claude StudyPlan fallback to mock]:', err.message);
    return { summary: fallbackSummary, aiMode: 'mock' };
  }
}

