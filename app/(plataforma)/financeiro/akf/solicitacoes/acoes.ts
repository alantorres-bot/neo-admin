"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";

export type ResultadoCriacao = { ok: true; id: string; numero: number; aviso: string } | { ok: false; erro: string };

/** Mensagens levantadas pelo banco (P0001) são nossas e em português; o resto é genérico. */
const mensagemDeErro = (e: { code?: string; message: string }) => (e.code === "P0001" ? e.message : "Não foi possível salvar. Tente novamente.");

async function exigirOperador(): Promise<{ ok: true } | { ok: false; erro: string }> {
  const sessao = await exigirSessao();
  if (!temAcesso(sessao.acesso, "financeiro", "operador")) return { ok: false, erro: "Somente operador do Financeiro ou acima pode fazer isto." };
  return { ok: true };
}

function revalidar() {
  revalidatePath(ROTA_AKF);
  revalidatePath(`${ROTA_AKF}/solicitar`);
  revalidatePath(`${ROTA_AKF}/comunicacoes`, "layout");
  revalidatePath("/financeiro/recebiveis", "layout");
}

const esquemaItem = z.object({
  tituloId: z.string().uuid(),
  /** null = o que resta com a Neo (título inteiro); número = valor em reais (antecipação parcial). */
  valor: z.number().positive().max(999_999_999).nullable(),
  semBoleto: z.boolean(),
  observacao: z.string().trim().max(300).default(""),
});
const esquemaCriar = z.object({
  itens: z.array(esquemaItem).min(1, "Marque pelo menos um título.").max(100, "No máximo 100 títulos por solicitação."),
  observacao: z.string().trim().max(500).default(""),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

/**
 * Monta a solicitação (status "rascunho") com os títulos marcados: função de banco `akf_criar_solicitacao`, numa transação,
 * com a RLS de quem chama. Valida título disponível, valor dentro do restante e título não repetido em solicitação aberta.
 */
export async function criarSolicitacao(entrada: z.input<typeof esquemaCriar>): Promise<ResultadoCriacao> {
  const permissao = await exigirOperador();
  if (!permissao.ok) return permissao;
  const dados = esquemaCriar.safeParse(entrada);
  if (!dados.success) return { ok: false, erro: dados.error.issues[0].message };
  const { itens, observacao, data } = dados.data;

  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc("akf_criar_solicitacao", {
    p_itens: itens.map((i) => ({ titulo_id: i.tituloId, valor: i.valor, sem_boleto: i.semBoleto, observacao: i.observacao || null })),
    p_observacao: observacao || null,
    p_data: data,
  });
  if (error) return { ok: false, erro: mensagemDeErro(error) };
  const resultado = r as { id: string; numero: number; itens: number };
  revalidar();
  return { ok: true, id: resultado.id, numero: resultado.numero, aviso: `Solicitação nº ${resultado.numero} montada com ${resultado.itens} ${resultado.itens === 1 ? "título" : "títulos"}.` };
}
