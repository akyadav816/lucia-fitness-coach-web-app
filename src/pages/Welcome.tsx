/** First page for signed-out visitors: who Lucia is, the price up front, and one button to start. */
import { Dumbbell, Phone, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';

import { Button, IconBadge, LuciaAvatar, T } from '../components/ui';
import { APP_FULL_NAME, APP_NAME, APP_TAGLINE, COACH_NAME, PRICE_MONTHLY } from '../theme';

const POINTS: [LucideIcon, string][] = [
  [Phone, 'A daily check-in call in Hindi, English or Hinglish'],
  [UtensilsCrossed, 'Meals from home food, fasting days included'],
  [Dumbbell, 'Guided home workouts that grow with you'],
];

export default function Welcome() {
  useEffect(() => {
    document.title = APP_FULL_NAME;
  }, []);
  return (
    <main className="welcome">
      <div className="content">
        <LuciaAvatar size={76} glow />
        <T v="display" as="h1" className="mt-xl">
          {APP_NAME}
        </T>
        <T v="title-medium" color="var(--primary)">
          {APP_TAGLINE}
        </T>
        <T v="body" muted className="mt-l">
          She calls you every day, plans your Indian meals, trains you at home and tracks your progress. No logging.
        </T>
        <ul className="stack gap-m mt-xl" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {POINTS.map(([icon, text]) => (
            <li key={text} className="row-flex gap-m">
              <IconBadge icon={icon} size={38} />
              <T v="body-medium" as="span">
                {text}
              </T>
            </li>
          ))}
        </ul>
        <Button label="Get started" to="/sign-in" block className="mt-xl" style={{ minHeight: 56 }} />
        <T v="small" center className="mt-m">
          Free to start. {COACH_NAME} Coach is ₹{PRICE_MONTHLY}/month after a 7-day free trial. A reminder before any charge,
          cancel in one click.
        </T>
        <Button label="I already have an account" kind="text" to="/sign-in" className="mt-s" />
      </div>
      <div className="art" aria-hidden>
        <LuciaAvatar size={180} ring />
        <div className="bubble-demo" style={{ top: '18%', left: '10%' }}>
          Namaste Asha! You did 7,200 steps yesterday. Shabash! 🎉
        </div>
        <div className="bubble-demo" style={{ bottom: '22%', right: '8%' }}>
          Tuesday is your vrat day, so I've swapped in sabudana khichdi.
        </div>
        <div className="bubble-demo" style={{ bottom: '8%', left: '14%' }}>
          Ready for today's 20-minute workout?
        </div>
      </div>
    </main>
  );
}
