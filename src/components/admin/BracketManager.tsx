import { useMemo, useState } from 'react';
import { CalendarPlus, Eye, EyeOff, Link2Off, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import type { Bracket, CategoryId, KnockoutRound, KnockoutStage, KnockoutTie, Match, Team, TieSide } from '@/types';
import { MatchEditor, VENUES } from '@/components/admin/MatchEditor';
import { BracketBoard } from '@/components/standings/BracketBoard';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { StatusBadge } from '@/components/ui/Badges';
import { TeamCrest } from '@/components/ui/TeamCrest';
import { CATEGORIES, CATEGORY_BY_ID } from '@/config/site';
import { useLeagueStore } from '@/store/useLeagueStore';
import { useUiStore } from '@/store/useUiStore';
import { STAGES, STAGE_IDS, TEMPLATES, bracketOf, bracketView, buildTemplate, emptyRound, emptyTie, parseSide, sideValue, sortedRounds, stageMatchday, suggestedTemplate, tieCode, type TemplateId, type TieView } from '@/lib/bracket';
import { computeStandings } from '@/lib/standings';
import { ordinal, zoneBands } from '@/lib/zones';
import { cn, formatDateShort, toISODate, uid } from '@/lib/utils';

/** Admin: the final phase of each competition, built by hand (rounds, ties and who plays each side). */
export function BracketManager() {
  const category = useUiStore((s) => s.category);
  const setCategory = useUiStore((s) => s.setCategory);
  const toast = useUiStore((s) => s.toast);
  const brackets = useLeagueStore((s) => s.brackets);
  const teams = useLeagueStore((s) => s.teams);
  const matches = useLeagueStore((s) => s.matches);
  const saveBracket = useLeagueStore((s) => s.saveBracket);
  const deleteBracket = useLeagueStore((s) => s.deleteBracket);
  const upsertMatch = useLeagueStore((s) => s.upsertMatch);

  const bracket = bracketOf(brackets, category, false);
  const cat = CATEGORY_BY_ID[category];
  const catTeams = useMemo(() => teams.filter((t) => t.category === category).sort((a, b) => a.name.localeCompare(b.name, 'es')), [teams, category]);
  const table = useMemo(() => computeStandings(teams, matches, category), [teams, matches, category]);
  const view = useMemo(() => (bracket ? bracketView(bracket, teams, matches) : null), [bracket, teams, matches]);
  const views = useMemo(() => new Map((view?.rounds ?? []).flatMap((r) => r.ties.map((t) => [t.tie.id, t] as const))), [view]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const [template, setTemplate] = useState<TemplateId | null>(null);
  const [third, setThird] = useState(false);
  const [editing, setEditing] = useState<Match | null>(null);
  const [removing, setRemoving] = useState(false);

  const picked = template ?? suggestedTemplate(category);
  const bands = zoneBands(cat, Math.max(catTeams.length, 1));

  const save = (b: Bracket) => saveBracket(b);
  const patchRounds = (fn: (rounds: KnockoutRound[]) => KnockoutRound[]) => bracket && save({ ...bracket, rounds: fn(bracket.rounds) });
  const patchTie = (tieId: string, patch: Partial<KnockoutTie>) => patchRounds((rs) => rs.map((r) => ({ ...r, ties: r.ties.map((t) => (t.id === tieId ? { ...t, ...patch } : t)) })));
  /** Removing a tie: the later ties that waited for its winner or loser go back to «Per decidir». */
  const dropRefs = (rs: KnockoutRound[], gone: Set<string>) => {
    const fix = (s: TieSide): TieSide => ((s.kind === 'winner' || s.kind === 'loser') && gone.has(s.tieId) ? { kind: 'tbd' } : s);
    return rs.map((r) => ({ ...r, ties: r.ties.map((t) => ({ ...t, home: fix(t.home), away: fix(t.away) })) }));
  };
  const removeTie = (tieId: string) => patchRounds((rs) => dropRefs(rs.map((r) => ({ ...r, ties: r.ties.filter((t) => t.id !== tieId) })), new Set([tieId])));
  const removeRound = (roundId: string) => patchRounds((rs) => dropRefs(rs.filter((r) => r.id !== roundId), new Set(rs.find((r) => r.id === roundId)?.ties.map((t) => t.id) ?? [])));

  const create = () => {
    save(buildTemplate(category, picked, third));
    toast('Quadre creat. Revisa’l i publica’l quan vulguis.');
  };

  /** Puts the tie in the calendar as a real match (live scoreboard, events, MVP…). */
  const createMatch = (v: TieView) => {
    if (!bracket || !v.home.teamId || !v.away.teamId) return;
    const m: Match = {
      id: uid('m'),
      category,
      matchday: stageMatchday(bracket, matches, v.round.stage),
      stage: v.round.stage,
      homeTeamId: v.home.teamId,
      awayTeamId: v.away.teamId,
      homeScore: null,
      awayScore: null,
      status: 'scheduled',
      date: v.tie.date || toISODate(new Date()),
      time: v.tie.time || '18:00',
      venue: v.tie.venue || VENUES[0],
      events: [],
    };
    upsertMatch(m);
    patchTie(v.tie.id, { matchId: m.id });
    toast(`${v.code} afegit al calendari.`);
  };

  const usedStages = new Set(bracket?.rounds.map((r) => r.stage));
  const freeStages = STAGE_IDS.filter((s) => !usedStages.has(s));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="label">Competició</span>
          <select className="input !w-auto" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {bracket && (
          <>
            <button className={cn('ml-auto', bracket.published ? 'btn-ghost' : 'btn-gold')} onClick={() => save({ ...bracket, published: !bracket.published })} data-publish>
              {bracket.published ? <EyeOff size={16} /> : <Eye size={16} />} {bracket.published ? 'Amaga de la web' : 'Publica a la web'}
            </button>
            <button className="btn-danger" onClick={() => setRemoving(true)}>
              <Trash2 size={16} /> Esborra el quadre
            </button>
          </>
        )}
      </div>

      {!bracket && (
        <section className="card p-5" data-bracket-setup>
          <h3 className="flex items-center gap-2 text-xl">
            <Trophy size={20} className="text-amber-300" /> Prepara la fase final · {cat.short}
          </h3>
          <p className="mt-1 text-sm text-slate-400">
            Tria com comença i després ho pots canviar tot: rondes, eliminatòries i qui juga a cada costat (un equip, una posició de la taula o el guanyador d’una altra eliminatòria).
          </p>
          {bands.length > 0 && <p className="mt-2 text-xs text-slate-500">La taula diu: {bands.map((b) => b.legend).join(' · ')}</p>}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" aria-pressed={picked === t.id} onClick={() => setTemplate(t.id)} className={cn('rounded-2xl border p-3 text-left transition', picked === t.id ? 'border-amber-400 bg-amber-400/10' : 'border-white/10 hover:border-white/25')}>
                <span className="block text-sm font-bold text-white">
                  {t.label} {t.id === suggestedTemplate(category) && <span className="ml-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">Recomanat</span>}
                </span>
                <span className="mt-0.5 block text-xs text-slate-400">{t.hint}</span>
              </button>
            ))}
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={third} onChange={(e) => setThird(e.target.checked)} className="h-4 w-4 accent-amber-400" /> Afegeix el partit pel 3r i 4t lloc
          </label>
          <button className="btn-gold mt-4" onClick={create}>
            <Plus size={16} /> Crea el quadre
          </button>
        </section>
      )}

      {bracket && view && (
        <>
          <p className={cn('rounded-xl border px-3 py-2 text-sm', view.leagueOver ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/[0.03] text-slate-400')}>
            {view.leagueOver ? 'Fase de lliga acabada: les posicions ja són definitives.' : 'La fase de lliga encara es juga: les posicions de la taula són provisionals.'} {bracket.published ? 'El quadre és visible a la web (Classificació).' : 'El quadre encara no és a la web.'}
          </p>

          {sortedRounds(bracket).map((r) => (
            <section key={r.id} className="card p-5" data-round={r.stage}>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <select
                  className="input !w-auto font-display text-lg font-black uppercase"
                  value={r.stage}
                  aria-label="Ronda"
                  onChange={(e) => patchRounds((rs) => rs.map((x) => (x.id === r.id ? { ...x, stage: e.target.value as KnockoutStage } : x)))}
                >
                  {STAGE_IDS.filter((s) => s === r.stage || !usedStages.has(s)).map((s) => (
                    <option key={s} value={s}>
                      {STAGES[s].label}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-500">
                  {r.ties.length} {r.ties.length === 1 ? 'eliminatòria' : 'eliminatòries'}
                </span>
                <button className="btn-ghost ml-auto !py-2" onClick={() => patchRounds((rs) => rs.map((x) => (x.id === r.id ? { ...x, ties: [...x.ties, emptyTie()] } : x)))}>
                  <Plus size={15} /> Eliminatòria
                </button>
                <button className="btn-danger !py-2" onClick={() => removeRound(r.id)} aria-label={`Treu ${STAGES[r.stage].label}`}>
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {r.ties.map((t, _i, all) => {
                  // A team can only play one tie per round.
                  const seen = all.flatMap((x) => {
                    const xv = views.get(x.id);
                    return xv ? [xv.home.teamId, xv.away.teamId].filter((id): id is string => !!id) : [];
                  });
                  const dupes = new Set(seen.filter((id, i) => seen.indexOf(id) !== i));
                  const v = views.get(t.id);
                  return v ? (
                    <TieEditor
                      key={t.id}
                      v={v}
                      bracket={bracket}
                      teams={catTeams}
                      teamMap={teamMap}
                      positions={Math.max(table.length, 2)}
                      dupes={dupes}
                      onSide={(which, side) => patchTie(t.id, { [which]: side })}
                      onPatch={(patch) => patchTie(t.id, patch)}
                      onRemove={() => removeTie(t.id)}
                      onCreate={() => createMatch(v)}
                      onEdit={() => v.match && setEditing(v.match)}
                      onUnlink={() => patchTie(t.id, { matchId: undefined, penaltyWinner: undefined, penalties: undefined })}
                    />
                  ) : null;
                })}
              </div>
            </section>
          ))}

          {freeStages.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Afegeix una ronda</span>
              {freeStages.map((s) => (
                <button key={s} className="btn-ghost !py-2" onClick={() => patchRounds((rs) => [...rs, emptyRound(s)])}>
                  <Plus size={14} /> {STAGES[s].label}
                </button>
              ))}
            </div>
          )}

          <section className="card p-5">
            <h3 className="mb-4 text-xl">Així es veu a la web</h3>
            <BracketBoard bracket={bracket} teams={teams} matches={matches} />
          </section>
        </>
      )}

      {editing && <MatchEditor key={editing.id} initial={editing} isNew={false} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={removing}
        title="Esborra el quadre"
        message="S’esborrarà el quadre de la fase final d’aquesta competició. Els partits que ja són al calendari es queden (amb el resultat)."
        confirmLabel="Esborra"
        onConfirm={() => {
          deleteBracket(category);
          setRemoving(false);
          toast('Quadre esborrat.');
        }}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
}

interface TieEditorProps {
  v: TieView;
  bracket: Bracket;
  teams: Team[];
  teamMap: Map<string, Team>;
  positions: number;
  /** Teams that appear in more than one tie of this round. */
  dupes: Set<string>;
  onSide: (which: 'home' | 'away', side: TieSide) => void;
  onPatch: (patch: Partial<KnockoutTie>) => void;
  onRemove: () => void;
  onCreate: () => void;
  onEdit: () => void;
  onUnlink: () => void;
}

function TieEditor({ v, bracket, teams, teamMap, positions, dupes, onSide, onPatch, onRemove, onCreate, onEdit, onUnlink }: TieEditorProps) {
  const t = v.tie;
  const m = v.match;
  // Ties of earlier rounds can feed this one.
  const order = STAGES[v.round.stage].order;
  const earlier = sortedRounds(bracket)
    .filter((r) => STAGES[r.stage].order < order)
    .flatMap((r) => r.ties.map((x) => ({ id: x.id, code: tieCode(bracket, x.id) })));
  const resolved = { home: v.home.teamId, away: v.away.teamId };
  const draw = m?.status === 'finished' && m.homeScore === m.awayScore;

  const sideSelect = (which: 'home' | 'away') => {
    const s = t[which];
    const sv = v[which];
    const team = sv.teamId ? teamMap.get(sv.teamId) : undefined;
    return (
      <div className="flex items-center gap-2.5">
        {team ? <TeamCrest team={team} size={30} className="shrink-0" /> : <span className="grid h-[34px] w-[30px] shrink-0 place-items-center rounded-lg border border-dashed border-white/20 text-xs font-black text-slate-500">?</span>}
        <div className="min-w-0 flex-1">
          <select className="input !py-2 text-sm" value={sideValue(s)} disabled={!!m} onChange={(e) => onSide(which, parseSide(e.target.value))} aria-label={which === 'home' ? 'Equip local' : 'Equip visitant'}>
            <option value="tbd">Per decidir</option>
            <optgroup label="Posició a la taula">
              {Array.from({ length: positions }, (_, i) => (
                <option key={i} value={`seed:${i + 1}`}>
                  {ordinal(i + 1)} classificat
                </option>
              ))}
            </optgroup>
            {earlier.length > 0 && (
              <optgroup label="Guanyador de">
                {earlier.map((x) => (
                  <option key={x.id} value={`winner:${x.id}`}>
                    Guanyador {x.code}
                  </option>
                ))}
              </optgroup>
            )}
            {earlier.length > 0 && (
              <optgroup label="Perdedor de">
                {earlier.map((x) => (
                  <option key={x.id} value={`loser:${x.id}`}>
                    Perdedor {x.code}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Equip">
              {teams.map((x) => (
                <option key={x.id} value={`team:${x.id}`}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          </select>
          {sv.teamId && dupes.has(sv.teamId) && <p className="mt-1 text-[11px] font-bold text-amber-300">Aquest equip ja juga una altra eliminatòria d’aquesta ronda</p>}
          {s.kind !== 'team' && s.kind !== 'tbd' && (
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {team ? (
                <>
                  → <span className="font-bold text-slate-300">{team.name}</span>
                  {sv.provisional && ' (provisional)'}
                </>
              ) : (
                'Encara no se sap'
              )}
            </p>
          )}
        </div>
        {m && m.status !== 'scheduled' && <span className="w-7 shrink-0 text-right font-display text-2xl font-black tabular-nums text-white">{which === 'home' ? m.homeScore : m.awayScore}</span>}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3" data-tie={v.code}>
      <div className="mb-3 flex items-center gap-2">
        <span className="rounded-lg bg-amber-400/15 px-2 py-1 font-display text-sm font-black text-amber-300">{v.code}</span>
        {m ? <StatusBadge status={m.status} minute={m.liveMinute} /> : <span className="text-xs text-slate-500">Encara no és al calendari</span>}
        {v.winnerId && <span className="truncate text-xs font-bold text-amber-200">Passa: {teamMap.get(v.winnerId)?.shortName}</span>}
        <button className="ml-auto rounded-lg p-1.5 text-slate-500 transition hover:bg-red-500/15 hover:text-red-300" onClick={onRemove} aria-label={`Treu ${v.code}`}>
          <Trash2 size={15} />
        </button>
      </div>
      <div className="space-y-2">
        {sideSelect('home')}
        {sideSelect('away')}
      </div>

      {!m ? (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-3">
          <input type="date" className="input !py-2 text-sm" value={t.date ?? ''} onChange={(e) => onPatch({ date: e.target.value || undefined })} aria-label="Data" />
          <input type="time" className="input !py-2 text-sm" value={t.time ?? ''} onChange={(e) => onPatch({ time: e.target.value || undefined })} aria-label="Hora" />
          <select className="input col-span-2 !py-2 text-sm" value={t.venue ?? VENUES[0]} onChange={(e) => onPatch({ venue: e.target.value })} aria-label="Pavelló">
            {VENUES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button className="btn-gold col-span-2 !py-2" disabled={!resolved.home || !resolved.away || resolved.home === resolved.away} onClick={onCreate} title={!resolved.home || !resolved.away ? 'Primer han de quedar clars els dos equips' : undefined}>
            <CalendarPlus size={15} /> Afegeix-lo al calendari
          </button>
          {(v.home.provisional || v.away.provisional) && resolved.home && resolved.away && <p className="col-span-2 text-[11px] text-amber-200/80">Compte: els equips encara són provisionals (la lliga no ha acabat).</p>}
        </div>
      ) : (
        <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3">
          <p className="text-xs text-slate-400">
            Al calendari: {formatDateShort(m.date)} · {m.time} · {m.venue}
          </p>
          {draw && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-2">
              <span className="text-xs font-bold text-amber-200">Empat: qui passa per penals?</span>
              <select className="input !w-auto !py-1.5 text-sm" value={t.penaltyWinner ?? ''} onChange={(e) => onPatch({ penaltyWinner: (e.target.value || undefined) as KnockoutTie['penaltyWinner'] })} aria-label="Guanyador als penals">
                <option value="">Tria…</option>
                <option value="home">{teamMap.get(m.homeTeamId)?.name}</option>
                <option value="away">{teamMap.get(m.awayTeamId)?.name}</option>
              </select>
              <input className="input !w-24 !py-1.5 text-sm" placeholder="4-3" value={t.penalties ?? ''} onChange={(e) => onPatch({ penalties: e.target.value || undefined })} aria-label="Resultat dels penals" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost !py-2" onClick={onEdit}>
              <Pencil size={15} /> Resultat i detalls
            </button>
            <button className="btn-ghost !py-2" onClick={onUnlink} title="El partit es queda al calendari però surt del quadre">
              <Link2Off size={15} /> Desenllaça
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
