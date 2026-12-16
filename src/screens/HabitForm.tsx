import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Screen } from '../components/Screen';
import { Icon } from '../components/Icon';
import { BackLink, Section } from '../components/Bits';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { useToast } from '../components/Toast';
import { ErrorNotice } from '../components/States';
import { archiveHabit, countOptionDays, deleteHabit, moveOptionDays, saveHabit, setHabitSort } from '../api';
import { HABIT_COLORS, activeHabits, habitSwatches, useHabits } from '../lib/habits';
import { useWide } from '../lib/refs';
import { errorMessage, useBump } from '../lib/useQuery';
import type { Habit, HabitKind } from '../types';

interface DraftOption {
  key: string;
  id?: string;
  label: string;
  color: string;
}

let keySeq = 0;
const nextKey = () => `k${++keySeq}`;

function nextColor(used: string[]): string {
  return HABIT_COLORS.find((c) => !used.includes(c)) ?? HABIT_COLORS[used.length % HABIT_COLORS.length];
}

/** Name, type, options and colours of one habit. Used as a page on the phone and a panel on a laptop. */
export function HabitEditor({ habit, sortNext, onDone, onCancel }: { habit?: Habit; sortNext: number; onDone: () => void; onCancel?: () => void }) {
  const bump = useBump();
  const toast = useToast();
  const [name, setName] = useState(habit?.name ?? '');
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? 'check');
  const [color, setColor] = useState(habit?.color ?? HABIT_COLORS[0]);
  const [opts, setOpts] = useState<DraftOption[]>(() =>
    habit?.options.length
      ? habit.options.map((o) => ({ key: nextKey(), id: o.id, label: o.label, color: o.color }))
      : [
          { key: nextKey(), label: '', color: HABIT_COLORS[0] },
          { key: nextKey(), label: '', color: HABIT_COLORS[1] },
        ],
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [moves, setMoves] = useState<{ from: string; to: string }[]>([]);
  const [paletteFor, setPaletteFor] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ opt: DraftOption; days: number } | null>(null);
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const [busy, setBusy] = useState(false);

  const cleanOpts = opts.filter((o) => o.label.trim());
  const valid = name.trim().length > 0 && (kind === 'check' || cleanOpts.length >= 1);

  function patchOpt(key: string, patch: Partial<DraftOption>) {
    setOpts((os) => os.map((o) => (o.key === key ? { ...o, ...patch } : o)));
  }

  function dropOpt(o: DraftOption) {
    setOpts((os) => os.filter((x) => x.key !== o.key));
    if (o.id) setRemoved((r) => [...r, o.id!]);
  }

  async function askRemove(o: DraftOption) {
    if (!o.id) return dropOpt(o);
    try {
      const days = await countOptionDays(o.id);
      if (days === 0) dropOpt(o);
      else setAsking({ opt: o, days });
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      for (const m of moves) await moveOptionDays(m.from, m.to);
      await saveHabit(
        { id: habit?.id, name, kind, color: kind === 'options' ? cleanOpts[0]?.color ?? color : color, sort: habit?.sort ?? sortNext },
        cleanOpts.map((o) => ({ id: o.id, label: o.label, color: o.color })),
        removed,
      );
      bump();
      toast(habit ? 'Habit saved' : 'Habit added');
      onDone();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!habit) return;
    try {
      await archiveHabit(habit.id, true);
      bump();
      toast('Archived. Its history is kept.');
      onDone();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function remove() {
    if (!habit) return;
    try {
      await deleteHabit(habit.id);
      bump();
      toast('Habit deleted');
      onDone();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  const preview = kind === 'options' ? [0, 0, 2, 1, 0, -1, 0, 2, 0, 0] : [0, 0, -1, 0, 0, 0, -1, 0, 0, -1];
  const previewColor = (v: number) => (v < 0 ? 'var(--habit-empty)' : kind === 'check' ? color : (cleanOpts[v] ?? cleanOpts[0])?.color ?? 'var(--habit-empty)');

  return (
    <div className="habit-editor">
      <div className="group">
        <div className="group-body">
          <label className="row-input">
            <span className="row-label">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gym, Mood, Read 20 min" autoFocus={!habit} />
          </label>
          <div className="row-input">
            <span className="row-label">Type</span>
            <div className="segmented segmented-inline" role="radiogroup" aria-label="Type">
              <button role="radio" aria-checked={kind === 'check'} className={kind === 'check' ? 'on' : ''} onClick={() => setKind('check')}>
                Done / not done
              </button>
              <button role="radio" aria-checked={kind === 'options'} className={kind === 'options' ? 'on' : ''} onClick={() => setKind('options')}>
                Options
              </button>
            </div>
          </div>
        </div>
      </div>

      {kind === 'options' ? (
        <div className="group">
          <div className="group-header">Options · tap a colour to change it</div>
          <div className="group-body">
            {opts.map((o) => (
              <div key={o.key} className="habit-opt">
                <div className="habit-opt-row">
                  <button
                    className="habit-swatch habit-swatch-btn"
                    style={{ background: o.color }}
                    onClick={() => setPaletteFor(paletteFor === o.key ? null : o.key)}
                    aria-label={`Colour for ${o.label || 'option'}`}
                    aria-expanded={paletteFor === o.key}
                  />
                  <input className="habit-opt-input" value={o.label} onChange={(e) => patchOpt(o.key, { label: e.target.value })} placeholder="Option name" aria-label="Option name" />
                  <button className="icon-button icon-danger" onClick={() => void askRemove(o)} aria-label={`Delete ${o.label || 'option'}`}>
                    <Icon name="trash" size={18} />
                  </button>
                </div>
                {paletteFor === o.key ? (
                  <Palette
                    value={o.color}
                    onPick={(c) => {
                      patchOpt(o.key, { color: c });
                      setPaletteFor(null);
                    }}
                  />
                ) : null}
              </div>
            ))}
            <button className="row habit-add-opt" onClick={() => setOpts((os) => [...os, { key: nextKey(), label: '', color: nextColor(os.map((x) => x.color)) }])}>
              <Icon name="plus" size={18} strokeWidth={2.4} />
              Add option
            </button>
          </div>
          <div className="group-footer">Deleting an option that's been used asks whether to move those days to another option or clear them.</div>
        </div>
      ) : (
        <div className="group">
          <div className="group-header">Colour when done</div>
          <div className="group-body habit-pad">
            <Palette value={color} onPick={setColor} />
          </div>
        </div>
      )}

      <div className="group">
        <div className="group-header">Preview</div>
        <div className="group-body habit-pad">
          <div className="habit-preview">
            {preview.map((v, i) => (
              <span key={i} className="habit-cell" style={{ background: previewColor(v) }} />
            ))}
          </div>
        </div>
      </div>

      {habit ? (
        <div className="group">
          <div className="group-body">
            <button className="row row-center" onClick={() => void archive()}>
              Archive habit
            </button>
            <button className="row row-center row-danger" onClick={() => setConfirm('delete')}>
              Delete habit and its history
            </button>
          </div>
          <div className="group-footer">Archiving hides it but keeps its boxes. Deleting removes every logged day.</div>
        </div>
      ) : null}

      <div className="habit-editor-actions">
        {onCancel ? (
          <button className="button button-secondary" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button className="button button-primary button-block" onClick={() => void save()} disabled={!valid || busy}>
          {busy ? 'Saving…' : habit ? 'Save changes' : 'Add habit'}
        </button>
      </div>

      {confirm === 'delete' ? (
        <ConfirmSheet title={`Delete “${habit?.name}” and all its logged days?`} confirmLabel="Delete habit" danger onConfirm={() => void remove()} onCancel={() => setConfirm(null)} />
      ) : null}
      {asking ? (
        <div className="sheet-backdrop" onClick={() => setAsking(null)}>
          <div className="action-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="action-group">
              <div className="action-title">
                “{asking.opt.label}” is used on {asking.days} {asking.days === 1 ? 'day' : 'days'}. What should happen to them?
              </div>
              {opts
                .filter((o) => o.key !== asking.opt.key && o.id)
                .map((o) => (
                  <button
                    key={o.key}
                    className="action"
                    onClick={() => {
                      setMoves((m) => [...m, { from: asking.opt.id!, to: o.id! }]);
                      dropOpt(asking.opt);
                      setAsking(null);
                    }}
                  >
                    Move them to “{o.label}”
                  </button>
                ))}
              <button
                className="action action-danger"
                onClick={() => {
                  dropOpt(asking.opt);
                  setAsking(null);
                }}
              >
                Clear those days
              </button>
            </div>
            <button className="action action-cancel" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Palette({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="habit-palette" role="radiogroup" aria-label="Colour">
      {HABIT_COLORS.map((c) => (
        <button key={c} role="radio" aria-checked={c === value} className={`habit-swatch habit-swatch-btn ${c === value ? 'is-on' : ''}`} style={{ background: c }} onClick={() => onPick(c)} aria-label={c} />
      ))}
    </div>
  );
}

/** Phone: the edit page. */
export function HabitEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const habits = useHabits();
  const habit = id ? habits.data?.find((h) => h.id === id) : undefined;
  if (id && !habits.data) return null;
  return (
    <Screen
      title={id ? 'Edit habit' : 'New habit'}
      compact
      className="screen-form"
      left={
        <button className="nav-button" onClick={() => navigate(-1)}>
          Cancel
        </button>
      }
    >
      <main className="page form-page">
        {id && !habit ? <ErrorNotice message="This habit no longer exists." /> : <HabitEditor key={habit?.id ?? 'new'} habit={habit} sortNext={habits.data?.length ?? 0} onDone={() => navigate('/habits/manage', { replace: true })} />}
      </main>
    </Screen>
  );
}

/** List of habits: reorder, open, restore archived. On a laptop the editor sits beside the list. */
export function HabitsManage() {
  const wide = useWide();
  const navigate = useNavigate();
  const bump = useBump();
  const toast = useToast();
  const habits = useHabits();
  const [params, setParams] = useSearchParams();
  const active = activeHabits(habits.data);
  const archived = (habits.data ?? []).filter((h) => h.archived_at);
  const sel = params.get('edit');
  const selected = sel && sel !== 'new' ? active.find((h) => h.id === sel) : undefined;

  useEffect(() => {
    if (wide && !sel && active.length) setParams({ edit: active[0].id }, { replace: true });
  }, [wide, sel, active.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function move(i: number, dir: -1 | 1) {
    const ids = active.map((h) => h.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await setHabitSort(ids);
      bump();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function restore(h: Habit) {
    try {
      await archiveHabit(h.id, false);
      bump();
      toast(`${h.name} restored`);
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  const open = (id: string) => (wide ? setParams({ edit: id }) : navigate(`/habits/${id}`));
  const list = (
    <div className="stack-tight">
      <Section title="Active" action={<span className="muted habit-hint">Use the arrows to reorder</span>}>
        {active.length === 0 ? <div className="empty-line">No habits yet.</div> : null}
        {active.map((h, i) => (
          <div key={h.id} className={`habit-row ${wide && h.id === sel ? 'is-selected' : ''}`}>
            <span className="habit-reorder">
              <button className="icon-button" onClick={() => void move(i, -1)} disabled={i === 0} aria-label={`Move ${h.name} up`}>
                <Icon name="chevron-down" size={16} />
              </button>
              <button className="icon-button" onClick={() => void move(i, 1)} disabled={i === active.length - 1} aria-label={`Move ${h.name} down`}>
                <Icon name="chevron-down" size={16} />
              </button>
            </span>
            <button className="habit-row-main" onClick={() => open(h.id)}>
              <span className="item-main">
                <span className="item-title">{h.name}</span>
                <span className="item-meta">{h.kind === 'check' ? 'Done / not done' : `${h.options.length} options · ${h.options.map((o) => o.label).join(', ')}`}</span>
              </span>
              <span className="habit-legend-swatches">
                {habitSwatches(h).map((c, k) => (
                  <span key={k} className="habit-swatch habit-swatch-sm" style={{ background: c }} />
                ))}
              </span>
              <Icon name="chevron-right" size={18} />
            </button>
          </div>
        ))}
      </Section>
      {archived.length ? (
        <Section title="Archived">
          {archived.map((h) => (
            <div key={h.id} className="habit-row">
              <span className="item-main habit-archived">
                <span className="item-title">{h.name}</span>
                <span className="item-meta">History kept</span>
              </span>
              <button className="button button-small button-secondary" onClick={() => void restore(h)}>
                Restore
              </button>
            </div>
          ))}
        </Section>
      ) : null}
    </div>
  );

  return (
    <Screen
      title="Manage habits"
      left={<BackLink to="/habits" label="Habits" />}
      right={
        wide ? (
          <button className="nav-button nav-button-strong" onClick={() => setParams({ edit: 'new' })}>
            New habit
          </button>
        ) : (
          <Link to="/habits/new" className="nav-button nav-button-strong">
            New habit
          </Link>
        )
      }
    >
      <main className="page">
        {habits.error && !habits.data ? <ErrorNotice message={habits.error} onRetry={habits.reload} /> : null}
        {wide ? (
          <div className="two-col habit-manage">
            <div className="col-main">{list}</div>
            <aside className="col-side">
              {sel === 'new' || selected ? (
                <Section plain title={sel === 'new' ? 'New habit' : 'Edit habit'}>
                  <div>
                    <HabitEditor
                      key={sel ?? 'none'}
                      habit={selected}
                      sortNext={habits.data?.length ?? 0}
                      onDone={() => setParams({})}
                      onCancel={() => setParams({})}
                    />
                  </div>
                </Section>
              ) : null}
            </aside>
          </div>
        ) : (
          list
        )}
      </main>
    </Screen>
  );
}
