import { describe, expect, it } from 'vitest';
import {
  editionId,
  correctionError,
  needsCorrection,
  newEdition,
  validateEdition,
  matchTiming,
  clockPause,
  clockResume,
  clockSet,
  matchClock,
  matchMinute,
  parseClock,
  DEFAULT_MEDAL_RULES,
  DEFAULT_SCORING,
  bracketOrder,
  buildTournament,
  computeGroupStandings,
  computeMedals,
  computeSuspensions,
  extractYouTubeId,
  isDirectFreeKick,
  isFoulLimitReached,
  matchFouls,
  matchTimeouts,
  qualificationOdds,
  resolveBracket,
  scorePrediction,
  validateFormat,
  type Match,
  type MatchEvent,
  type TournamentFormat,
} from './index';

const format = (over: Partial<TournamentFormat> = {}): TournamentFormat => ({
  teamCount: 8,
  groupCount: 2,
  advancePerGroup: 2,
  thirdPlaceMatch: true,
  matchDurationMin: 30,
  breakBetweenMatchesMin: 10,
  dayStartsAt: '08:00',
  ...over,
});

const teams = Array.from({ length: 8 }, (_, i) => ({ id: `t${i + 1}` }));

describe('scorePrediction', () => {
  it('pontua placar exato, vencedor+saldo, vencedor e erro', () => {
    expect(scorePrediction({ home: 2, away: 1, isJoker: false }, { home: 2, away: 1 }, DEFAULT_SCORING).points).toBe(10);
    expect(scorePrediction({ home: 3, away: 2, isJoker: false }, { home: 2, away: 1 }, DEFAULT_SCORING).points).toBe(7);
    expect(scorePrediction({ home: 1, away: 0, isJoker: false }, { home: 3, away: 1 }, DEFAULT_SCORING).points).toBe(5);
    expect(scorePrediction({ home: 0, away: 1, isJoker: false }, { home: 3, away: 1 }, DEFAULT_SCORING).points).toBe(0);
    expect(scorePrediction({ home: 1, away: 1, isJoker: false }, { home: 2, away: 2 }, DEFAULT_SCORING).points).toBe(7);
  });

  it('coringa dobra os pontos', () => {
    expect(scorePrediction({ home: 2, away: 1, isJoker: true }, { home: 2, away: 1 }, DEFAULT_SCORING).points).toBe(20);
  });
});

describe('buildTournament', () => {
  it('gera 2 grupos de 4 com semis, 3º lugar e final', () => {
    const result = buildTournament(format(), teams, 0);
    const byStage = (s: string) => result.matches.filter((m) => m.stage === s);
    expect(byStage('group')).toHaveLength(12);
    expect(byStage('semi').map((m) => m.feedsFrom)).toEqual([
      { home: '1A', away: '2B' },
      { home: '1B', away: '2A' },
    ]);
    expect(byStage('third_place')).toHaveLength(1);
    expect(result.matches.at(-1)?.code).toBe('F');
    expect(result.matches).toHaveLength(16);
    expect(result.endsAt).toBe(15 * 50 * 60_000 + 40 * 60_000);
  });

  it('nenhum time joga duas vezes seguidas na fase de grupos com 2 grupos', () => {
    const groupMatches = buildTournament(format(), teams, 0).matches.filter((m) => m.stage === 'group');
    for (let i = 1; i < groupMatches.length; i += 1) {
      const prev = groupMatches[i - 1]!;
      const curr = groupMatches[i]!;
      expect([curr.homeTeamId, curr.awayTeamId]).not.toContain(prev.homeTeamId);
      expect([curr.homeTeamId, curr.awayTeamId]).not.toContain(prev.awayTeamId);
    }
  });

  it('mata-mata direto com 8 times', () => {
    const result = buildTournament(format({ groupCount: 0, thirdPlaceMatch: false }), teams, 0);
    expect(result.matches.filter((m) => m.stage === 'quarter')).toHaveLength(4);
    expect(result.matches[0]?.homeTeamId).toBe('t1');
    expect(result.matches[0]?.awayTeamId).toBe('t8');
    expect(result.matches).toHaveLength(7);
  });

  it('valida formatos impossíveis', () => {
    expect(validateFormat(format({ groupCount: 3, advancePerGroup: 2 }), 9)).toMatch(/2, 4, 8 ou 16/);
    expect(validateFormat(format({ groupCount: 0 }), 6)).toMatch(/2, 4, 8 ou 16/);
    expect(validateFormat(format(), 8)).toBeNull();
  });

  it('ordem de chaveamento separa os cabeças de chave', () => {
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

function toMatches(fmt: TournamentFormat): Match[] {
  const built = buildTournament(fmt, teams, 0);
  return built.matches.map((m, i) => ({
    ...m,
    id: `m${i}`,
    tournamentId: 't',
    home: m.homeTeamId ? snap(m.homeTeamId) : null,
    away: m.awayTeamId ? snap(m.awayTeamId) : null,
    status: 'scheduled',
    period: 1,
    clockStartedAt: null,
    score: { home: 0, away: 0 },
    penalties: null,
    finishedAt: null,
  }));
}

const snap = (id: string) => ({ id, name: id, shortName: id, logoUrl: '', primaryColor: '#000' });

describe('standings e chaveamento', () => {
  const built = buildTournament(format(), teams, 0);
  const groupTeams = teams.map((t) => ({ ...snap(t.id), group: built.groups[t.id] ?? null }));

  it('classifica e preenche as semifinais quando os grupos terminam', () => {
    const matches = toMatches(format());
    for (const m of matches.filter((x) => x.stage === 'group')) {
      m.status = 'finished';
      m.score = { home: Number(m.homeTeamId!.slice(1)) % 3, away: 0 };
    }
    const table = computeGroupStandings(groupTeams, matches);
    expect(Object.keys(table)).toEqual(['A', 'B']);
    expect(table.A).toHaveLength(4);
    const assignments = resolveBracket(groupTeams, matches);
    const semiIds = matches.filter((m) => m.stage === 'semi').map((m) => m.id);
    expect(assignments.filter((a) => semiIds.includes(a.matchId))).toHaveLength(4);
  });

  it('não preenche semis enquanto o grupo não termina', () => {
    const matches = toMatches(format());
    matches[0]!.status = 'finished';
    expect(resolveBracket(groupTeams, matches)).toHaveLength(0);
  });

  it('chance de classificação soma 100% por vaga', () => {
    const matches = toMatches(format());
    const odds = qualificationOdds(groupTeams, matches, 2, 500);
    const total = Object.values(odds).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(380);
    expect(total).toBeLessThan(420);
  });
});

describe('computeMedals', () => {
  it('atribui níveis e distinções', () => {
    const awards = computeMedals(
      [
        { uid: 'a', kaleoPoints: 1000, bolaoRank: 1, checkins: 8, exactScores: 4, linkedTeamId: null },
        { uid: 'b', kaleoPoints: 750, bolaoRank: 10, checkins: 2, exactScores: 1, linkedTeamId: 't1' },
        { uid: 'c', kaleoPoints: 450, bolaoRank: 20, checkins: 0, exactScores: 0, linkedTeamId: 't2' },
        { uid: 'd', kaleoPoints: 10, bolaoRank: null, checkins: 0, exactScores: 0, linkedTeamId: null },
      ],
      { ...DEFAULT_MEDAL_RULES, legendaryTopBolao: 1 },
      't1',
    );
    const by = Object.fromEntries(awards.map((a) => [a.uid, a]));
    expect(by.a?.tier).toBe('legendary');
    expect(by.a?.distinctions).toEqual(['bolao_champion', 'most_loyal', 'best_predictor']);
    expect(by.b?.tier).toBe('gold');
    expect(by.b?.variant).toBe('athlete_champion');
    expect(by.c?.tier).toBe('silver');
    expect(by.c?.variant).toBe('athlete');
    expect(by.d?.tier).toBe('bronze');
  });
});

describe('extractYouTubeId', () => {
  it('extrai id e tempo inicial', () => {
    expect(extractYouTubeId('https://www.youtube.com/watch?v=y8e9RoHuEHY&t=31814')).toEqual({ id: 'y8e9RoHuEHY', start: 31814 });
    expect(extractYouTubeId('https://youtu.be/y8e9RoHuEHY')).toEqual({ id: 'y8e9RoHuEHY', start: null });
    expect(extractYouTubeId('https://www.youtube.com/live/y8e9RoHuEHY?si=abc')?.id).toBe('y8e9RoHuEHY');
    expect(extractYouTubeId('nada')).toBeNull();
  });
});

describe('cronômetro da partida', () => {
  const base = { status: 'live' as const, period: 1 as const, clockStartedAt: 1_000_000, clockElapsedMs: 0, clockRunning: true };

  it('conta o tempo enquanto roda e congela quando pausa', () => {
    expect(matchClock(base, 15, 1_000_000 + 125_000).label).toBe('02:05');
    const paused = { ...base, ...clockPause(base, 1_000_000 + 125_000) };
    expect(paused.clockRunning).toBe(false);
    expect(matchClock(paused, 15, 9_999_999).label).toBe('02:05');
    const resumed = { ...paused, ...clockResume(paused, 2_000_000) };
    expect(matchClock(resumed, 15, 2_000_000 + 10_000).label).toBe('02:15');
  });

  it('o 2º tempo começa no meio do jogo e o minuto do lance acompanha', () => {
    const second = { ...base, period: 2 as const, ...clockSet(0, true, 5_000_000) };
    const clock = matchClock(second, 15, 5_000_000 + 61_000);
    expect(clock.label).toBe('16:01');
    expect(clock.minute).toBe(17);
  });

  it('ajuste manual e leitura de mm:ss', () => {
    expect(parseClock('12:30')).toBe(750_000);
    expect(parseClock('7')).toBe(420_000);
    expect(parseClock('abc')).toBeNull();
    const set = { ...base, ...clockSet(750_000, false, 3_000_000) };
    expect(matchClock(set, 15, 4_000_000).label).toBe('12:30');
  });

  it('jogos antigos sem os campos novos continuam funcionando', () => {
    const legacy = { status: 'live' as const, period: 1 as const, clockStartedAt: 1_000_000 };
    expect(matchMinute(legacy, 15, 1_000_000 + 30_000)).toBe(1);
    expect(matchMinute({ ...legacy, status: 'halftime' }, 15, 2_000_000)).toBeNull();
  });
});

describe('tempo de jogo', () => {
  it('usa o padrão oficial do futsal quando nada foi configurado', () => {
    expect(matchTiming(null)).toEqual({ halfMin: 20, halftimeMin: 10, playMin: 40, matchSlotMin: 50 });
  });

  it('respeita metade e intervalo configurados e o cronograma soma tudo', () => {
    const format = { teamCount: 4, groupCount: 0, advancePerGroup: 1, thirdPlaceMatch: false, matchDurationMin: 40, halfDurationMin: 20, halftimeMin: 15, breakBetweenMatchesMin: 5, dayStartsAt: '08:00' };
    expect(matchTiming(format).matchSlotMin).toBe(55);
    const teams = ['A', 'B', 'C', 'D'].map((id) => ({ id, name: id, shortName: id, logoUrl: '', primaryColor: '#000' }));
    const built = buildTournament(format, teams, 0);
    expect(built.matches[1]!.kickoffAt - built.matches[0]!.kickoffAt).toBe(60 * 60_000);
  });

  it('torneios antigos só com a duração total continuam funcionando', () => {
    expect(matchTiming({ matchDurationMin: 30 }).halfMin).toBe(15);
  });
});

describe('nova edição', () => {
  const input = { name: ' Copa Kaleo 2027 ', season: 2027, edition: 5, eventDate: '2027-04-17', dayStartsAt: '08:00' };

  it('nasce na pré-Copa com o padrão do futsal e as regras padrão', () => {
    const t = newEdition(input);
    expect(t.name).toBe('Copa Kaleo 2027');
    expect(t.phase).toBe('pre');
    expect(matchTiming(t.format)).toEqual({ halfMin: 20, halftimeMin: 10, playMin: 40, matchSlotMin: 50 });
    expect(editionId(2027)).toBe('2027');
  });

  it('valida os campos antes de criar', () => {
    expect(validateEdition(input)).toBeNull();
    expect(validateEdition({ ...input, name: ' ' })).toMatch(/nome/);
    expect(validateEdition({ ...input, eventDate: '' })).toMatch(/data/);
  });
});

describe('correção de jogo encerrado', () => {
  it('só exige justificativa depois de encerrado', () => {
    expect(needsCorrection({ status: 'live' })).toBe(false);
    expect(needsCorrection({ status: 'halftime' })).toBe(false);
    expect(needsCorrection({ status: 'finished' })).toBe(true);
  });

  it('recusa justificativa curta, vazia ou longa demais', () => {
    expect(correctionError('')).not.toBeNull();
    expect(correctionError('   gol    ')).not.toBeNull();
    expect(correctionError('x'.repeat(301))).not.toBeNull();
    expect(correctionError('Súmula do árbitro: gol aos 18 não lançado')).toBeNull();
  });
});

describe('trava de chaveamento em jogos já iniciados', () => {
  const built = buildTournament(format(), teams, 0);
  const groupTeams = teams.map((t) => ({ ...snap(t.id), group: built.groups[t.id] ?? null }));

  it('não sobrescreve semifinal que já começou ou terminou', () => {
    const matches = toMatches(format());
    for (const m of matches.filter((x) => x.stage === 'group')) {
      m.status = 'finished';
      m.score = { home: Number(m.homeTeamId!.slice(1)) % 3, away: 0 };
    }
    const semi = matches.find((x) => x.stage === 'semi')!;
    semi.status = 'live';
    const assignments = resolveBracket(groupTeams, matches);
    expect(assignments.some((a) => a.matchId === semi.id)).toBe(false);
  });
});

describe('futsal: faltas e tempos técnicos', () => {
  it('retorna zeros para jogos antigos e identifica 5ª/6ª falta', () => {
    expect(matchFouls({})).toEqual({ p1: { home: 0, away: 0 }, p2: { home: 0, away: 0 } });
    expect(matchTimeouts({})).toEqual({ p1: { home: false, away: false }, p2: { home: false, away: false } });
    expect(isFoulLimitReached(4)).toBe(false);
    expect(isFoulLimitReached(5)).toBe(true);
    expect(isDirectFreeKick(5)).toBe(false);
    expect(isDirectFreeKick(6)).toBe(true);
  });
});

describe('suspensões disciplinares', () => {
  const card = (id: string, type: 'yellow' | 'red', playerId: string, teamId: string, createdAt: number): MatchEvent => ({
    id,
    type,
    minute: 10,
    period: 1,
    teamId,
    playerId,
    createdBy: 'm',
    createdAt,
    voided: false,
  });

  const baseMatches = [
    { id: 'm1', stage: 'group' as const, order: 1, status: 'finished' as const, homeTeamId: 't1', awayTeamId: 't2' },
    { id: 'm2', stage: 'group' as const, order: 2, status: 'finished' as const, homeTeamId: 't1', awayTeamId: 't3' },
    { id: 'm3', stage: 'semi' as const, order: 3, status: 'scheduled' as const, homeTeamId: 't1', awayTeamId: 't4' },
  ];

  it('suspende após 2 amarelos acumulados e marca pendurado com 1', () => {
    const oneYellow = computeSuspensions(baseMatches, { m1: [card('e1', 'yellow', 'p1', 't1', 1)] });
    expect(oneYellow.p1?.pendingYellow).toBe(true);
    expect(oneYellow.p1?.suspendedForMatchId).toBeNull();

    const twoYellows = computeSuspensions(baseMatches, {
      m1: [card('e1', 'yellow', 'p1', 't1', 1)],
      m2: [card('e2', 'yellow', 'p1', 't1', 2)],
    });
    expect(twoYellows.p1?.suspendedForMatchId).toBe('m3');
  });

  it('suspende no jogo seguinte por vermelho direto e cumpre após o jogo encerrar', () => {
    const redInM1 = computeSuspensions(baseMatches, { m1: [card('e1', 'red', 'p1', 't1', 1)] });
    expect(redInM1.p1?.suspendedForMatchId).toBeNull();
    const redInM2 = computeSuspensions(baseMatches, { m2: [card('e1', 'red', 'p1', 't1', 1)] });
    expect(redInM2.p1?.suspendedForMatchId).toBe('m3');
  });

  it('zera amarelos acumulados no mata-mata quando configurado', () => {
    const status = computeSuspensions(
      baseMatches,
      { m1: [card('e1', 'yellow', 'p1', 't1', 1)] },
      { yellowsForSuspension: 2, resetYellowsAtKnockout: true },
    );
    expect(status.p1?.pendingYellow).toBe(false);
  });
});
