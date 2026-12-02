import { useEffect, useState } from 'react';
import { BarChart3, Printer, RefreshCw } from 'lucide-react';
import type { SponsorReport } from '@copa/shared';
import { useTournament } from '@/features/tournament/TournamentProvider';
import { api, errorMessage } from '@/shared/lib/api';
import { Button, Card, EmptyState, PageHeader, Skeleton, Stat, useToast } from '@/shared/ui';
import { formatDateTime } from '@/shared/utils/format';

export function SponsorReportAdmin() {
  const { tournamentId } = useTournament();
  const [report, setReport] = useState<SponsorReport | null>(null);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  const load = async () => {
    if (!tournamentId) return;
    setLoading(true);
    try {
      setReport(await api.getSponsorReport({ tournamentId }));
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [tournamentId]);

  if (!tournamentId) return <EmptyState title="Nenhuma edição ativa" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Relatório para patrocinadores"
        subtitle="Métricas consolidadas de público, engajamento e resgate de cupons"
        icon={<BarChart3 />}
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={loading} onClick={load}>
              Atualizar
            </Button>
            <Button icon={<Printer className="size-4" />} disabled={!report} onClick={() => window.print()}>
              Imprimir / PDF
            </Button>
          </div>
        }
      />

      {loading && !report ? (
        <Skeleton className="h-64" />
      ) : !report ? (
        <EmptyState title="Sem dados para exibir" description="Clique em Atualizar para gerar o relatório." />
      ) : (
        <div className="flex flex-col gap-6">
          <p className="text-xs text-gray-400">
            {report.tournamentName} · Gerado em {formatDateTime(report.generatedAt)}
          </p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Torcedores ativos" value={report.totalFans} />
            <Stat label="Check-ins na quadra" value={report.totalCheckins} />
            <Stat label="Palpites no bolão" value={report.totalPredictions} />
            <Stat
              label="Cupons resgatados"
              value={`${report.totalCouponsRedeemed}/${report.totalCouponsAvailable}`}
            />
          </div>

          <Card className="p-5">
            <h2 className="mb-3 font-black">Desempenho por patrocinador (Cupons)</h2>
            {report.coupons.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhum cupom cadastrado nesta edição.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-800 text-xs uppercase text-gray-400">
                      <th className="py-2 pr-3">Patrocinador</th>
                      <th className="py-2 pr-3">Oferta</th>
                      <th className="py-2 pr-3 text-right">Resgatados</th>
                      <th className="py-2 text-right">Conversão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60">
                    {report.coupons.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 pr-3 font-semibold">{c.sponsorName}</td>
                        <td className="py-2 pr-3 text-gray-300">{c.title}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {c.redeemedCount} / {c.totalCodes}
                        </td>
                        <td className="py-2 text-right font-bold tabular-nums">{c.conversionPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-black">Presença confirmada por jogo (Check-ins)</h2>
            {report.attendanceByMatch.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhum jogo cadastrado nesta edição.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {report.attendanceByMatch.map((m) => (
                  <div key={m.matchId} className="flex items-center justify-between rounded-xl border border-gray-800 bg-gray-950/60 px-3 py-2 text-sm">
                    <span>
                      <strong className="font-mono text-xs text-gray-400">{m.code}</strong> · {m.label}
                    </span>
                    <span className="font-black tabular-nums">{m.checkins}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
