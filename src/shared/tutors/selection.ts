import type { TutorId, UserProfile } from '../types.js';

// Decide once before starting the agent so its first token is already lesson text.
export function recommendTutor(text: string, role: UserProfile['learnerRole']): TutorId {
  const goal = text.trim().slice(0, 512);
  if (/复习|考考|检查|验证|推导|反例|引导|苏格拉底|\b(quiz|test me|review|derive|socrates)\b/i.test(goal)) return 'socrates';
  if (/费曼|新手|入门|初学|第一次|不懂|不明白|搞不懂|不理解|通俗|类比|直观|简单解释|\b(beginner|analogy|simply|feynman)\b/i.test(goal)) return 'feynman';
  if (/为什么|为何|一定|对吗|是否|\b(why|prove|what if)\b/i.test(goal)) return 'socrates';
  if (/学习|讲解|解释|了解|理解|介绍|什么是|是什么|\b(explain|teach me|what is|learn|introduce)\b/i.test(goal)) return 'feynman';
  return role === 'career_switch' ? 'feynman' : 'socrates';
}
