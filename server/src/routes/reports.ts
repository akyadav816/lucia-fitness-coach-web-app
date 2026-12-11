/** Weekly progress report: the numbers for one Monday–Sunday week plus Lucia's note. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { currentUser } from '../auth/security';
import type { AppContext } from '../context';
import { HttpError, parse } from '../http/errors';
import { computeWeek, luciaNote } from '../reports/weekly';
import { addDays, isValidDay, mondayOf, todayIst, weekday } from '../time';

const Query = z.object({ weekStart: z.string().optional() });

export function reportRoutes(app: FastifyInstance, { db, services }: AppContext): void {
  /** ?weekStart=yyyy-mm-dd (a Monday). Default: the last finished week. */
  app.get('/me/reports/weekly', async (req) => {
    const user = await currentUser(db, req);
    const { weekStart } = parse(Query, req.query);
    const today = todayIst();
    const thisMonday = mondayOf(today);
    const start = weekStart ?? addDays(thisMonday, -7);
    if (!isValidDay(start) || weekday(start) !== 0) throw new HttpError(422, 'weekStart must be a Monday');
    if (start > thisMonday || start < addDays(thisMonday, -7 * 52)) throw new HttpError(422, 'weekStart out of range');
    const stats = await computeWeek(db, user, start, today);
    const [note, noteSource] = await luciaNote(db, user, stats, services.reportWriter());
    return { ...stats, note, noteSource };
  });
}
