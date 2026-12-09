// Central de Comunicações da AKF (migrations 0190–0192): tipos, status e montagem dos e-mails de prorrogação e de repasse.
// Regras puras, testadas em comunicacao.test.ts. As linhas de título seguem COLUNAS_AKF (supabase/functions/_shared/akf-email.ts):
// o HTML do rascunho sai do próprio texto. Nenhum encargo é calculado aqui: custas e juros são só os que a AKF informar.
import { comPonto, dataBr, formatarReais, nomeCurto, numerarObs, saudacao, STATUS_SOLICITACAO, type StatusSolicitacao } from "./solicitacao";

export {
  COR_STATUS_SOLICITACAO as COR_STATUS, ehStatusSolicitacao as ehStatusOperacao, ROTULO_STATUS_SOLICITACAO as ROTULO_STATUS,
  STATUS_SOLICITACAO as STATUS_OPERACAO, type StatusSolicitacao as StatusOperacao,
} from "./solicitacao";

export const TIPOS_OPERACAO = ["antecipacao", "prorrogacao", "repasse", "relatorio_mensal", "boleto", "outra"] as const;
export type TipoOperacao = (typeof TIPOS_OPERACAO)[number];
export const ROTULO_TIPO: Record<TipoOperacao, string> = {
  antecipacao: "Antecipação",
  prorrogacao: "Prorrogação",
  repasse: "Repasse",
  relatorio_mensal: "Relatório mensal",
  boleto: "Baixa de boleto",
  outra: "Outra",
};

export const ehTipoOperacao = (v: string): v is TipoOperacao => (TIPOS_OPERACAO as readonly string[]).includes(v);
export const STATUS_ABERTOS: readonly StatusSolicitacao[] = STATUS_SOLICITACAO.filter((s) => ["rascunho", "solicitada", "enviada", "aprovada"].includes(s));

export const STATUS_RECEBIMENTO = ["recebido", "comunicado", "repassado", "cancelado"] as const;
export type StatusRecebimento = (typeof STATUS_RECEBIMENTO)[number];
export const ROTULO_STATUS_RECEBIMENTO: Record<StatusRecebimento, string> = {
  recebido: "Recebido",
  comunicado: "Comunicado",
  repassado: "Repassado",
  cancelado: "Cancelado",
};
export const FORMAS_RECEBIMENTO = ["pix", "ted", "boleto_neo", "deposito", "outra"] as const;
export type FormaRecebimento = (typeof FORMAS_RECEBIMENTO)[number];
export const ROTULO_FORMA: Record<FormaRecebimento, string> = { pix: "PIX", ted: "TED", boleto_neo: "Boleto da Neo", deposito: "Depósito", outra: "Outra" };

export type Unidade = "matriz" | "contagem";
export const ROTULO_UNIDADE: Record<Unidade, string> = { matriz: "Matriz", contagem: "Filial Contagem" };

/** "12345678000199" → "12.345.678/0001-99"; outro formato fica como veio; vazio → "—". */
export function cnpjFormatado(doc: string | null | undefined): string {
  const d = (doc ?? "").replace(/\D/g, "");
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return (doc ?? "").trim() || "—";
}

const plural = (n: number) => `${n} ${n === 1 ? "título" : "títulos"}`;
const cabecalho = (tratamento: string, hora: number) => [`${tratamento},`, "", saudacao(hora), ""];

// ------------------------------------------------------------------------------------------------------------ prorrogação

export type ItemProrrogacao = {
  documento: string;
  cliente: string;
  cnpj: string | null;
  vencimento: string;
  vencimentoNovo: string;
  valorCentavos: number;
  /** Parte antecipada (desdobramento) em vez do título inteiro. */
  parte: boolean;
  justificativa?: string | null;
};

export type DadosEmailProrrogacao = {
  itens: readonly ItemProrrogacao[];
  data: string;
  hora: number;
  tratamento: string;
  unidade: Unidade;
  motivo: string;
  cancelarBoleto: boolean;
};

export function linhaProrrogacao(i: ItemProrrogacao): string {
  return `NF ${i.documento} | ${i.cliente} | CNPJ ${cnpjFormatado(i.cnpj)} | Venc. ${dataBr(i.vencimento)} | Novo venc. ${dataBr(i.vencimentoNovo)} | R$ ${formatarReais(i.valorCentavos)}`;
}

/** Dias entre o vencimento atual e o novo (para a conferência na tela). */
export function diasProrrogados(vencimento: string, novo: string): number {
  return Math.round((Date.parse(`${novo}T12:00:00Z`) - Date.parse(`${vencimento}T12:00:00Z`)) / 86_400_000);
}

export function montarEmailProrrogacao(d: DadosEmailProrrogacao): { assunto: string; corpo: string } {
  const total = d.itens.reduce((s, i) => s + i.valorCentavos, 0);
  const um = d.itens.length === 1;
  const linhas = [...cabecalho(d.tratamento, d.hora), `Favor prorrogar ${um ? "o título abaixo" : "os títulos abaixo"} (${ROTULO_UNIDADE[d.unidade]}):`, ""];
  for (const i of d.itens) linhas.push(linhaProrrogacao(i));
  linhas.push(`Total: R$ ${formatarReais(total)} (${plural(d.itens.length)})`, "", `Motivo: ${comPonto(d.motivo)}`);
  if (d.cancelarBoleto) linhas.push(`Favor cancelar ${um ? "o boleto atual e emitir novo" : "os boletos atuais e emitir novos"} com o novo vencimento.`);
  const obs: string[] = [];
  for (const i of d.itens) {
    if (i.parte) obs.push(`NF ${i.documento} - Prorrogar só a parte antecipada (R$ ${formatarReais(i.valorCentavos)}).`);
    if (i.justificativa && i.justificativa.trim() !== "") obs.push(`NF ${i.documento} - ${comPonto(i.justificativa)}`);
  }
  if (obs.length > 0) linhas.push("", ...numerarObs(obs));
  linhas.push("", "Por gentileza, confirmem a prorrogação e informem os eventuais encargos.", "", "Atenciosamente,");
  const assunto = um ? `Prorrogação NF ${d.itens[0].documento} - ${nomeCurto(d.itens[0].cliente)}` : `PRORROGAÇÕES - ${dataBr(d.data)}`;
  return { assunto, corpo: linhas.join("\n") };
}

// -------------------------------------------------------------------------------------------------------- baixa de boleto

export type ItemBaixaBoleto = { documento: string; cliente: string; cnpj: string | null; vencimento: string; valorCentavos: number; parte: boolean };

export type DadosEmailBaixaBoleto = {
  itens: readonly ItemBaixaBoleto[];
  data: string;
  hora: number;
  tratamento: string;
  unidade: Unidade;
  observacao?: string | null;
};

export function linhaBaixaBoleto(i: ItemBaixaBoleto): string {
  return `NF ${i.documento} | ${i.cliente} | CNPJ ${cnpjFormatado(i.cnpj)} | Venc. ${dataBr(i.vencimento)} | R$ ${formatarReais(i.valorCentavos)}`;
}

/** Título vencido e não pago: pede a baixa do boleto na AKF antes do envio a cartório (0193). */
export function montarEmailBaixaBoleto(d: DadosEmailBaixaBoleto): { assunto: string; corpo: string } {
  const total = d.itens.reduce((s, i) => s + i.valorCentavos, 0);
  const um = d.itens.length === 1;
  const linhas = [
    ...cabecalho(d.tratamento, d.hora),
    um
      ? `Favor baixar o boleto do título abaixo (${ROTULO_UNIDADE[d.unidade]}), que não foi pago pelo cliente e será encaminhado a cartório:`
      : `Favor baixar os boletos dos títulos abaixo (${ROTULO_UNIDADE[d.unidade]}), que não foram pagos pelo cliente e serão encaminhados a cartório:`,
    "",
  ];
  for (const i of d.itens) linhas.push(linhaBaixaBoleto(i));
  linhas.push(`Total: R$ ${formatarReais(total)} (${plural(d.itens.length)})`);
  const obs = d.itens.filter((i) => i.parte).map((i) => `NF ${i.documento} - Baixar o boleto da parte antecipada (R$ ${formatarReais(i.valorCentavos)}).`);
  if (d.observacao && d.observacao.trim() !== "") obs.push(comPonto(d.observacao));
  if (obs.length > 0) linhas.push("", ...numerarObs(obs));
  linhas.push("", `Por gentileza, confirmem a baixa${um ? "" : " de cada um"}.`, "", "Atenciosamente,");
  const assunto = um ? `Baixa de boleto NF ${d.itens[0].documento} - ${nomeCurto(d.itens[0].cliente)}` : `BAIXA DE BOLETOS - ${dataBr(d.data)}`;
  return { assunto, corpo: linhas.join("\n") };
}

// ---------------------------------------------------------------------------------------------------------------- repasse

export type ItemRepasse = {
  documento: string;
  cliente: string;
  cnpj: string | null;
  valorTituloCentavos: number;
  dataDeposito: string;
  valorRecebidoCentavos: number;
  /** O que ainda falta receber do título (ou parte) depois deste e dos recebimentos anteriores. */
  pendenteCentavos: number;
  observacao?: string | null;
};

export type DadosEmailRepasse = {
  itens: readonly ItemRepasse[];
  /** Data do repasse (aaaa-mm-dd). */
  data: string;
  hora: number;
  tratamento: string;
  unidade: Unidade;
  valorRepasseCentavos: number;
  /** "BB MATRIZ - Ag. 1234 C/C 5678-9". */
  conta: string;
  justificativaDiferenca?: string | null;
  pedidoIsencao: boolean;
  observacaoGeral?: string | null;
};

export function linhaRepasse(i: ItemRepasse): string {
  return `NF ${i.documento} | ${i.cliente} | CNPJ ${cnpjFormatado(i.cnpj)} | Título R$ ${formatarReais(i.valorTituloCentavos)} | Depósito ${dataBr(i.dataDeposito)} | Pendente R$ ${formatarReais(i.pendenteCentavos)} | R$ ${formatarReais(i.valorRecebidoCentavos)}`;
}

export const somaRecebida = (itens: readonly ItemRepasse[]) => itens.reduce((s, i) => s + i.valorRecebidoCentavos, 0);

/** Diferença entre o que será transferido e o que foi recebido (positivo = repasse maior). */
export const diferencaRepasse = (itens: readonly ItemRepasse[], valorRepasseCentavos: number) => valorRepasseCentavos - somaRecebida(itens);

export function montarEmailRepasse(d: DadosEmailRepasse): { assunto: string; corpo: string } {
  const soma = somaRecebida(d.itens);
  const diferenca = d.valorRepasseCentavos - soma;
  const linhas = [
    ...cabecalho(d.tratamento, d.hora),
    `Segue a identificação do repasse de R$ ${formatarReais(d.valorRepasseCentavos)} de ${dataBr(d.data)} (conta ${d.conta}), referente ${d.itens.length === 1 ? "ao título abaixo" : "aos títulos abaixo"}, recebidos diretamente pela Neo (${ROTULO_UNIDADE[d.unidade]}):`,
    "",
  ];
  for (const i of d.itens) linhas.push(linhaRepasse(i));
  linhas.push(`Total: R$ ${formatarReais(soma)} (${plural(d.itens.length)})`);
  const obs: string[] = [];
  if (diferenca !== 0) {
    obs.push(`Repasse R$ ${formatarReais(Math.abs(diferenca))} ${diferenca < 0 ? "menor" : "maior"} que o total recebido: ${comPonto(d.justificativaDiferenca ?? "")}`);
  }
  for (const i of d.itens) {
    if (i.pendenteCentavos > 0) obs.push(`NF ${i.documento} - Recebimento parcial; saldo de R$ ${formatarReais(i.pendenteCentavos)} segue em aberto.`);
    if (i.observacao && i.observacao.trim() !== "") obs.push(`NF ${i.documento} - ${comPonto(i.observacao)}`);
  }
  if (d.pedidoIsencao) obs.push(`Solicitamos, por gentileza, a isenção de juros e multa ${d.itens.length === 1 ? "do título acima" : "dos títulos acima"}.`);
  if (d.observacaoGeral && d.observacaoGeral.trim() !== "") obs.push(comPonto(d.observacaoGeral));
  if (obs.length > 0) linhas.push("", ...numerarObs(obs));
  linhas.push("", "Atenciosamente,");
  return { assunto: `REPASSE - ${dataBr(d.data)} - R$ ${formatarReais(d.valorRepasseCentavos)}`, corpo: linhas.join("\n") };
}
