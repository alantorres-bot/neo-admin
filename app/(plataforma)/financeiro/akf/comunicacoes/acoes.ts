"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MODULO_AKF, ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { enviarAnexo } from "@/lib/nucleo/anexos";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerParametrosAkf } from "../solicitacoes/dados";
import { lerOperacao, montarEmailDaOperacao } from "./dados";

export type Resultado = { ok: true; aviso: string } | { ok: false; erro: string };
export type ResultadoCriacao = { ok: true; id: string; numero: number; aviso: string } | { ok: false; erro: string };
export type ResultadoRascunho = { ok: true; url: string; aviso?: string } | { ok: false; erro: string };

/** Mensagens levantadas pelo banco (P0001) são nossas e em português; o resto é genérico. */
const mensagemDeErro = (e: { code?: string; message: string }) => (e.code === "P0001" ? e.message : "Não foi possível salvar. Tente novamente.");
const uuid = z.string().uuid();
const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");
/** Reais com até 2 casas, como o banco exige. */
const reais = z.number().positive("Informe um valor maior que zero.").max(999_999_999).refine((v) => Math.round(v * 100) === v * 100, "No máximo 2 casas decimais.");

async function exigirOperador(): Promise<{ ok: true } | { ok: false; erro: string }> {
  const sessao = await exigirSessao();
  if (!temAcesso(sessao.acesso, "financeiro", "operador")) return { ok: false, erro: "Somente operador do Financeiro ou acima pode fazer isto." };
  return { ok: true };
}

function revalidar() {
  revalidatePath(ROTA_AKF, "layout");
  revalidatePath("/financeiro/recebiveis", "layout");
}

/** Chama uma função de banco com a sessão do usuário e devolve o resultado padrão das telas. */
async function rpc(nome: string, args: Record<string, unknown>, aviso: string): Promise<Resultado> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc(nome, args);
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  revalidar();
  return { ok: true, aviso };
}

// ---------------------------------------------------------------------------------------------- ciclo de qualquer operação

/**
 * Cria o rascunho do e-mail da operação no Gmail. O texto é o mesmo que a página mostra.
 * 1) valida (operação em montagem, destinatários com e-mail); 2) grava a mensagem como `rascunho` com a sessão do usuário;
 * 3) a Edge Function `akf-rascunho-gmail` cria o rascunho (nunca envia) e marca a operação como "rascunho criado".
 * Se o Gmail falhar, a mensagem é descartada para não ficar rascunho fantasma no Neo Admin.
 */
export async function criarRascunho(operacaoId: string): Promise<ResultadoRascunho> {
  if (!uuid.safeParse(operacaoId).success) return { ok: false, erro: "Operação inválida." };
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;

  const supabase = await criarClienteServidor();
  const op = await lerOperacao(supabase, operacaoId);
  if (!op) return { ok: false, erro: "Operação não encontrada." };
  if (op.status !== "rascunho") return { ok: false, erro: `A operação nº ${op.numero} já tem rascunho ou foi cancelada.` };
  if (op.itens.length === 0) return { ok: false, erro: "A operação não tem títulos." };
  const email = await montarEmailDaOperacao(supabase, op);
  if (email.para.length === 0) return { ok: false, erro: "Nenhum contato da AKF com e-mail e finalidade \"AKF\". Cadastre em Configurações > Contrapartes > AKF Securitizadora." };

  const parametros = await lerParametrosAkf(supabase);
  const { data: mensagem, error: erroMensagem } = await supabase.from("mensagens").insert({
    modulo: MODULO_AKF, contraparte_id: parametros.contraparteId, contato_id: email.para[0].id, canal: "email",
    destinatario: email.para.map((d) => d.email).join(","), cc: email.cc.length > 0 ? email.cc.join(",") : null,
    assunto: email.assunto, corpo: email.corpo, status: "rascunho",
  }).select("id").single();
  if (erroMensagem || !mensagem) return { ok: false, erro: erroMensagem ? mensagemDeErro(erroMensagem) : "Não foi possível preparar a mensagem." };

  const { data: r, error } = await supabase.functions.invoke("akf-rascunho-gmail", { body: { mensagem_id: mensagem.id, operacao_id: operacaoId } });
  if (error || (r && typeof r === "object" && "erro" in r)) {
    let erro = "Não foi possível criar o rascunho no Gmail.";
    const resposta = error ? (error as { context?: Response }).context : undefined;
    if (resposta && typeof resposta.json === "function") {
      try {
        const detalhe = (await resposta.json()) as { erro?: string };
        if (detalhe.erro) erro = detalhe.erro;
      } catch {
        /* mantém a mensagem genérica */
      }
    } else if (r && typeof r === "object" && "erro" in r) {
      erro = String((r as { erro: unknown }).erro);
    }
    await supabase.from("mensagens").update({ status: "descartada" }).eq("id", mensagem.id);
    return { ok: false, erro };
  }
  const resultado = r as { url?: string; aviso?: string; remetente?: string } | null;
  revalidar();
  return { ok: true, url: resultado?.url ?? "https://mail.google.com/mail/u/0/#drafts", aviso: resultado?.aviso ?? (resultado?.remetente ? `Rascunho criado no Gmail de ${resultado.remetente}. Confira e envie por lá.` : undefined) };
}

export async function marcarEnviada(id: string): Promise<Resultado> {
  if (!uuid.safeParse(id).success) return { ok: false, erro: "Operação inválida." };
  return rpc("akf_marcar_enviada", { p_operacao: id }, "Envio registrado.");
}

export async function registrarResposta(entrada: { id: string; resposta: "aprovada" | "recusada"; obs: string; custas: number | null }): Promise<Resultado> {
  const d = z.object({ id: uuid, resposta: z.enum(["aprovada", "recusada"]), obs: z.string().trim().max(1000), custas: z.number().min(0).max(999_999_999).nullable() }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  return rpc("akf_registrar_resposta", { p_operacao: d.data.id, p_resposta: d.data.resposta, p_obs: d.data.obs || null, p_custas: d.data.custas },
    d.data.resposta === "aprovada" ? "Aprovação registrada." : "Recusa registrada.");
}

export async function concluirOperacao(entrada: { id: string; justificativa: string }): Promise<Resultado> {
  const d = z.object({ id: uuid, justificativa: z.string().trim().min(5, "Informe a justificativa da conclusão.").max(500) }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  return rpc("akf_concluir_operacao", { p_operacao: d.data.id, p_justificativa: d.data.justificativa }, "Operação concluída.");
}

/** Cancela a operação (qualquer situação aberta) com motivo; a mensagem do núcleo é descartada. Nada é apagado. */
export async function cancelarOperacao(entrada: { id: string; motivo: string }): Promise<Resultado> {
  const d = z.object({ id: uuid, motivo: z.string().trim().min(5, "Informe o motivo do cancelamento.").max(300) }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  return rpc("akf_cancelar_solicitacao", { p_operacao: d.data.id, p_motivo: d.data.motivo }, "Operação cancelada.");
}

/** Tira da lista uma operação CANCELADA (só gestor; função de banco `akf_excluir_solicitacao`). Nada é apagado. */
export async function excluirOperacao(entrada: { id: string; motivo: string }): Promise<Resultado> {
  const sessao = await exigirSessao();
  if (!temAcesso(sessao.acesso, "financeiro", "gestor")) return { ok: false, erro: "Somente gestor do Financeiro (ou acima) pode excluir da lista." };
  const d = z.object({ id: uuid, motivo: z.string().trim().max(300, "O motivo pode ter até 300 caracteres.").default("") }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_excluir_solicitacao", { p_id: d.data.id, p_motivo: d.data.motivo || null });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  revalidar();
  return { ok: true, aviso: `Operação nº ${(r as { numero?: number } | null)?.numero ?? ""} excluída da lista.` };
}

/** Anexa um arquivo à operação (vai no rascunho do Gmail). tipo 'comprovante' conta como comprovante do repasse. */
export async function anexarArquivo(formData: FormData): Promise<Resultado> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const id = String(formData.get("id") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const arquivo = formData.get("arquivo");
  if (!uuid.safeParse(id).success) return { ok: false, erro: "Operação inválida." };
  if (!["comprovante", "nota_fiscal", "boleto", "outro"].includes(tipo)) return { ok: false, erro: "Tipo de anexo inválido." };
  if (!(arquivo instanceof File)) return { ok: false, erro: "Escolha o arquivo." };
  const supabase = await criarClienteServidor();
  const op = await lerOperacao(supabase, id);
  if (!op || op.status === "cancelada" || op.status === "concluida" || op.status === "recusada") return { ok: false, erro: "A operação não aceita mais anexos." };
  const r = await enviarAnexo(supabase, { modulo: MODULO_AKF, referenciaTabela: "akf_operacoes", referenciaId: id }, arquivo, tipo);
  if (!r.ok) return r;
  revalidar();
  return { ok: true, aviso: op.status === "rascunho" ? "Arquivo anexado; vai junto no rascunho." : "Arquivo anexado." };
}

// ------------------------------------------------------------------------------------------------------------ prorrogação

const esquemaProrrogacao = z.object({
  chave: uuid,
  motivo: z.string().trim().min(5, "Informe o motivo da prorrogação.").max(500),
  cancelarBoleto: z.boolean(),
  itens: z.array(z.object({ tituloId: uuid, parteId: uuid.nullable(), vencimentoNovo: data, justificativa: z.string().trim().max(300).default("") }))
    .min(1, "Marque pelo menos um título.").max(100, "No máximo 100 títulos por solicitação."),
});

export async function criarProrrogacao(entrada: z.input<typeof esquemaProrrogacao>): Promise<ResultadoCriacao> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const d = esquemaProrrogacao.safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_criar_prorrogacao", {
    p_itens: d.data.itens.map((i) => ({ titulo_id: i.tituloId, parte_id: i.parteId, vencimento_novo: i.vencimentoNovo, justificativa: i.justificativa || null })),
    p_motivo: d.data.motivo, p_cancelar_boleto: d.data.cancelarBoleto, p_chave: d.data.chave,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  const o = r as { id: string; numero: number; itens: number };
  revalidar();
  return { ok: true, id: o.id, numero: o.numero, aviso: `Prorrogação nº ${o.numero} montada com ${o.itens} ${o.itens === 1 ? "título" : "títulos"}.` };
}

// -------------------------------------------------------------------------------------------------------- baixa de boleto

const esquemaBaixaBoleto = z.object({
  chave: uuid,
  observacao: z.string().trim().max(500).default(""),
  itens: z.array(z.object({ tituloId: uuid, parteId: uuid.nullable() })).min(1, "Marque pelo menos um título.").max(100, "No máximo 100 títulos por solicitação."),
});

/** Título vencido e não pago: pede à AKF a baixa do boleto antes do envio a cartório (função de banco `akf_criar_baixa_boleto`). */
export async function criarBaixaBoleto(entrada: z.input<typeof esquemaBaixaBoleto>): Promise<ResultadoCriacao> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const d = esquemaBaixaBoleto.safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_criar_baixa_boleto", {
    p_itens: d.data.itens.map((i) => ({ titulo_id: i.tituloId, parte_id: i.parteId })), p_observacao: d.data.observacao || null, p_chave: d.data.chave,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  const o = r as { id: string; numero: number; itens: number };
  revalidar();
  return { ok: true, id: o.id, numero: o.numero, aviso: `Baixa de boleto nº ${o.numero} montada com ${o.itens} ${o.itens === 1 ? "título" : "títulos"}.` };
}

// ------------------------------------------------------------------------------------------------- recebimentos e repasse

export type TituloParaReceber = {
  tituloId: string; parteId: string | null; documento: string; cliente: string; unidade: "matriz" | "contagem"; vencimento: string;
  valorCentavos: number; recebidoCentavos: number; pago: boolean;
};

/**
 * Busca títulos da AKF por documento ou cliente para registrar recebimento. Inclui os já baixados no Consistem (o pago direto
 * à Neo é baixado igual à liquidação da AKF) e as partes antecipadas. O banco revalida tudo ao registrar.
 */
export async function buscarTitulosParaReceber(termo: string): Promise<{ ok: true; titulos: TituloParaReceber[] } | { ok: false; erro: string }> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const t = termo.replace(/[%,()*]/g, " ").trim().slice(0, 60);
  if (t.length < 2) return { ok: false, erro: "Digite pelo menos 2 letras ou números." };
  const supabase = await criarClienteServidor();
  const { data: cs } = await supabase.from("contrapartes").select("id, nome").ilike("nome", `%${t}%`).limit(30);
  const filtro = [`documento.ilike.*${t}*`, ...((cs ?? []).length ? [`contraparte_id.in.(${(cs ?? []).map((c) => c.id).join(",")})`] : [])].join(",");
  const { data: ts, error } = await supabase.from("rec_titulos")
    .select("id, contraparte_id, documento, parcela, vencimento, valor, unidade, estagio, cedido, cod_portador")
    .or(filtro).not("estagio", "in", "(cancelado,renegociado)").order("vencimento", { ascending: false }).limit(60);
  if (error) return { ok: false, erro: "Não foi possível buscar os títulos." };
  const ids = (ts ?? []).map((x) => x.id as string);
  const [{ data: partes }, { data: recebidos }, { data: nomes }] = await Promise.all([
    ids.length ? supabase.from("akf_desdobramentos").select("id, titulo_id, valor, vencimento").in("titulo_id", ids) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("akf_recebimentos").select("titulo_id, parte_id, valor").in("titulo_id", ids).neq("status", "cancelado") : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("contrapartes").select("id, nome").in("id", [...new Set((ts ?? []).map((x) => x.contraparte_id as string))]) : Promise.resolve({ data: [] }),
  ]);
  const nome = new Map((nomes ?? []).map((c) => [c.id as string, c.nome as string]));
  const recebido = new Map<string, number>();
  for (const r of recebidos ?? []) {
    const k = `${r.titulo_id}|${r.parte_id ?? ""}`;
    recebido.set(k, (recebido.get(k) ?? 0) + Math.round(Number(r.valor) * 100));
  }
  const lista: TituloParaReceber[] = [];
  for (const x of ts ?? []) {
    const base = {
      tituloId: x.id as string, documento: `${x.documento}${x.parcela !== "1" ? `/${x.parcela}` : ""}`, cliente: nome.get(x.contraparte_id as string) ?? "—",
      unidade: (x.unidade === "contagem" ? "contagem" : "matriz") as "matriz" | "contagem", pago: x.estagio === "pago",
    };
    if (x.cedido || x.cod_portador === "998") {
      lista.push({ ...base, parteId: null, vencimento: x.vencimento as string, valorCentavos: Math.round(Number(x.valor) * 100), recebidoCentavos: recebido.get(`${x.id}|`) ?? 0 });
    }
    for (const p of (partes ?? []).filter((p) => p.titulo_id === x.id)) {
      lista.push({ ...base, parteId: p.id as string, vencimento: p.vencimento as string, valorCentavos: Math.round(Number(p.valor) * 100), recebidoCentavos: recebido.get(`${x.id}|${p.id}`) ?? 0 });
    }
  }
  return { ok: true, titulos: lista.slice(0, 30) };
}

const esquemaRecebimento = z.object({
  tituloId: uuid, parteId: uuid.nullable(), data, valor: reais,
  forma: z.enum(["pix", "ted", "boleto_neo", "deposito", "outra"]), contaId: uuid.nullable(), observacao: z.string().trim().max(500).default(""),
});

export async function registrarRecebimento(entrada: z.input<typeof esquemaRecebimento>): Promise<Resultado> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const d = esquemaRecebimento.safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_registrar_recebimento", {
    p_titulo: d.data.tituloId, p_parte: d.data.parteId, p_data: d.data.data, p_valor: d.data.valor, p_forma: d.data.forma,
    p_conta: d.data.contaId, p_observacao: d.data.observacao || null,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  revalidar();
  const o = r as { aviso?: string | null };
  return { ok: true, aviso: o.aviso ? `Recebimento registrado. Atenção: ${o.aviso}` : "Recebimento registrado. Fica aguardando repasse." };
}

export async function cancelarRecebimento(entrada: { id: string; motivo: string }): Promise<Resultado> {
  const d = z.object({ id: uuid, motivo: z.string().trim().min(5, "Informe o motivo do cancelamento.").max(300) }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  return rpc("akf_cancelar_recebimento", { p_id: d.data.id, p_motivo: d.data.motivo }, "Recebimento cancelado.");
}

const esquemaRepasse = z.object({
  chave: uuid, recebimentos: z.array(uuid).min(1, "Marque pelo menos um recebimento.").max(100), valor: reais, data, contaId: uuid,
  justificativa: z.string().trim().max(500).default(""), isencao: z.boolean(), observacao: z.string().trim().max(500).default(""),
});

export async function criarRepasse(entrada: z.input<typeof esquemaRepasse>): Promise<ResultadoCriacao> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const d = esquemaRepasse.safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_criar_repasse", {
    p_recebimentos: d.data.recebimentos, p_valor: d.data.valor, p_data: d.data.data, p_conta: d.data.contaId,
    p_justificativa: d.data.justificativa || null, p_isencao: d.data.isencao, p_observacao: d.data.observacao || null, p_chave: d.data.chave,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  const o = r as { id: string; numero: number };
  revalidar();
  return { ok: true, id: o.id, numero: o.numero, aviso: `Comunicação de repasse nº ${o.numero} montada.` };
}

export async function registrarRepasseRealizado(entrada: { id: string; data: string; valor: number; justificativa: string }): Promise<Resultado> {
  const d = z.object({ id: uuid, data, valor: reais, justificativa: z.string().trim().max(500) }).safeParse(entrada);
  if (!d.success) return { ok: false, erro: d.error.issues[0].message };
  return rpc("akf_registrar_repasse_realizado", { p_operacao: d.data.id, p_data: d.data.data, p_valor: d.data.valor, p_justificativa: d.data.justificativa || null },
    "Transferência registrada.");
}
