/** Every exercise: search by English or Hindi name, filter by category. */
import { ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { Screen } from '../components/layout';
import { Chip, T } from '../components/ui';
import { CATEGORIES, exercises, type Category } from '../content/exercises';
import { equipmentLabel } from '../models/profile';

const CATEGORY_LABEL: Record<Category, string> = {
  warmup: 'Warm-up',
  lower: 'Lower body',
  upper: 'Upper body',
  core: 'Core',
  cardio: 'Cardio',
  mobility: 'Mobility',
};

export default function Library() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const q = query.trim().toLowerCase();
  const shown = exercises.filter(
    (e) => (!category || e.category === category) && (!q || e.name.toLowerCase().includes(q) || e.nameHi.toLowerCase().includes(q)),
  );
  return (
    <Screen title="Exercise library" subtitle={`${exercises.length} moves, each with step-by-step cues`} back fallback="/plan" width="wide">
      <div className="library-tools">
        <label className="search-field">
          <Search size={18} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search, e.g. squat or kursi"
            aria-label="Search exercises"
          />
        </label>
        <div className="row-flex wrap gap-s" role="group" aria-label="Category">
          <Chip label="All" selected={category === null} onClick={() => setCategory(null)} />
          {CATEGORIES.map((c) => (
            <Chip key={c} label={CATEGORY_LABEL[c]} selected={category === c} onClick={() => setCategory(category === c ? null : c)} />
          ))}
        </div>
      </div>
      <T v="small" className="mt-l mb-s" role="status">
        {shown.length === exercises.length ? `${shown.length} moves` : `${shown.length} of ${exercises.length} moves`}
      </T>
      {shown.length === 0 ? (
        <T v="body-medium" muted className="mt-l">
          No moves match “{query}”.
        </T>
      ) : (
        <ul className="exercise-grid">
          {shown.map((e) => (
            <li key={e.id}>
              <Link to={`/exercise/${e.id}`} className="exercise-card">
                <span className="grow" style={{ minWidth: 0 }}>
                  <T v="title-small" as="span" style={{ display: 'block' }}>
                    {e.name}
                  </T>
                  <T v="small" as="span" style={{ display: 'block' }}>
                    {e.nameHi}
                  </T>
                  <span className="tag-row">
                    <span className="tag">{CATEGORY_LABEL[e.category]}</span>
                    {e.equipment !== 'none' && <span className="tag">{equipmentLabel[e.equipment]}</span>}
                  </span>
                </span>
                <ChevronRight size={18} className="muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
