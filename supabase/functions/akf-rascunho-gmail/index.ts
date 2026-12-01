// Edge Function do módulo Financeiro/AKF: cria no Gmail o RASCUNHO do e-mail de uma operação com a AKF (antecipação,
// prorrogação, repasse…), com cópia para o financeiro. Nunca envia: só `drafts.create` (escopo gmail.compose). Quem confere e
// envia é uma pessoa; depois ela marca "enviado" no Neo Admin.
//
// Caixa: a de quem prepara, se conectou o Gmail (nucleo-gmail-conectar; segredos GMAIL_WEB_CLIENT_ID/SECRET); senão a caixa
// fixa (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_REMETENTE). Conectar não é obrigatório.
// Anexos: os arquivos de `anexos` ligados à operação (referencia_tabela = 'akf_operacoes'), na ordem em que foram enviados.
//
// Chamada pela ação de servidor da página da operação, depois de gravar a mensagem como `rascunho` com a sessão do usuário.
// Corpo (JSON): { mensagem_id, operacao_id }
// Depois do rascunho: liga o id do Gmail à mensagem e marca a operação como "solicitada" (akf_marcar_solicitada, com
// remetente e conversa), que registra a interação no histórico de cada título.
//
// Quem pode chamar: usuário logado, operador (ou acima) do Financeiro e autor da mensagem.
// Publicação: só por scripts/publicar.mjs (D-08).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corpoParaHtml } from "../_shared/akf-email.ts";
import { type AnexoEmail, type CredenciaisGmail, criarRascunho, GmailErro, lerCredenciais, montarMime, obterAccessToken } from "../_shared/gmail.ts";

const MODULO = "financeiro.akf";
const LIMITE_ANEXOS_BYTES = 20 * 1024 * 1024;

const CABECALHOS = { "Content-Type": "application/json; charset=utf-8" };
const responder = (corpo: Record<string, unknown>, status = 200) => new Response(JSON.stringify(corpo), { status, headers: CABECALHOS });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tipoDoArquivo(nome: string): string {
  const ext = nome.toLowerCase().split(".").pop() ?? "";
  return ({ pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" } as Record<string, string>)[ext] ?? "application/octet-stream";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);
  const autorizacao = req.headers.get("Authorization");
  if (!autorizacao) return responder({ erro: "Não autenticado." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const chaveAnonima = Deno.env.get("SUPABASE_ANON_KEY");
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chaveAnonima || !chaveServico) return responder({ erro: "Função mal configurada." }, 500);

  // 1) Quem chama: operador do Financeiro logado.
  const comoUsuario = createClient(url, chaveAnonima, { global: { headers: { Authorization: autorizacao } } });
  const { data: quem, error: erroUsuario } = await comoUsuario.auth.getUser();
  if (erroUsuario || !quem.user) return responder({ erro: "Sessão inválida." }, 401);
  const { data: permitido, error: erroPermissao } = await comoUsuario.rpc("tem_acesso_modulo", { p_modulo: MODULO, p_minimo: "operador" });
  if (erroPermissao || permitido !== true) return responder({ erro: "Somente operador do Financeiro ou acima cria rascunhos de e-mail." }, 403);
  const usuarioId = quem.user.id;

  let corpo: { mensagem_id?: unknown; operacao_id?: unknown };
  try {
    corpo = await req.json();
  } catch {
    return responder({ erro: "Corpo inválido." }, 400);
  }
  const mensagemId = String(corpo.mensagem_id ?? "");
  const operacaoId = String(corpo.operacao_id ?? "");
  if (!UUID.test(mensagemId) || !UUID.test(operacaoId)) return responder({ erro: "Mensagem ou operação inválida." }, 400);

  const banco = createClient(url, chaveServico, { auth: { autoRefreshToken: false, persistSession: false } });

  // 2) Caixa: o Gmail de quem prepara; senão a caixa fixa. Faltando tudo, diz só os NOMES dos segredos.
  let cred: CredenciaisGmail | null = null;
  const webId = Deno.env.get("GMAIL_WEB_CLIENT_ID") ?? "";
  const webSegredo = Deno.env.get("GMAIL_WEB_CLIENT_SECRET") ?? "";
  if (webId && webSegredo) {
    const { data: conta } = await banco.rpc("gmail_refresh_token", { p_perfil: usuarioId });
    const c = conta as { email: string; refresh_token: string } | null;
    if (c?.refresh_token) cred = { clientId: webId, clientSecret: webSegredo, refreshToken: c.refresh_token, remetente: c.email };
  }
  if (!cred) {
    const fixa = lerCredenciais((n) => Deno.env.get(n));
    if (!fixa.ok) return responder({ erro: `Conecte o seu Gmail ("Conectar meu Gmail") ou configure a caixa fixa (faltam: ${fixa.faltando.join(", ")}).` }, 409);
    cred = fixa.credenciais;
  }

  // 3) A mensagem: do módulo AKF, do usuário, e-mail, ainda rascunho e sem rascunho já criado.
  const { data: mensagem } = await banco.from("mensagens")
    .select("id, modulo, canal, status, destinatario, cc, assunto, corpo, criado_por, id_externo").eq("id", mensagemId).maybeSingle();
  if (!mensagem || mensagem.modulo !== MODULO || mensagem.canal !== "email") return responder({ erro: "Mensagem não encontrada." }, 404);
  if (mensagem.criado_por !== usuarioId) return responder({ erro: "Só quem criou a mensagem gera o rascunho." }, 403);
  if (mensagem.status !== "rascunho" || mensagem.id_externo) return responder({ erro: "Esta mensagem já tem rascunho ou já foi encerrada." }, 409);

  // 4) A operação: em montagem e ainda sem mensagem.
  const { data: operacao } = await banco.from("akf_operacoes").select("id, numero, status, tipo, mensagem_id").eq("id", operacaoId).maybeSingle();
  if (!operacao) return responder({ erro: "Operação não encontrada." }, 404);
  if (operacao.status !== "rascunho" || operacao.mensagem_id) return responder({ erro: `A operação nº ${operacao.numero} já tem rascunho ou foi cancelada.` }, 409);

  // 5) Anexos da operação (comprovantes, NFs, faturas).
  const { data: docs } = await banco.from("anexos").select("arquivo_path, nome_arquivo")
    .eq("referencia_tabela", "akf_operacoes").eq("referencia_id", operacaoId).order("enviado_em");
  const arquivos: AnexoEmail[] = [];
  let total = 0;
  for (const d of docs ?? []) {
    const { data: blob, error } = await banco.storage.from("anexos").download(d.arquivo_path as string);
    if (error || !blob) return responder({ erro: `Não foi possível ler o anexo ${d.nome_arquivo}.` }, 500);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    total += bytes.length;
    if (total > LIMITE_ANEXOS_BYTES) return responder({ erro: "Os anexos somam mais de 20 MB (limite do Gmail)." }, 400);
    arquivos.push({ nome: d.nome_arquivo as string, tipo: tipoDoArquivo(d.nome_arquivo as string), bytes });
  }

  // 6) Rascunho no Gmail (vários destinatários e cópia; títulos em tabela conforme o tipo).
  const buscar = (u: string, init: { method: string; headers: Record<string, string>; body?: string | Uint8Array }) => fetch(u, init as RequestInit);
  let rascunho;
  try {
    const mime = montarMime({
      de: cred.remetente, para: mensagem.destinatario as string, cc: (mensagem.cc as string | null) ?? null,
      assunto: (mensagem.assunto as string | null) ?? "", corpo: mensagem.corpo as string,
      html: corpoParaHtml(mensagem.corpo as string, operacao.tipo as string), anexos: arquivos,
    });
    const acesso = await obterAccessToken(buscar, cred);
    rascunho = await criarRascunho(buscar, acesso, mime);
  } catch (e) {
    const texto = e instanceof GmailErro ? e.message : "Falha inesperada ao criar o rascunho.";
    await banco.from("mensagens").update({ erro: texto }).eq("id", mensagemId);
    return responder({ erro: texto }, e instanceof GmailErro && e.status && e.status < 500 ? 400 : 502);
  }

  // 7) Registro: o rascunho na mensagem e a operação marcada como solicitada (com remetente, conversa e interações).
  const { error: erroMensagem } = await banco.from("mensagens").update({ id_externo: rascunho.rascunhoId, erro: null }).eq("id", mensagemId);
  const { error: erroOperacao } = erroMensagem ? { error: erroMensagem } : await banco.rpc("akf_marcar_solicitada", {
    p_operacao: operacaoId, p_mensagem: mensagemId, p_usuario: usuarioId, p_remetente: cred.remetente, p_thread: rascunho.threadId ?? null,
  });
  const aviso = erroMensagem || erroOperacao ? `O rascunho foi criado no Gmail, mas o registro no Neo Admin falhou (${(erroMensagem ?? erroOperacao)?.message}).` : undefined;

  return responder({ ok: true, url: rascunho.url, rascunhoId: rascunho.rascunhoId, remetente: cred.remetente, anexos: arquivos.length, aviso });
});
