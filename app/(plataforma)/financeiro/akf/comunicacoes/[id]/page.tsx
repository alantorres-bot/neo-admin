import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COR_STATUS, diasProrrogados, ROTULO_STATUS, ROTULO_TIPO, ROTULO_UNIDADE } from "@/lib/modulos/financeiro/akf/comunicacao";
import { formatarReais, ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { hojeEmCuiaba } from "@/lib/nucleo/fila";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { corpoParaHtml } from "@/supabase/functions/_shared/akf-email";
import { lerOperacao, montarEmailDaOperacao } from "../dados";
import {
  BotaoCancelar, BotaoConcluir, BotaoExcluir, BotaoMarcarEnviada, BotaoRascunhoGmail, BotaoRegistrarResposta, BotaoRepasseRealizado, EnviarAnexo,
} from "./componentes";

export const metadata: Metadata = { title: "Comunicação com a AKF" };

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Cuiaba", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

export default async function PaginaOperacao({ params }: PageProps<"/financeiro/akf/comunicacoes/[id]">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro")) notFound();
  const podeOperar = temAcesso(sessao.acesso, "financeiro", "operador");
  const ehGestor = temAcesso(sessao.acesso, "financeiro", "gestor");

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await criarClienteServidor();
  const op = await lerOperacao(supabase, id);
  if (!op) notFound();

  // Em montagem: o e-mail é gerado agora (prévia do que vai para o rascunho). Depois: o texto gravado na hora do rascunho.
  const emMontagem = op.status === "rascunho";
  const previa = emMontagem ? await montarEmailDaOperacao(supabase, op) : null;
  const assunto = previa ? previa.assunto : op.assunto;
  const corpo = previa ? previa.corpo : op.corpo;
  const para = previa ? previa.para.map((d) => `${d.nome} <${d.email}>`).join(", ") : (op.destinatario ?? "—");
  const cc = previa ? previa.cc.join(", ") : (op.cc ?? "");
  const semDestinatario = !!previa && previa.para.length === 0;
  const aberta = ["rascunho", "solicitada", "enviada", "aprovada"].includes(op.status);
  const repasse = op.repasse;
  const titulo = op.tipo === "antecipacao" ? "Solicitação de antecipação" : op.tipo === "prorrogacao" ? "Solicitação de prorrogação" : op.tipo === "repasse" ? "Comunicação de repasse" : op.tipo === "boleto" ? "Solicitação de baixa de boleto" : ROTULO_TIPO[op.tipo];

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}><ArrowLeft /> Todas as comunicações</Button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {titulo} nº {op.numero}
            <Badge variant={COR_STATUS[op.status]}>{ROTULO_STATUS[op.status]}</Badge>
          </h1>
          <p className="text-sm text-muted-foreground">
            Data {formatarData(op.data)}{op.unidade ? ` · ${ROTULO_UNIDADE[op.unidade]}` : ""} · montada por {op.criadoPorNome ?? "—"} em {quando(op.criadoEm)}
            {op.solicitadaEm && <> · rascunho criado por {op.solicitadaPorNome ?? "—"} em {quando(op.solicitadaEm)}{op.remetente ? ` (${op.remetente})` : ""}</>}
            {op.enviadaEm && <> · enviada (confirmado por {op.enviadaPorNome ?? "—"}) em {quando(op.enviadaEm)}</>}
            {op.respondidaEm && <> · resposta registrada por {op.respondidaPorNome ?? "—"} em {quando(op.respondidaEm)}</>}
            {op.concluidaEm && <> · concluída {op.concluidaAutomatica ? "automaticamente" : `por ${op.concluidaPorNome ?? "—"}`} em {quando(op.concluidaEm)}</>}
            {op.canceladaEm && <> · cancelada por {op.canceladaPorNome ?? "—"} em {quando(op.canceladaEm)}</>}
          </p>
          {op.motivo && <p className="mt-1 text-sm"><strong>Motivo:</strong> {op.motivo}{op.tipo === "prorrogacao" && (op.cancelarBoleto ? " · pedir novo boleto" : " · sem boleto")}</p>}
          {op.tipo === "boleto" && op.observacao && <p className="mt-1 text-sm"><strong>Observação:</strong> {op.observacao}</p>}
          {op.respostaObs && <p className="mt-1 text-sm"><strong>Resposta da AKF:</strong> {op.respostaObs}</p>}
          {op.custasCentavos !== null && <p className="mt-1 text-sm"><strong>Custas informadas pela AKF:</strong> {formatarMoeda(op.custasCentavos)}</p>}
          {op.conclusaoObs && <p className="mt-1 text-sm"><strong>Conclusão:</strong> {op.conclusaoObs}</p>}
          {op.motivoCancelamento && <p className="mt-1 text-sm"><strong>Motivo do cancelamento:</strong> {op.motivoCancelamento}</p>}
        </div>
        {podeOperar && aberta && (
          <div className="flex flex-wrap gap-2">
            {op.status === "rascunho" && <BotaoRascunhoGmail id={op.id} desativado={semDestinatario} />}
            {op.status === "solicitada" && (
              <>
                <Button variant="outline" render={<a href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noreferrer" />}>Abrir rascunhos do Gmail</Button>
                <BotaoMarcarEnviada id={op.id} numero={op.numero} />
              </>
            )}
            {op.status === "enviada" && op.tipo !== "repasse" && <BotaoRegistrarResposta id={op.id} numero={op.numero} />}
            {(op.status === "enviada" || op.status === "aprovada") && op.tipo !== "repasse" && <BotaoConcluir id={op.id} numero={op.numero} />}
            {op.tipo === "repasse" && repasse && !repasse.realizadoEm && (
              <BotaoRepasseRealizado id={op.id} numero={op.numero} hoje={hojeEmCuiaba()} valorSugerido={formatarReais(repasse.valorPrevistoCentavos)} temComprovante={repasse.temComprovante} />
            )}
            {!(op.tipo === "repasse" && repasse?.realizadoEm) && <BotaoCancelar id={op.id} numero={op.numero} />}
          </div>
        )}
        {ehGestor && op.status === "cancelada" && <BotaoExcluir id={op.id} numero={op.numero} />}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader><CardDescription>{op.tipo === "repasse" ? "Total recebido" : op.tipo === "prorrogacao" ? "Total prorrogado" : op.tipo === "boleto" ? "Total a baixar" : "Total solicitado"}</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(op.totalCentavos)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">{op.itens.length} {op.itens.length === 1 ? "título" : "títulos"}</CardContent>
        </Card>
        {repasse ? (
          <>
            <Card size="sm">
              <CardHeader><CardDescription>Repasse informado</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(repasse.valorPrevistoCentavos)}</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground">{formatarData(repasse.dataPrevista)} · {repasse.conta}{repasse.justificativaDiferenca ? ` · diferença: ${repasse.justificativaDiferenca}` : ""}</CardContent>
            </Card>
            <Card size="sm">
              <CardHeader><CardDescription>Transferência</CardDescription><CardTitle className="text-xl tabular-nums">{repasse.valorRealizadoCentavos !== null ? formatarMoeda(repasse.valorRealizadoCentavos) : "Não registrada"}</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {repasse.realizadoEm ? `${formatarData(repasse.dataRealizada ?? "")} · registrada por ${repasse.realizadoPorNome ?? "—"}${repasse.justificativaRealizado ? ` · ${repasse.justificativaRealizado}` : ""}` : repasse.temComprovante ? "comprovante anexado" : "sem comprovante anexado"}
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            <Card size="sm">
              <CardHeader><CardDescription>Parciais / partes</CardDescription><CardTitle className="text-xl tabular-nums">{op.itens.filter((i) => i.parcial).length}</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground">{op.tipo !== "antecipacao" ? "parte antecipada em vez do título inteiro" : "valor menor que o que resta com a Neo"}</CardContent>
            </Card>
            <Card size="sm">
              <CardHeader><CardDescription>Sem boleto de factoring</CardDescription><CardTitle className="text-xl tabular-nums">{op.itens.filter((i) => i.semBoleto).length}</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground">operar 01 dia após o vencimento, sem boleto</CardContent>
            </Card>
          </>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-base font-bold">Títulos</h2>
        <div className="overflow-x-auto rounded-[3px] border border-grade">
          <Table className="cartoes">
            <TableHeader>
              <TableRow>
                <TableHead>Documento</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Vencimento</TableHead>
                {op.tipo === "prorrogacao" && <TableHead>Novo vencimento</TableHead>}
                {op.tipo === "repasse" && <TableHead>Depósito</TableHead>}
                <TableHead className="text-right">Valor do título</TableHead>
                <TableHead className="text-right">{op.tipo === "repasse" ? "Recebido" : op.tipo === "prorrogacao" ? "Valor prorrogado" : "Valor solicitado"}</TableHead>
                <TableHead>Observação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {op.itens.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-medium tabular-nums">
                    <Link href={`/financeiro/recebiveis/${i.tituloId}`} className="hover:underline">{i.documento}</Link>
                    {i.parcial && <Badge className="ml-1.5 bg-amber-100 text-amber-900">{op.tipo === "antecipacao" ? "Parcial" : op.tipo === "repasse" ? "Parcial" : "Parte"}</Badge>}
                    {i.semBoleto && <Badge variant="outline" className="ml-1.5">Sem boleto</Badge>}
                  </TableCell>
                  <TableCell className="max-w-72 truncate" title={i.cliente}>{i.clienteId ? <Link href={`/financeiro/recebiveis/clientes/${i.clienteId}`} className="hover:underline">{i.cliente}</Link> : i.cliente}</TableCell>
                  <TableCell className="tabular-nums">{formatarData(i.vencimento)}</TableCell>
                  {op.tipo === "prorrogacao" && (
                    <TableCell className="tabular-nums">{i.vencimentoNovo ? `${formatarData(i.vencimentoNovo)} (+${diasProrrogados(i.vencimento, i.vencimentoNovo)} dias)` : "—"}</TableCell>
                  )}
                  {op.tipo === "repasse" && <TableCell className="tabular-nums">{i.dataReferencia ? formatarData(i.dataReferencia) : "—"}</TableCell>}
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatarMoeda(i.valorTituloCentavos)}
                    {op.tipo === "repasse" && i.valorRestanteCentavos > 0 && <span className="block text-[11px]">pendente {formatarMoeda(i.valorRestanteCentavos)}</span>}
                    {op.tipo === "antecipacao" && i.valorRestanteCentavos !== i.valorTituloCentavos && <span className="block text-[11px]">restava {formatarMoeda(i.valorRestanteCentavos)}</span>}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatarMoeda(i.valorSolicitadoCentavos)}</TableCell>
                  <TableCell className="max-w-64 truncate text-muted-foreground" title={i.justificativa ?? i.observacao ?? undefined}>{i.justificativa ?? i.observacao ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold">Anexos</h2>
        {op.anexos.length === 0
          ? <p className="text-sm text-muted-foreground">Nenhum anexo.</p>
          : <ul className="text-sm">{op.anexos.map((a) => <li key={a.id}>{a.nome} <span className="text-muted-foreground">({a.tipo ?? "arquivo"}, {quando(a.enviadoEm)})</span></li>)}</ul>}
        {podeOperar && aberta && (
          <>
            <EnviarAnexo id={op.id} tipoPadrao={op.tipo === "repasse" ? "comprovante" : op.tipo === "antecipacao" ? "nota_fiscal" : "outro"} />
            <p className="text-xs text-muted-foreground">{emMontagem ? "Os anexos vão junto no rascunho do Gmail." : "O rascunho já foi criado: anexos novos ficam só no Neo Admin (anexe no Gmail também, se ainda não enviou)."}</p>
          </>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold">E-mail {emMontagem ? "(prévia do rascunho)" : "(como foi para o rascunho)"}</h2>
        {semDestinatario && <p className="text-sm text-destructive">Nenhum contato da AKF com e-mail e finalidade &quot;AKF&quot;. Cadastre em Configurações &gt; Contrapartes &gt; AKF Securitizadora.</p>}
        <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
          <dt className="font-medium text-muted-foreground">Para</dt><dd>{para || "—"}</dd>
          <dt className="font-medium text-muted-foreground">Cc</dt><dd>{cc || "—"}</dd>
          <dt className="font-medium text-muted-foreground">Assunto</dt><dd>{assunto ?? "—"}</dd>
        </dl>
        {/* Mesmo HTML que vai para o Gmail (todo o texto é escapado em corpoParaHtml). */}
        <div className="overflow-x-auto rounded-[3px] border border-grade bg-white p-4" dangerouslySetInnerHTML={{ __html: corpo ? corpoParaHtml(corpo, op.tipo) : "—" }} />
        <p className="text-xs text-muted-foreground">
          {emMontagem
            ? "A saudação (bom dia/boa tarde) é a da hora em que o rascunho for criado. O e-mail termina em “Atenciosamente,”; a assinatura é a do Gmail. O rascunho nasce na sua caixa, se você conectou o Gmail; senão, na caixa fixa do financeiro. Nada é enviado pelo Neo Admin."
            : "Texto gravado no momento em que o rascunho foi criado."}
        </p>
      </section>
    </div>
  );
}
