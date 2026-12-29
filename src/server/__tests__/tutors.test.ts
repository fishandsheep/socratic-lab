import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendTutor } from '../../shared/tutors/selection.js';
import { buildTutorSystemInstructions } from '../../shared/socratic.js';
import { LearningStore } from '../db.js';

test('selects by intent before the first token', () => {
  assert.equal(recommendTutor('我是新手，为什么要分页？', 'engineer'), 'feynman');
  assert.equal(recommendTutor('检查我是否理解分页', 'career_switch'), 'socrates');
  assert.equal(recommendTutor('Explain Redis', 'engineer'), 'feynman');
});

test('tutors share tools but differ in teaching protocol', () => {
  const explain = buildTutorSystemInstructions('socratic', 'en', 'feynman');
  const guide = buildTutorSystemInstructions('socratic', 'zh', 'socrates');
  assert.match(explain, /teach it back/);
  assert.doesNotMatch(explain, /NEVER dump/);
  assert.match(guide, /Teach primarily by asking/);
  for (const prompt of [guide, explain]) {
    for (const tag of ['visual', 'lab-setup', 'next-concepts', 'Skill Map']) assert.ok(prompt.includes(tag));
  }
});

test('manual selection overrides recommendations and preserves past authorship', () => {
  const store = new LearningStore(':memory:');
  const base = { agentId: 'opencode' as const, recommendedTutor: 'feynman' as const };
  assert.equal(store.createSession({ ...base, tutorSelection: 'socrates' }).activeTutorId, 'socrates');
  const session = store.createSession(base);
  assert.equal(session.activeTutorId, 'feynman');
  store.addMessage({ sessionId: session.id, role: 'assistant', tutorId: 'feynman', content: 'Example' });
  store.updateSession(session.id, { tutorSelection: 'socrates' });
  assert.equal(store.getSession(session.id)?.activeTutorId, 'socrates');
  assert.equal(store.listMessages(session.id)[0].tutorId, 'feynman');
});
