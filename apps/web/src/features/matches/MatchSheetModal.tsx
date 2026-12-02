import { Printer } from 'lucide-react';
import { STAGE_LABEL, activeEvents, matchFouls, type Match, type MatchEvent } from '@copa/shared';
import { Button, Modal } from '@/shared/ui';
import { formatDateTime } from '@/shared/utils/format';
import { eventLabel, slotName } from './components';

export function MatchSheetModal({
  open,
  onClose,
  match,
  events,
  tournamentName,
  showSignatures = true,
}: {
  open: boolean;
  onClose: () => void;
  match: Match;
  events: MatchEvent[];
  tournamentName: string;
  showSignatures?: boolean;
}) {
  const active = activeEvents(events);
  const fouls = matchFouls(match);
  const goals = active.filter((e) => e.type === 'goal' || e.type === 'penalty_goal' || e.type === 'own_goal');
  const cards = active.filter((e) => e.type === 'yellow' || e.type === 'red');
  const corrections = events.flatMap((e) => [e.correction, e.undoCorrection].filter((c): c is NonNullable<typeof c> => Boolean(c)).map((fix) => ({ event: e, fix })));

  return (
    <Modal open={open} onClose={onClose} title={`Súmula · ${match.code}`} wide>
      <div className="print-sheet flex flex-col gap-5 text-sm">
        <div className="flex items-center justify-between border-b border-gray-800 pb-4 print:border-gray-300">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-gray-400 print:text-gray-600">{tournamentName}</p>
            <h2 className="text-xl font-black text-white print:text-black">
              {slotName(match, 'home')} {match.score.home} × {match.score.away} {slotName(match, 'away')}
            </h2>
            {match.penalties && (
              <p className="text-xs text-gray-400 print:text-gray-700">
                Pênaltis: {match.penalties.home} × {match.penalties.away}
              </p>
            )}
          </div>
          <div className="text-right text-xs text-gray-400 print:text-gray-700">
            <p className="font-bold">
              {match.code} · {match.group ? `Grupo ${match.group}` : STAGE_LABEL[match.stage]}
            </p>
            <p>{formatDateTime(match.kickoffAt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-800 p-3 print:border-gray-300">
          <div>
            <p className="text-xs font-bold uppercase text-gray-400 print:text-gray-600">Faltas 1º tempo</p>
            <p className="font-bold text-white print:text-black">
              {match.home?.shortName ?? 'Casa'}: {fouls.p1.home} · {match.away?.shortName ?? 'Fora'}: {fouls.p1.away}
            </p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-gray-400 print:text-gray-600">Faltas 2º tempo</p>
            <p className="font-bold text-white print:text-black">
              {match.home?.shortName ?? 'Casa'}: {fouls.p2.home} · {match.away?.shortName ?? 'Fora'}: {fouls.p2.away}
            </p>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-gray-400 print:text-gray-600">Gols ({goals.length})</p>
          {goals.length === 0 ? (
            <p className="text-xs text-gray-500">Sem gols registrados.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {goals.map((g) => (
                <li key={g.id} className="flex justify-between border-b border-gray-800/60 py-1 print:border-gray-200">
                  <span>
                    {g.period}ºT · {g.minute}&apos; — {eventLabel(g)}
                  </span>
                  <span className="font-semibold text-gray-400 print:text-gray-700">
                    {g.teamId === match.homeTeamId ? match.home?.shortName : match.away?.shortName}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-gray-400 print:text-gray-600">Cartões ({cards.length})</p>
          {cards.length === 0 ? (
            <p className="text-xs text-gray-500">Sem cartões registrados.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {cards.map((c) => (
                <li key={c.id} className="flex justify-between border-b border-gray-800/60 py-1 print:border-gray-200">
                  <span>
                    {c.type === 'red' ? '🟥' : '🟨'} {c.period}ºT · {c.minute}&apos; — {c.playerName ?? 'Atleta'}
                  </span>
                  <span className="font-semibold text-gray-400 print:text-gray-700">
                    {c.teamId === match.homeTeamId ? match.home?.shortName : match.away?.shortName}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {match.mvp && (
          <p className="rounded-xl bg-gray-900 p-3 text-xs print:bg-gray-100 print:text-black">
            Craque do Jogo: <strong>{match.mvp.playerName}</strong>
          </p>
        )}

        {corrections.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-yellow-300 print:text-black">Correções pós-jogo</p>
            <ul className="flex flex-col gap-1 text-xs">
              {corrections.map(({ event, fix }) => (
                <li key={`${event.id}-${fix.action}`}>
                  {fix.action === 'undo' ? 'Desfeito' : 'Lançado'}: {eventLabel(event)} — “{fix.reason}” ({fix.byName})
                </li>
              ))}
            </ul>
          </div>
        )}

        {showSignatures && (
          <div className="mt-4 grid grid-cols-3 gap-4 pt-6 text-center text-xs text-gray-400 print:text-black">
            <div className="border-t border-gray-700 pt-2 print:border-black">Capitão {match.home?.shortName ?? 'Mandante'}</div>
            <div className="border-t border-gray-700 pt-2 print:border-black">Mesário / Árbitro</div>
            <div className="border-t border-gray-700 pt-2 print:border-black">Capitão {match.away?.shortName ?? 'Visitante'}</div>
          </div>
        )}
      </div>

      <div className="mt-6 flex justify-end gap-2 print:hidden">
        <Button variant="secondary" onClick={onClose}>Fechar</Button>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Imprimir / Salvar PDF
        </Button>
      </div>
    </Modal>
  );
}
