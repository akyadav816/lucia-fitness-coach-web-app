/** Chat with Lucia. */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { currentUser } from '../auth/security';
import { requireCoach } from '../billing/service';
import { OnboardingRequired, chatTurn } from '../coach/brain';
import { CoachUnavailable } from '../coach/llm';
import type { AppContext } from '../context';
import { chatMessages } from '../db/schema';
import { HttpError, parse } from '../http/errors';
import { ChatIn } from '../schemas';

const HistoryQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

export function coachRoutes(app: FastifyInstance, { db, services }: AppContext): void {
  app.post('/coach/chat', async (req) => {
    const user = await currentUser(db, req);
    const { message } = parse(ChatIn, req.body);
    await requireCoach(db, user);
    try {
      const r = await chatTurn(db, user, message, services.coachLlm());
      return { reply: r.reply, redFlag: r.redFlag, planChanged: r.planChanged, plan: r.plan };
    } catch (e) {
      if (e instanceof OnboardingRequired) throw new HttpError(409, 'Finish onboarding before chatting with Lucia');
      if (e instanceof CoachUnavailable) {
        throw new HttpError(503, "Lucia can't reply right now. Please try again in a minute.", { 'Retry-After': '30' });
      }
      throw e;
    }
  });

  app.get('/coach/history', async (req) => {
    const user = await currentUser(db, req);
    const { limit } = parse(HistoryQuery, req.query);
    const rows = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.userId, user.id))
      .orderBy(desc(chatMessages.createdAt))
      .limit(limit);
    return rows.reverse().map((m) => ({
      role: m.role,
      content: m.content,
      redFlag: m.redFlag,
      createdAt: m.createdAt.toISOString(),
    }));
  });
}
