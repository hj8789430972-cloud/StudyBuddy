import { getDb } from './database.js';
import { hashPassword } from '../middleware/auth.js';
import { indexDocument } from '../services/rag.js';
import { recordTopicAttempt, recordTopicQuestionAsked } from '../services/knowledgeTracing.js';
import { updateReviewSchedule } from '../services/spacedRepetition.js';
import { buildPersonalizedStudyPlan } from '../services/studyPlan.js';

const CURATED_DOCUMENTS = [
  {
    title: 'Calculus I: Derivatives & The Chain Rule',
    subject: 'Mathematics',
    topic: 'Calculus: Chain Rule & Derivatives',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Math-101',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `The derivative of a function f(x) measures the instantaneous rate of change of f with respect to x, formally defined as the limit f'(x) = lim_{h->0} (f(x+h) - f(x)) / h.

When differentiating a composite function f(x) = g(h(x)), we apply the Chain Rule: f'(x) = g'(h(x)) * h'(x). In Leibniz notation, if y = g(u) and u = h(x), then dy/dx = (dy/du) * (du/dx).

Common derivative rules include the Power Rule d/dx[x^n] = n*x^(n-1), the Product Rule d/dx[u*v] = u'*v + u*v', and the Quotient Rule d/dx[u/v] = (u'*v - u*v') / v^2. Always check whether the inner function itself is composite before stopping.`
  },
  {
    title: 'Algorithms: Binary Search & Asymptotic Complexity',
    subject: 'Computer Science',
    topic: 'Algorithms & Complexity',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · CS-201',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Binary Search locates a target value within a sorted array by repeatedly dividing the search interval in half. Compare the target to the middle element mid = left + (right - left) // 2. Using left + (right - left) // 2 avoids integer overflow in fixed-width integer languages.

Because each step eliminates half of the remaining candidate elements, Binary Search runs in O(log n) worst-case time and O(1) auxiliary space when implemented iteratively. Note that Binary Search requires a monotonic or sorted precondition; on unsorted data, a linear scan O(n) or sorting first O(n log n) is required.`
  },
  {
    title: 'Probability: Bayes Theorem & Conditional Independence',
    subject: 'Statistics',
    topic: 'Probability & Bayes Theorem',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Stat-110',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Bayes' Theorem relates the conditional probability P(A|B) to its reverse P(B|A): P(A|B) = [P(B|A) * P(A)] / P(B). Here P(A) is the prior probability, P(B|A) is the likelihood, P(B) is the marginal evidence, and P(A|B) is the posterior probability.

In Bayesian Knowledge Tracing (BKT), student mastery L_t is modeled as a latent binary state updated after each observed quiz attempt using guess probability P(G), slip probability P(S), and learning transition probability P(T).`
  },
  {
    title: 'Cellular Biology: Respiration & ATP Synthesis',
    subject: 'Biology',
    topic: 'Cellular Respiration',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Bio-105',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Cellular respiration converts biochemical energy from glucose into adenosine triphosphate (ATP). The overall aerobic equation is C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O + energy (ATP).

The process has three main stages: (1) Glycolysis in the cytosol splits glucose into two pyruvate molecules, netting 2 ATP and 2 NADH; (2) The Citric Acid (Krebs) Cycle in the mitochondrial matrix oxidizes acetyl-CoA, generating NADH, FADH2, and CO2; (3) Oxidative phosphorylation on the inner mitochondrial membrane uses the electron transport chain and chemiosmosis via ATP synthase to produce roughly 28-34 ATP.`
  },
  {
    title: 'Critical Reading: Identifying Main Idea & Author Tone',
    subject: 'English & Critical Reading',
    topic: 'Reading Comprehension & Inference',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Eng-102',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `In passage-based reading comprehension, distinguish between explicitly stated facts and warranted inferences. An inference must follow logically from evidence in the text without introducing outside assumptions.

To identify an author's primary purpose or tone, inspect transition words (however, nevertheless, consequently), evaluative adjectives, and whether the conclusion qualifies or reinforces the opening thesis. Extreme absolutes like "always" or "never" in answer choices often signal an unsupported distractor unless echoed in the passage.`
  },
  {
    title: "Classical Mechanics: Newton's Laws & Kinematics",
    subject: 'Physics',
    topic: "Newton's Laws & Kinematics",
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Phys-101',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Newton's First Law (Law of Inertia) states that an object remains at rest or in uniform straight-line motion unless acted upon by a nonzero net external force. Mass is a quantitative measure of inertia, resisting changes in velocity.

Newton's Second Law defines the relationship between net force, mass, and acceleration: F_net = m * a (or more generally F_net = dp/dt, where p = m * v is linear momentum). One newton (1 N) equals 1 kg*m/s^2. Newton's Third Law states that whenever one object exerts a force on a second object, the second object exerts an equal and opposite force back on the first (F_{AB} = -F_{BA}), acting on two different bodies.

For motion under constant acceleration a, four core kinematics equations connect displacement (Delta x), initial velocity (v_0), final velocity (v), and time (t): v = v_0 + a*t, Delta x = v_0*t + (1/2)*a*t^2, v^2 = v_0^2 + 2*a*Delta x, and Delta x = ((v_0 + v)/2)*t. Projectile motion decomposes horizontally (constant v_x, a_x = 0) and vertically (constant downward gravitational acceleration g = 9.8 m/s^2).`
  },
  {
    title: 'Chemistry: Chemical Bonding & Electronegativity',
    subject: 'Chemistry',
    topic: 'Chemical Bonding',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Chem-101',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Chemical bonds form because atoms achieve lower potential energy and greater stability when their valence shells reach noble-gas electron configurations (commonly described by the octet rule for main-group elements). Electronegativity measures an atom's tendency to attract shared electrons within a chemical bond, generally increasing across a period from left to right and decreasing down a group.

Ionic bonding occurs when there is a large electronegativity difference (typically > 1.7–2.0 on the Pauling scale), such as between a metal and a nonmetal, leading to electron transfer and electrostatic attraction between cations and anions arranged in a crystal lattice (e.g., NaCl). Covalent bonding occurs when nonmetal atoms share electron pairs; equal sharing forms nonpolar covalent bonds (e.g., H2, CH4), while unequal sharing creates polar covalent bonds with partial charges (e.g., H2O, HCl).

Metallic bonding involves a lattice of positively charged metal ions surrounded by a delocalized "sea" of valence electrons, explaining high electrical and thermal conductivity, malleability, and ductility. Beyond intramolecular bonds, intermolecular forces—including London dispersion forces, dipole-dipole interactions, and hydrogen bonding (H bonded to N, O, or F)—govern macroscopic boiling points, viscosity, and solubility.`
  },
  {
    title: 'Biology: Genetics, DNA Structure & Gene Expression',
    subject: 'Biology',
    topic: 'Genetics & DNA',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Bio-201',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Deoxyribonucleic acid (DNA) is a double-stranded antiparallel helix composed of nucleotides, each containing a deoxyribose sugar, a phosphate group, and one of four nitrogenous bases: adenine (A), thymine (T), cytosine (C), or guanine (G). Complementary base pairing follows Chargaff's rules via hydrogen bonds: A pairs with T (two hydrogen bonds) and C pairs with G (three hydrogen bonds).

DNA replication is semi-conservative: each daughter duplex retains one original template strand and one newly synthesized strand. Helicase unwinds the double helix, primase lays an RNA primer, and DNA polymerase synthesizes the new strand in the 5' to 3' direction—continuously on the leading strand and discontinuously via Okazaki fragments on the lagging strand, which DNA ligase joins.

According to the Central Dogma of molecular biology, genetic information flows from DNA to RNA to protein. During transcription in the nucleus, RNA polymerase synthesizes a single-stranded mRNA copy using uracil (U) in place of thymine. During translation on ribosomes, tRNA anticodons match mRNA codons (triplets of bases) to assemble amino acids into a polypeptide chain. At the organismal level, Gregor Mendel's laws of segregation and independent assortment explain how alleles separate during meiosis to produce predictable phenotypic ratios such as 3:1 in monohybrid crosses.`
  },
  {
    title: 'Computer Science: Core Data Structures & Complexity',
    subject: 'Computer Science',
    topic: 'Data Structures',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · CS-202',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Choosing the right data structure depends on required access, insertion, and deletion patterns. Contiguous arrays support O(1) random index lookup because memory addresses are computed directly from the base address plus offset, but inserting or deleting in the middle costs O(n) due to shifting elements. Singly and doubly linked lists store elements in non-contiguous nodes linked by pointers, enabling O(1) insertion or deletion at a known node or head, at the cost of O(n) sequential traversal for index lookup.

Stacks enforce Last-In, First-Out (LIFO) semantics (push and pop in O(1)), supporting function call frames, undo history, and expression parsing. Queues enforce First-In, First-Out (FIFO) semantics (enqueue and dequeue in O(1)), underpinning breadth-first search (BFS) and task scheduling. Binary Search Trees (BSTs) maintain the invariant that left subtree keys are smaller and right subtree keys are larger than the root, giving O(log n) average search, insert, and delete—though an unbalanced BST degrades to O(n) on sorted input, which self-balancing trees (AVL, Red-Black) prevent.

Hash tables map keys to array buckets using a hash function and resolve collisions via separate chaining or open addressing. With a well-distributed hash function and bounded load factor, hash tables achieve O(1) average-case lookup, insertion, and deletion (and O(n) worst case), trading sorted order for near-constant access speed.`
  },
  {
    title: 'Computer Science: Relational DBMS, Normalization & SQL',
    subject: 'Computer Science',
    topic: 'DBMS & SQL',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · CS-301',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `A Relational Database Management System (RDBMS) organizes data into structured tables (relations) composed of rows (tuples) and typed columns (attributes). A primary key uniquely identifies each row in a table, while a foreign key enforces referential integrity by referencing the primary key of another table. Structured Query Language (SQL) provides declarative commands such as SELECT, FROM, WHERE, JOIN, GROUP BY, HAVING, and ORDER BY to query and aggregate relational data.

Database normalization reduces redundancy and prevents insert, update, and delete anomalies. First Normal Form (1NF) requires atomic column values with no repeating groups; Second Normal Form (2NF) requires 1NF plus no partial dependencies of non-key attributes on a composite primary key; Third Normal Form (3NF) requires 2NF plus no transitive dependencies between non-key attributes (every non-key attribute depends on the key, the whole key, and nothing but the key).

Reliable transaction processing follows the ACID guarantees: Atomicity ensures a transaction executes all-or-nothing; Consistency ensures transitions preserve schema constraints and invariants; Isolation ensures concurrent transactions do not corrupt each other's intermediate states; and Durability ensures committed changes survive crashes via write-ahead logging (WAL).`
  },
  {
    title: 'General Science: The Scientific Method & Experimental Design',
    subject: 'General Science',
    topic: 'Scientific Method',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Sci-100',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `The scientific method is an iterative, evidence-based framework for investigating natural phenomena. It begins with systematic observation and formulating a clear question, followed by constructing a testable and falsifiable hypothesis—a proposed explanation that makes specific predictions capable of being disproven by experiment or observation.

In a controlled experiment, researchers intentionally manipulate the independent variable to observe its effect on the dependent variable while holding all other controlled variables constant to isolate causal effects. A control group provides a baseline comparison under standard or placebo conditions, and random assignment helps eliminate confounding bias.

Scientific knowledge relies on reproducibility and peer review: independent researchers must be able to replicate experimental procedures and obtain consistent results. A scientific law concisely describes an observed regularity (often mathematically), whereas a scientific theory is a comprehensive, well-substantiated framework supported by multiple independent lines of evidence that explains why phenomena occur.`
  },
  {
    title: 'English: Grammar, Sentence Structure & Rhetorical Appeals',
    subject: 'English & Critical Reading',
    topic: 'Grammar & Rhetoric',
    sourceType: 'curated_kb',
    sourceReference: 'StudyBuddy Open Curriculum Notes · Eng-101',
    license: 'CC-BY-4.0 (StudyBuddy Original)',
    content: `Clear academic writing depends on mastering parts of speech and clause structure. An independent clause contains a subject and finite verb and expresses a complete thought, whereas a dependent (subordinate) clause begins with a subordinating conjunction or relative pronoun and cannot stand alone. Joining two independent clauses with only a comma creates a comma splice error; instead, use a period, a semicolon, or a comma paired with a coordinating conjunction (FANBOYS: for, and, nor, but, or, yet, so).

Agreement and modifier placement also govern grammatical precision. Verbs must agree in number with their true grammatical subject rather than nearby prepositional phrases, pronouns must clearly match their antecedents, and introductory participial phrases must modify the subject immediately following the comma to avoid dangling modifiers. Parallelism keeps paired or listed elements in matching grammatical forms.

In rhetorical analysis, writers and speakers persuade audiences using Aristotle's three classic appeals: ethos (establishing credibility, fairness, and trustworthiness), pathos (evoking emotion and shared human values), and logos (presenting logical reasoning, data, and evidence). Authors reinforce these appeals with rhetorical devices such as anaphora (repeating opening phrases), juxtaposition (placing contrasting ideas side by side), and carefully calibrated diction.`
  }
];

export function ensureSeedData() {
  const db = getDb();

  // 1. Seed curated knowledge base documents (idempotent by title)
  const existingTitles = new Set(
    db.prepare("SELECT title FROM documents WHERE source_type = 'curated_kb'").all().map((r) => r.title)
  );
  for (const doc of CURATED_DOCUMENTS) {
    if (!existingTitles.has(doc.title)) {
      indexDocument({
        userId: null,
        title: doc.title,
        subject: doc.subject,
        topic: doc.topic,
        sourceType: doc.sourceType,
        sourceReference: doc.sourceReference,
        license: doc.license,
        content: doc.content
      });
    }
  }

  // 2. Seed demo student user if not present
  const existingDemo = db.prepare('SELECT id FROM users WHERE email = ?').get('alex@studybuddy.edu');
  if (existingDemo) {
    return existingDemo.id;
  }

  const now = new Date();
  const daysAgo = (d, hours = 12) =>
    new Date(now.getTime() - d * 24 * 60 * 60 * 1000 - hours * 60 * 60 * 1000).toISOString();

  const userRes = db.prepare(`
    INSERT INTO users (name, email, password_hash, preferred_level, theme, daily_goal_minutes, is_demo, created_at)
    VALUES (?, ?, ?, 'standard', 'light', 35, 1, ?)
  `).run('Alex Rivera (Demo)', 'alex@studybuddy.edu', hashPassword('StudyBuddy123!'), daysAgo(14));

  const userId = Number(userRes.lastInsertRowid);

  // 3. Seed one sample chat conversation with LaTeX & citations
  const convRes = db.prepare(`
    INSERT INTO conversations (user_id, title, subject, topic, explanation_level, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    'Understanding the Chain Rule',
    'Mathematics',
    'Calculus: Chain Rule & Derivatives',
    'standard',
    daysAgo(1, 3),
    daysAgo(1, 2)
  );
  const convId = Number(convRes.lastInsertRowid);

  db.prepare(`
    INSERT INTO messages (conversation_id, role, content, explanation_level, citations_json, insufficient_evidence, ai_mode, action_type, created_at)
    VALUES (?, 'user', ?, 'standard', '[]', 0, 'mock', 'ask', ?)
  `).run(convId, 'How do I know when to use the chain rule vs the product rule?', daysAgo(1, 3));

  db.prepare(`
    INSERT INTO messages (conversation_id, role, content, explanation_level, citations_json, insufficient_evidence, ai_mode, action_type, created_at)
    VALUES (?, 'assistant', ?, 'standard', ?, 0, 'mock', 'ask', ?)
  `).run(
    convId,
    `### Product Rule vs. Chain Rule\n\nLook at how the expressions are combined:\n\n1. **Use the Product Rule** when two functions are **multiplied** together, $f(x) = u(x) \\cdot v(x)$:\n   $$\\frac{d}{dx}[u(x)v(x)] = u'(x)v(x) + u(x)v'(x)$$\n2. **Use the Chain Rule** when one function is **nested inside** another, $f(x) = g(h(x))$:\n   $$\\frac{d}{dx}[g(h(x))] = g'(h(x)) \\cdot h'(x)$$\n\n**Quick test:** Try evaluating $f(2)$ on paper. If you compute one expression *and then feed its output into another*, that's composition -> **Chain Rule**!`,
    JSON.stringify([
      {
        title: 'Calculus I: Derivatives & The Chain Rule',
        subject: 'Mathematics',
        topic: 'Calculus: Chain Rule & Derivatives',
        sourceReference: 'StudyBuddy Open Curriculum Notes · Math-101',
        score: 0.72
      }
    ]),
    daysAgo(1, 2)
  );

  // 4. Seed sample quizzes & synthetic demo attempts (clearly marked is_synthetic = 1)
  const sampleQuizzes = [
    {
      title: 'Calculus: Chain Rule Foundations',
      subject: 'Mathematics',
      topic: 'Calculus: Chain Rule & Derivatives',
      difficulty: 'medium',
      daysBack: 5,
      scorePercent: 50,
      questions: [
        {
          type: 'multiple_choice',
          text: 'What is the derivative of f(x) = (2x + 3)^4?',
          options: ['8(2x + 3)^3', '4(2x + 3)^3', '2(2x + 3)^3', '8(2x + 3)^4'],
          answer: '8(2x + 3)^3',
          explanation: 'By the Chain Rule: 4(2x+3)^3 * d/dx(2x+3) = 4(2x+3)^3 * 2 = 8(2x+3)^3.',
          subtopic: 'Chain Rule',
          userAnswer: '4(2x + 3)^3',
          isCorrect: 0
        },
        {
          type: 'true_false',
          text: 'True or False: In Leibniz notation, the Chain Rule states dy/dx = (dy/du) * (du/dx).',
          options: ['True', 'False'],
          answer: 'True',
          explanation: 'Yes, dy/dx factors through the intermediate variable u = h(x).',
          subtopic: 'Leibniz Notation',
          userAnswer: 'True',
          isCorrect: 1
        }
      ]
    },
    {
      title: 'Binary Search & Complexity Check',
      subject: 'Computer Science',
      topic: 'Algorithms & Complexity',
      difficulty: 'medium',
      daysBack: 3,
      scorePercent: 100,
      questions: [
        {
          type: 'multiple_choice',
          text: 'What is the worst-case time complexity of binary search on a sorted array of size n?',
          options: ['O(log n)', 'O(n)', 'O(n log n)', 'O(1)'],
          answer: 'O(log n)',
          explanation: 'Each comparison cuts the search range in half, requiring at most log2(n) + 1 steps.',
          subtopic: 'Time Complexity',
          userAnswer: 'O(log n)',
          isCorrect: 1
        },
        {
          type: 'true_false',
          text: 'True or False: Binary search works reliably on an unsorted array without preprocessing.',
          options: ['True', 'False'],
          answer: 'False',
          explanation: 'Binary search depends on monotonic ordering to safely discard half the array.',
          subtopic: 'Preconditions',
          userAnswer: 'False',
          isCorrect: 1
        }
      ]
    },
    {
      title: 'Probability & Bayes Theorem Practice',
      subject: 'Statistics',
      topic: 'Probability & Bayes Theorem',
      difficulty: 'hard',
      daysBack: 2,
      scorePercent: 50,
      questions: [
        {
          type: 'multiple_choice',
          text: "In Bayes' Theorem P(A|B) = P(B|A)P(A) / P(B), what is P(A) called?",
          options: ['Prior probability', 'Posterior probability', 'Likelihood', 'Marginal evidence'],
          answer: 'Prior probability',
          explanation: 'P(A) is the initial belief before observing evidence B.',
          subtopic: 'Bayes Terminology',
          userAnswer: 'Prior probability',
          isCorrect: 1
        },
        {
          type: 'short_answer',
          text: 'In BKT, what parameter represents the probability of answering correctly despite not knowing the skill?',
          options: [],
          answer: 'guess',
          explanation: 'P(G) is the guess probability when the latent knowledge state is unmastered.',
          subtopic: 'Knowledge Tracing',
          userAnswer: 'slip',
          isCorrect: 0
        }
      ]
    },
    {
      title: 'Cellular Respiration Checkpoint',
      subject: 'Biology',
      topic: 'Cellular Respiration',
      difficulty: 'easy',
      daysBack: 1,
      scorePercent: 100,
      questions: [
        {
          type: 'multiple_choice',
          text: 'Where does glycolysis take place in eukaryotic cells?',
          options: ['Cytosol', 'Mitochondrial matrix', 'Nucleus', 'Golgi apparatus'],
          answer: 'Cytosol',
          explanation: 'Glycolysis occurs in the cytosol before pyruvate enters the mitochondria.',
          subtopic: 'Glycolysis',
          userAnswer: 'Cytosol',
          isCorrect: 1
        },
        {
          type: 'true_false',
          text: 'True or False: Oxidative phosphorylation produces the majority of ATP during aerobic respiration.',
          options: ['True', 'False'],
          answer: 'True',
          explanation: 'The electron transport chain and chemiosmosis yield ~28-34 ATP per glucose.',
          subtopic: 'ATP Yield',
          userAnswer: 'True',
          isCorrect: 1
        }
      ]
    }
  ];

  for (const sq of sampleQuizzes) {
    const qRes = db.prepare(`
      INSERT INTO quizzes (user_id, title, subject, topic, difficulty, question_type, source_type, source_notes_preview, ai_mode, created_at)
      VALUES (?, ?, ?, ?, ?, 'mixed', 'kb_dataset', 'Seeded sample quiz (labeled demo data)', 'mock', ?)
    `).run(userId, sq.title, sq.subject, sq.topic, sq.difficulty, daysAgo(sq.daysBack));

    const quizId = Number(qRes.lastInsertRowid);
    const correctCount = sq.questions.filter((x) => x.isCorrect === 1).length;

    const attRes = db.prepare(`
      INSERT INTO quiz_attempts (quiz_id, user_id, score_percent, correct_count, total_questions, duration_seconds, is_synthetic, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(quizId, userId, sq.scorePercent, correctCount, sq.questions.length, 145, daysAgo(sq.daysBack));

    const attemptId = Number(attRes.lastInsertRowid);

    let lastMastery = 0.25;
    sq.questions.forEach((item, idx) => {
      const qqRes = db.prepare(`
        INSERT INTO quiz_questions (
          quiz_id, question_index, question_type, question_text, options_json,
          correct_answer, explanation, topic, subtopic, difficulty, source, source_reference, license
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'StudyBuddy Demo Seed', 'Synthetic First-Launch Demo', 'CC-BY-4.0')
      `).run(
        quizId,
        idx,
        item.type,
        item.text,
        JSON.stringify(item.options),
        item.answer,
        item.explanation,
        sq.topic,
        item.subtopic,
        sq.difficulty
      );

      db.prepare(`
        INSERT INTO quiz_answers (attempt_id, question_id, user_answer, is_correct, response_time_seconds, attempt_number, created_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)
      `).run(attemptId, Number(qqRes.lastInsertRowid), item.userAnswer, item.isCorrect, 24.5, daysAgo(sq.daysBack));

      const updated = recordTopicAttempt({
        userId,
        topic: sq.topic,
        subject: sq.subject,
        isCorrect: item.isCorrect === 1
      });
      lastMastery = updated.bktMastery;
    });

    updateReviewSchedule({
      userId,
      topic: sq.topic,
      subject: sq.subject,
      scoreRatio: sq.scorePercent / 100,
      bktMastery: lastMastery
    });

    db.prepare(`
      INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
      VALUES (?, 'quiz', ?, ?, ?, ?, ?)
    `).run(
      userId,
      `Completed "${sq.title}" (${sq.scorePercent}%)`,
      sq.topic,
      `/history?quiz=${quizId}`,
      JSON.stringify({ quizId, scorePercent: sq.scorePercent, isSyntheticDemo: true }),
      daysAgo(sq.daysBack)
    );
  }

  // Record chat topic interest & recent activity
  recordTopicQuestionAsked({
    userId,
    topic: 'Calculus: Chain Rule & Derivatives',
    subject: 'Mathematics'
  });

  db.prepare(`
    INSERT INTO activity_logs (user_id, activity_type, title, topic, target_path, metadata_json, created_at)
    VALUES (?, 'chat', ?, ?, ?, ?, ?)
  `).run(
    userId,
    'Asked about Chain Rule vs Product Rule',
    'Calculus: Chain Rule & Derivatives',
    `/chat?c=${convId}`,
    JSON.stringify({ conversationId: convId }),
    daysAgo(0, 2)
  );

  buildPersonalizedStudyPlan(userId, 'weekly');
  return userId;
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const userId = ensureSeedData();
  console.log(`Seed complete. Demo user id=${userId} (alex@studybuddy.edu / StudyBuddy123!)`);
}

