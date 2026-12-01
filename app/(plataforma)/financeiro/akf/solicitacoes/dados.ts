// Leituras do fluxo "Solicitar antecipação" (Fase 2 do módulo AKF). Só leitura, com o cliente do usuário (a RLS vale).
import type { SupabaseClient } from "@supabase/supabase-js";
import { lerPartes } from "@/lib/modulos/financeiro/akf/parcial";
import {
  ehStatusSolicitacao, MODULO_AKF, type StatusSolicitacao,
} from "@/lib/modulos/financeiro/akf/solicitacao";
import { emCentavos } from "@/lib/modulos/financeiro/recebiveis/carteira";
import { FUSO } from "@/lib/nucleo/fila";
import { clienteSemBoleto, ESTAGIOS_ANTECIPAVEIS, PORTADOR_AKF } from "@/supabase/functions/_shared/akf";
import { escolherContato, type ContatoEscolha } from "@/supabase/functions/_shared/contatos";
import type { Unidade } from "@/supabase/functions/_shared/cobranca";

export const CHAVES_AKF = {
  semBoleto: "financeiro.akf.clientes_sem_boleto",
  observacaoSemBoleto: "financeiro.akf.observacao_sem_boleto",
  copia: "financeiro.akf.copia",
  contraparte: "financeiro.akf.contraparte_id",
} as const;

export type ParametrosAkf = {
  termosSemBoleto: string[];
  observacaoSemBoleto: string;
  copia: string[];
  contraparteId: string | null;
};

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : []);

export async function lerParametrosAkf(supabase: SupabaseClient): Promise<ParametrosAkf> {
  const { data, error } = await supabase.from("configuracoes").select("chave, valor").in("chave", Object.values(CHAVES_AKF));
  if (error) throw new Error(`Falha ao ler os parâmetros da AKF: ${error.message}`);
  const por = new Map((data ?? []).map((l) => [l.chave as string, l.valor as unknown]));
  const obs = por.get(CHAVES_AKF.observacaoSemBoleto);
  const contraparte = por.get(CHAVES_AKF.contraparte);
  return {
    termosSemBoleto: lista(por.get(CHAVES_AKF.semBoleto)),
    observacaoSemBoleto: typeof obs === "string" && obs.trim() !== "" ? obs : "Operar com 01 dia após o vencimento e não emitir boleto.",
    copia: lista(por.get(CHAVES_AKF.copia)),
    contraparteId: typeof contraparte === "string" && contraparte !== "" ? contraparte : null,
  };
}

export type DestinatarioAkf = { id: string; nome: string; email: string };

/** Contatos da contraparte AKF com a finalidade "akf" e e-mail (os destinatários do rascunho). */
export async function lerDestinatariosAkf(supabase: SupabaseClient, contraparteId: string | null): Promise<{ contraparteNome: string | null; destinatarios: DestinatarioAkf[] }> {
  if (!contraparteId) return { contraparteNome: null, destinatarios: [] };
  const [{ data: cp }, { data: contatos }] = await Promise.all([
    supabase.from("contrapartes").select("nome").eq("id", contraparteId).maybeSingle(),
    supabase.from("contatos").select("id, nome, email, whatsapp, telefone, finalidades, canal_preferido, ativo").eq("contraparte_id", contraparteId).order("nome"),
  ]);
  const todos = (contatos ?? []) as ContatoEscolha[];
  // Todos os contatos ativos com a finalidade "akf" e e-mail; sem nenhum com a finalidade, cai na regra do núcleo (um contato com e-mail).
  const comFinalidade = todos.filter((c) => c.ativo !== false && typeof c.email === "string" && c.email.trim() !== "" && c.finalidades.includes("akf"));
  const escolhidos = comFinalidade.length > 0 ? comFinalidade : [escolherContato(todos, "akf", "email")].filter((c): c is ContatoEscolha => c !== null);
  return { contraparteNome: (cp?.nome as string | undefined) ?? null, destinatarios: escolhidos.map((c) => ({ id: c.id, nome: c.nome, email: (c.email as string).trim() })) };
}

export type TituloParaSolicitar = {
  id: string;
  clienteId: string;
  documento: string;
  cliente: string;
  unidade: Unidade;
  vencimento: string; // aaaa-mm-dd
  valorTituloCentavos: number;
  /** O que resta com a Neo (título − partes antecipadas ativas). */
  restanteCentavos: number;
  semBoleto: boolean;
  /** Já está numa solicitação aberta: nº e situação. */
  solicitacao: { id: string; numero: number; status: StatusSolicitacao } | null;
};

type LinhaTitulo = { id: string; contraparte_id: string; documento: string; parcela: string; vencimento: string; valor: number | string; unidade: string };

/** Títulos disponíveis para antecipar (mesma regra da tela AKF), com o restante, o selo "sem boleto" e a solicitação aberta. */
export async function lerTitulosParaSolicitar(supabase: SupabaseClient, parametros: ParametrosAkf, unidade: Unidade | null): Promise<TituloParaSolicitar[]> {
  let consulta = supabase.from("rec_vw_titulos")
    .select("id, contraparte_id, documento, parcela, vencimento, valor, unidade")
    .eq("faixa", "a_vencer").eq("cedido", false).eq("contestado", false).in("estagio", [...ESTAGIOS_ANTECIPAVEIS])
    .or(`cod_portador.is.null,cod_portador.neq.${PORTADOR_AKF}`)
    .order("vencimento").order("documento").limit(1000);
  if (unidade) consulta = consulta.eq("unidade", unidade);
  const { data, error } = await consulta;
  if (error) throw new Error(`Falha ao ler os títulos disponíveis: ${error.message}`);
  const titulos = (data ?? []) as LinhaTitulo[];
  const ids = titulos.map((t) => t.id);
  const idsClientes = [...new Set(titulos.map((t) => t.contraparte_id))];

  const lerNomes = async () => {
    const nomes = new Map<string, string>();
    await Promise.all(Array.from({ length: Math.ceil(idsClientes.length / 100) }, (_, i) => idsClientes.slice(i * 100, (i + 1) * 100)).map(async (lote) => {
      const { data: cs } = await supabase.from("contrapartes").select("id, nome").in("id", lote);
      for (const c of cs ?? []) nomes.set(c.id as string, c.nome as string);
    }));
    return nomes;
  };
  const lerSolicitadas = async () => {
    const m = new Map<string, { id: string; numero: number; status: StatusSolicitacao }>();
    await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100)).map(async (lote) => {
      const { data: ss } = await supabase.from("akf_vw_titulos_solicitados").select("titulo_id, operacao_id, numero, status").in("titulo_id", lote);
      for (const s of ss ?? []) if (ehStatusSolicitacao(s.status as string)) m.set(s.titulo_id as string, { id: s.operacao_id as string, numero: Number(s.numero), status: s.status as StatusSolicitacao });
    }));
    return m;
  };
  const [nomes, partes, solicitadas] = await Promise.all([lerNomes(), lerPartes(supabase, ids), lerSolicitadas()]);

  return titulos.map((t) => {
    const cliente = nomes.get(t.contraparte_id) ?? "—";
    const parte = partes.get(t.id);
    return {
      id: t.id,
      clienteId: t.contraparte_id,
      documento: `${t.documento}${t.parcela !== "1" ? `/${t.parcela}` : ""}`,
      cliente,
      unidade: t.unidade === "contagem" ? "contagem" : "matriz",
      vencimento: t.vencimento,
      valorTituloCentavos: emCentavos(t.valor),
      restanteCentavos: parte ? parte.restanteCentavos : emCentavos(t.valor),
      semBoleto: clienteSemBoleto(cliente, parametros.termosSemBoleto),
      solicitacao: solicitadas.get(t.id) ?? null,
    };
  });
}

/** Hora local em Cuiabá (0–23), para a saudação do e-mail. */
export function horaEmCuiaba(agora: Date = new Date()): number {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: FUSO, hour: "numeric", hour12: false }).format(agora));
  return Number.isFinite(h) ? h % 24 : agora.getHours();
}

export { MODULO_AKF };
