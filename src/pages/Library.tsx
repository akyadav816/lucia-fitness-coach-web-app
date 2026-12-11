/** Every exercise, grouped by category. */
import { TopBar } from '../components/layout';
import { Card, Divider, Page, Row, T } from '../components/ui';
import { CATEGORIES, exercises } from '../content/exercises';

export default function Library() {
  return (
    <>
      <TopBar title="Exercise library" back fallback="/plan" />
      <Page>
        <T v="small">{exercises.length} moves</T>
        {CATEGORIES.map((cat) => {
          const list = exercises.filter((e) => e.category === cat);
          if (!list.length) return null;
          return (
            <section key={cat}>
              <T v="label" as="h2" muted className="mt-l mb-s" style={{ textTransform: 'uppercase', letterSpacing: 1 }}>
                {cat === 'warmup' ? 'Warm-up' : cat}
              </T>
              <Card>
                {list.map((e, i) => (
                  <div key={e.id}>
                    {i > 0 && <Divider inset={16} />}
                    <Row title={e.name} subtitle={e.nameHi} to={`/exercise/${e.id}`} />
                  </div>
                ))}
              </Card>
            </section>
          );
        })}
      </Page>
    </>
  );
}
