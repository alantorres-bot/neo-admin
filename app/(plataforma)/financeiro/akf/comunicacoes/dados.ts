// Leituras da Central de Comunicações da AKF (0190–0192). Só leitura, com o cliente do usuário (a RLS vale).
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ehTipoOperacao, montarEmailProrrogacao, montarEmailRepasse, type StatusOperacao, type TipoOperacao, type Unidade,
} from "@/lib/modulos/financeiro/akf/comunicacao";
import { ehStatusSolicitacao, montarEmailSolicitacao, tratamentoDe, type ItemEmail } from "@/lib/modulos/financeiro/akf/solicitacao";
import { emCentavos } from "@/lib/modulos/financeiro/recebiveis/carteira";
import { horaEmCuiaba, lerDestinatariosAkf, lerParametrosAkf, type DestinatarioAkf } from "../solicitacoes/dados";

const texto = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
const unidadeDe = (v: unknown): Unidade => (v === "contagem" ? "contagem" : "matriz");

export type ItemOperacao = ItemEmail & {
  id: string;
  tituloId: string;
  parteId: string | null;
  recebimentoId: string | null;
  clienteId: string | null;
  valorTituloCentavos: number;
  vencimentoNovo: string | null;
  justificativa: string | null;
  /** No repasse: data do depósito do cliente. */
  dataReferencia: string | null;
  ordem: number;
};

export type Repasse = {
  dataPrevista: string;
  valorPrevistoCentavos: number;
  contaId: string;
  conta: string;
  justificativaDiferenca: string | null;
  pedidoIsencao: boolean;
  dataRealizada: string | null;
  valorRealizadoCentavos: number | null;
  justificativaRealizado: string | null;
  realizadoEm: string | null;
  realizadoPorNome: string | null;
  temComprovante: boolean;
};

export type AnexoOperacao = { id: string; nome: string; tipo: string | null; enviadoEm: string };

export type Operacao = {
  id: string;
  numero: number;
  data: string;
  tipo: TipoOperacao;
  status: StatusOperacao;
  unidade: Unidade | null;
  observacao: string | null;
  motivo: string | null;
  cancelarBoleto: boolean;
  assunto: string | null;
  corpo: string | null;
  rascunhoGmail: string | null;
  remetente: string | null;
  destinatario: string | null;
  cc: string | null;
  criadoEm: string;
  criadoPorNome: string | null;
  solicitadaEm: string | null;
  solicitadaPorNome: string | null;
  enviadaEm: string | null;
  enviadaPorNome: string | null;
  respondidaEm: string | null;
  respondidaPorNome: string | null;
  respostaObs: string | null;
  custasCentavos: number | null;
  concluidaEm: string | null;
  concluidaPorNome: string | null;
  conclusaoObs: string | null;
  concluidaAutomatica: boolean;
  canceladaEm: string | null;
  canceladaPorNome: string | null;
  motivoCancelamento: string | null;
  itens: ItemOperacao[];
  totalCentavos: number;
  repasse: Repasse | null;
  anexos: AnexoOperacao[];
};

export async function lerOperacao(supabase: SupabaseClient, id: string): Promise<Operacao | null> {
  const [{ data: o, error }, { data: itens, error: erroItens }, { data: rp }, { data: anexos }] = await Promise.all([
    supabase.from("akf_vw_operacoes").select("*").eq("id", id).maybeSingle(),
    supabase.from("akf_operacao_titulos")
      .select("id, titulo_id, parte_id, recebimento_id, contraparte_id, documento, cliente_nome, vencimento, vencimento_novo, valor_titulo, valor_restante, valor_solicitado, parcial, sem_boleto, observacao, justificativa, data_referencia, ordem")
      .eq("operacao_id", id).order("ordem"),
    supabase.from("akf_vw_repasses").select("*").eq("operacao_id", id).maybeSingle(),
    supabase.from("anexos").select("id, nome_arquivo, tipo, enviado_em").eq("referencia_tabela", "akf_operacoes").eq("referencia_id", id).order("enviado_em"),
  ]);
  if (error) throw new Error(`Falha ao ler a operação: ${error.message}`);
  if (erroItens) throw new Error(`Falha ao ler os títulos da operação: ${erroItens.message}`);
  // Excluída da lista (0133) some das telas; continua no banco.
  if (!o || o.excluida_em || !ehStatusSolicitacao(o.status as string) || !ehTipoOperacao(o.tipo as string)) return null;
  const { data: cab } = await supabase.from("akf_operacoes").select("cancelar_boleto").eq("id", id).maybeSingle();
  const lista: ItemOperacao[] = (itens ?? []).map((i) => ({
    id: i.id as string, tituloId: i.titulo_id as string, parteId: (i.parte_id as string | null) ?? null, recebimentoId: (i.recebimento_id as string | null) ?? null,
    clienteId: (i.contraparte_id as string | null) ?? null, documento: i.documento as string, cliente: i.cliente_nome as string,
    vencimento: i.vencimento as string, vencimentoNovo: (i.vencimento_novo as string | null) ?? null,
    valorTituloCentavos: emCentavos(i.valor_titulo as number | string), valorRestanteCentavos: emCentavos(i.valor_restante as number | string),
    valorSolicitadoCentavos: emCentavos(i.valor_solicitado as number | string), parcial: !!i.parcial, semBoleto: !!i.sem_boleto,
    observacao: texto(i.observacao), justificativa: texto(i.justificativa), dataReferencia: (i.data_referencia as string | null) ?? null, ordem: Number(i.ordem),
  }));
  return {
    id: o.id as string, numero: Number(o.numero), data: o.data as string, tipo: o.tipo as TipoOperacao, status: o.status as StatusOperacao,
    unidade: o.unidade ? unidadeDe(o.unidade) : null, observacao: texto(o.observacao), motivo: texto(o.motivo), cancelarBoleto: cab?.cancelar_boleto !== false,
    assunto: texto(o.assunto), corpo: texto(o.corpo), rascunhoGmail: texto(o.rascunho_gmail), remetente: texto(o.remetente),
    destinatario: texto(o.destinatario), cc: texto(o.cc),
    criadoEm: o.criado_em as string, criadoPorNome: texto(o.criado_por_nome),
    solicitadaEm: texto(o.solicitada_em), solicitadaPorNome: texto(o.solicitada_por_nome),
    enviadaEm: texto(o.enviada_em), enviadaPorNome: texto(o.enviada_por_nome),
    respondidaEm: texto(o.respondida_em), respondidaPorNome: texto(o.respondida_por_nome), respostaObs: texto(o.resposta_obs),
    custasCentavos: o.custas === null || o.custas === undefined ? null : emCentavos(o.custas as number | string),
    concluidaEm: texto(o.concluida_em), concluidaPorNome: texto(o.concluida_por_nome), conclusaoObs: texto(o.conclusao_obs), concluidaAutomatica: !!o.concluida_automatica,
    canceladaEm: texto(o.cancelada_em), canceladaPorNome: texto(o.cancelada_por_nome), motivoCancelamento: texto(o.motivo_cancelamento),
    itens: lista, totalCentavos: lista.reduce((s, i) => s + i.valorSolicitadoCentavos, 0),
    repasse: rp ? {
      dataPrevista: rp.data_prevista as string, valorPrevistoCentavos: emCentavos(rp.valor_previsto as number | string), contaId: rp.conta_id as string,
      conta: [rp.conta_descricao, rp.conta_agencia ? `Ag. ${rp.conta_agencia}` : null, rp.conta_numero ? `C/C ${rp.conta_numero}` : null].filter(Boolean).join(" - "),
      justificativaDiferenca: texto(rp.justificativa_diferenca), pedidoIsencao: !!rp.pedido_isencao,
      dataRealizada: (rp.data_realizada as string | null) ?? null,
      valorRealizadoCentavos: rp.valor_realizado === null ? null : emCentavos(rp.valor_realizado as number | string),
      justificativaRealizado: texto(rp.justificativa_realizado), realizadoEm: texto(rp.realizado_em), realizadoPorNome: texto(rp.realizado_por_nome),
      temComprovante: !!rp.tem_comprovante,
    } : null,
    anexos: (anexos ?? []).map((a) => ({ id: a.id as string, nome: a.nome_arquivo as string, tipo: (a.tipo as string | null) ?? null, enviadoEm: a.enviado_em as string })),
  };
}

export type LinhaOperacao = {
  id: string; numero: number; data: string; tipo: TipoOperacao; status: StatusOperacao; unidade: Unidade | null; itens: number; totalCentavos: number;
  clientes: string | null; documentos: string | null; criadoPorNome: string | null; enviadaEm: string | null;
};

export type FiltrosOperacoes = {
  tipo: TipoOperacao | null; status: StatusOperacao | null; unidade: Unidade | null; busca: string; de: string | null; ate: string | null; pagina: number; porPagina: number;
};

export async function listarOperacoes(supabase: SupabaseClient, f: FiltrosOperacoes): Promise<{ linhas: LinhaOperacao[]; total: number }> {
  let consulta = supabase.from("akf_vw_operacoes")
    .select("id, numero, data, tipo, status, unidade, itens, total, clientes, documentos, criado_por_nome, enviada_em", { count: "exact" })
    .is("excluida_em", null)
    .order("numero", { ascending: false })
    .range((f.pagina - 1) * f.porPagina, f.pagina * f.porPagina - 1);
  if (f.tipo) consulta = consulta.eq("tipo", f.tipo);
  if (f.status) consulta = consulta.eq("status", f.status);
  if (f.unidade) consulta = consulta.eq("unidade", f.unidade);
  if (f.de) consulta = consulta.gte("data", f.de);
  if (f.ate) consulta = consulta.lte("data", f.ate);
  const termo = f.busca.replace(/[%,()*]/g, " ").trim();
  if (termo) consulta = consulta.or(`clientes.ilike.*${termo}*,documentos.ilike.*${termo}*`);
  const { data, count, error } = await consulta;
  if (error) throw new Error(`Falha ao listar as comunicações: ${error.message}`);
  return {
    total: count ?? 0,
    linhas: (data ?? []).filter((l) => ehStatusSolicitacao(l.status as string) && ehTipoOperacao(l.tipo as string)).map((l) => ({
      id: l.id as string, numero: Number(l.numero), data: l.data as string, tipo: l.tipo as TipoOperacao, status: l.status as StatusOperacao,
      unidade: l.unidade ? unidadeDe(l.unidade) : null, itens: Number(l.itens), totalCentavos: emCentavos(l.total as number | string),
      clientes: texto(l.clientes), documentos: texto(l.documentos), criadoPorNome: texto(l.criado_por_nome), enviadaEm: texto(l.enviada_em),
    })),
  };
}

export type EmailPronto = { assunto: string; corpo: string; para: DestinatarioAkf[]; cc: string[]; contraparteNome: string | null };

/** O e-mail da operação como vai para o rascunho (a página mostra a prévia; a ação grava o mesmo texto). */
export async function montarEmailDaOperacao(supabase: SupabaseClient, op: Operacao, agora: Date = new Date()): Promise<EmailPronto> {
  const parametros = await lerParametrosAkf(supabase);
  const { contraparteNome, destinatarios } = await lerDestinatariosAkf(supabase, parametros.contraparteId);
  const tratamento = tratamentoDe(destinatarios.map((d) => d.nome));
  const hora = horaEmCuiaba(agora);
  const unidade = op.unidade ?? "matriz";
  const idsClientes = [...new Set(op.itens.map((i) => i.clienteId).filter((c): c is string => !!c))];
  const { data: cs } = op.tipo === "antecipacao" || idsClientes.length === 0 ? { data: [] } : await supabase.from("contrapartes").select("id, documento").in("id", idsClientes);
  const cnpj = new Map((cs ?? []).map((c) => [c.id as string, (c.documento as string | null) ?? null]));
  const cnpjDe = (i: ItemOperacao) => (i.clienteId ? cnpj.get(i.clienteId) ?? null : null);

  let email: { assunto: string; corpo: string };
  if (op.tipo === "prorrogacao") {
    email = montarEmailProrrogacao({
      data: op.data, hora, tratamento, unidade, motivo: op.motivo ?? "", cancelarBoleto: op.cancelarBoleto,
      itens: op.itens.map((i) => ({
        documento: i.documento, cliente: i.cliente, cnpj: cnpjDe(i), vencimento: i.vencimento, vencimentoNovo: i.vencimentoNovo ?? i.vencimento,
        valorCentavos: i.valorSolicitadoCentavos, parte: !!i.parteId, justificativa: i.justificativa,
      })),
    });
  } else if (op.tipo === "repasse" && op.repasse) {
    email = montarEmailRepasse({
      data: op.repasse.dataPrevista, hora, tratamento, unidade, valorRepasseCentavos: op.repasse.valorPrevistoCentavos, conta: op.repasse.conta,
      justificativaDiferenca: op.repasse.justificativaDiferenca, pedidoIsencao: op.repasse.pedidoIsencao, observacaoGeral: op.observacao,
      itens: op.itens.map((i) => ({
        documento: i.documento, cliente: i.cliente, cnpj: cnpjDe(i), valorTituloCentavos: i.valorTituloCentavos, dataDeposito: i.dataReferencia ?? op.data,
        valorRecebidoCentavos: i.valorSolicitadoCentavos, pendenteCentavos: i.valorRestanteCentavos, observacao: i.observacao,
      })),
    });
  } else {
    email = montarEmailSolicitacao({ itens: op.itens, data: op.data, hora, tratamento, observacaoSemBoleto: parametros.observacaoSemBoleto, observacaoGeral: op.observacao });
  }
  return { ...email, para: destinatarios, cc: parametros.copia, contraparteNome };
}

