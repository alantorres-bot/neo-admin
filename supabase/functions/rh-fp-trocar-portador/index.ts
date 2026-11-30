// Edge Function do RH/SST (folha de pagamento): troca a FORMA de pagamento (FOPAG ↔ PIX) de uma linha da folha que já tem título
// no Consistem, trocando o PORTADOR de cada título lançado pela API (migration 0534; docs/modulos/rh-folha.md, regra 10).
//
// Quem chama: SÓ um usuário logado, operador do RH (ou acima), pelo "Salvar" da grade da folha aberta.
// Corpo: { "item": "<uuid do rh_fp_itens>", "forma": "fopag" | "pix" | … }.
//   Para cada título LANÇADO da linha, em ordem: GET lancamentoContasPagar/{cod} (antes) → pago, excluído ou ilegível = para tudo;
//   já com o portador novo = só registra; complemento > 60 caracteres = para (o Consistem cortaria); senão PUT .../{cod} só com
//   { codPortador } → GET de novo (depois) e confere: portador novo e TODO o resto igual (conferirTroca, o mesmo do Cartão).
//   Só com todos conferidos chama rh_fp_trocar_forma_conferida (registra as trocas e muda a forma). Se parar no meio, os títulos
//   já trocados ficam trocados no Consistem e, na próxima tentativa, são reconhecidos como "já com o portador novo".
// Segredos: CONSISTEM_API_KEY (token do CSMEN050, com permissão de alteração) e CONSISTEM_BASE_URL (opcional).
//
// Deploy: só por scripts/publicar.mjs (docs/PUBLICACAO.md, seção 4.1).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { BASE_URL_PADRAO, buscarObjeto, ConsistemErro, limparToken } from "../_shared/consistem-receber.ts";
import { alterarPortador, complementoCabeNaAlteracao, conferirTroca, jaMarcado, ROTA_INCLUSAO_LANCAMENTO } from "../_shared/consistem-inclusao.ts";
import { conferirParaCancelar } from "../_shared/consistem-pagar.ts";

const responder = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMA = /^[a-z_]{2,40}$/;

Deno.serve(async (req) => {
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);
  const autorizacao = req.headers.get("Authorization") ?? "";
  if (!autorizacao) return responder({ erro: "Não autenticado." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const chaveAnonima = Deno.env.get("SUPABASE_ANON_KEY");
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chaveAnonima || !chaveServico) return responder({ erro: "Função mal configurada." }, 500);

  let corpo: { item?: string; forma?: string } = {};
  try { corpo = await req.json(); } catch { /* vazio */ }
  if (!corpo.item || !UUID.test(corpo.item)) return responder({ erro: "Linha da folha inválida." }, 400);
  const forma = String(corpo.forma ?? "");
  if (!FORMA.test(forma)) return responder({ erro: "Forma de pagamento inválida." }, 400);

  const comoUsuario = createClient(url, chaveAnonima, { global: { headers: { Authorization: autorizacao } } });
  const { data: quem, error: erroUsuario } = await comoUsuario.auth.getUser();
  if (erroUsuario || !quem.user) return responder({ erro: "Sessão inválida." }, 401);
  const { data: permitido } = await comoUsuario.rpc("tem_acesso_area", { p_area: "rh", p_minimo: "operador" });
  if (permitido !== true) return responder({ erro: "Somente operador do RH (ou acima) muda a forma de pagamento da folha." }, 403);

  const token = limparToken(Deno.env.get("CONSISTEM_API_KEY") ?? "");
  if (!token) return responder({ erro: "O segredo CONSISTEM_API_KEY não está configurado neste projeto." }, 500);

  const banco = createClient(url, chaveServico, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: item } = await banco.from("rh_fp_itens").select("id, nome, empresa_id, empregador, forma_pagamento").eq("id", corpo.item).maybeSingle();
  if (!item) return responder({ erro: "Linha da folha não encontrada." }, 404);
  if (item.forma_pagamento === forma) return responder({ ok: true, aviso: "A forma de pagamento já é essa." });
  const { data: lancs } = await banco.from("rh_fp_lancamentos_erp").select("id, tipo, situacao, cod_lancamento_erp")
    .eq("item_id", item.id).in("situacao", ["reservado", "enviando", "lancado"]).order("criado_em");
  if ((lancs ?? []).some((l) => l.situacao !== "lancado")) {
    return responder({ erro: `${item.nome} tem título em envio ou sem resposta do Consistem: resolva-o antes de trocar a forma.` }, 409);
  }
  const { data: empresa } = await banco.from("empresas").select("codigo_erp").eq("id", item.empresa_id).maybeSingle();
  if (!empresa?.codigo_erp) return responder({ erro: "A empresa da linha está sem o código do Consistem (empresas.codigo_erp)." }, 400);

  const cfg = { baseUrl: Deno.env.get("CONSISTEM_BASE_URL") || BASE_URL_PADRAO, token, empresa: String(empresa.codigo_erp) };
  const detalhe = (cod: string) => buscarObjeto((u: string, init: { headers: Record<string, string> }) => fetch(u, init), cfg, `${ROTA_INCLUSAO_LANCAMENTO}/${encodeURIComponent(cod)}`);
  const enviar = (u: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => fetch(u, init);
  const parar = (cod: string, mensagem: string, trocados: string[]) => responder({
    erro: `Título ${cod} de ${item.nome}: ${mensagem}${trocados.length ? ` (já trocados no Consistem: ${trocados.join(", ")}; tente de novo depois de acertar)` : ""} A forma não foi alterada.`,
  }, 409);

  const trocas: Record<string, unknown>[] = [];
  const trocados: string[] = [];
  for (const l of lancs ?? []) {
    const cod = String(l.cod_lancamento_erp);
    const { data: codigos } = await banco.rpc("rh_codigos_titulo", { p_tipo: l.tipo, p_empregador: item.empregador, p_forma: forma });
    const portador = Number((codigos as { codPortador?: unknown } | null)?.codPortador);
    if (!Number.isInteger(portador) || portador <= 0) {
      return responder({ erro: `Falta nos Parâmetros o portador de ${item.empregador} (${forma === "fopag" ? "FOPAG" : "PIX"}). A forma não foi alterada.` }, 400);
    }
    const marcas = { codPortador: portador };

    let antes: Record<string, unknown>;
    try {
      antes = await detalhe(cod);
    } catch (e) {
      const r = conferirParaCancelar(cod, { erro: { status: e instanceof ConsistemErro ? e.status : undefined, mensagem: (e as Error).message } });
      return parar(cod, r.tipo === "excluido"
        ? `não existe mais no Consistem. Clique em "Cancelar" na linha dele em "Contas a pagar no Consistem" (gestor) e troque a forma depois.`
        : `não foi possível ler no Consistem (${(e as Error).message}).`, trocados);
    }
    const situacao = conferirParaCancelar(cod, { detalhe: antes });
    if (situacao.tipo === "pago") return parar(cod, "já tem pagamento no Consistem: o portador não é trocado.", trocados);
    if (situacao.tipo === "incerto") return parar(cod, situacao.mensagem, trocados);
    const anterior = Number(antes.codPortador) || null;
    if (jaMarcado(antes, marcas)) {
      trocas.push({ lancamento_id: l.id, portador_anterior: anterior, portador_novo: portador, antes, depois: antes, resposta: null });
      continue;
    }
    const longo = complementoCabeNaAlteracao(antes);
    if (longo) return parar(cod, longo, trocados);
    const r = await alterarPortador(enviar, cfg, cod, marcas);
    if (r.tipo === "erro") return parar(cod, r.mensagem, trocados);
    let depois: Record<string, unknown> | null = null;
    try { depois = await detalhe(cod); } catch { /* fica sem conferência */ }
    if (!depois) return parar(cod, "o Consistem recebeu a troca, mas não foi possível ler o título depois: confira o portador lá e tente de novo.", trocados);
    const conf = conferirTroca(antes, depois, marcas);
    if (!conf.ok) return parar(cod, r.tipo === "incerto" && !jaMarcado(depois, marcas) ? r.mensagem : conf.mensagem, trocados);
    trocados.push(cod);
    trocas.push({ lancamento_id: l.id, portador_anterior: anterior, portador_novo: portador, antes, depois, resposta: r.resposta ?? null });
  }

  const { data: n, error } = await banco.rpc("rh_fp_trocar_forma_conferida", { p_item: item.id, p_forma: forma, p_usuario: quem.user.id, p_trocas: trocas });
  if (error) return responder({ erro: `${error.message}${trocados.length ? ` (já trocados no Consistem: ${trocados.join(", ")})` : ""}` }, 409);
  return responder({ ok: true, aviso: n ? `${item.nome}: portador trocado no Consistem em ${n} título(s), conferido.` : undefined });
});
