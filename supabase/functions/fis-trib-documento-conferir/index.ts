// Edge Function do Fiscal (Central de Inteligência Tributária, migration 0208): CONFERE os bytes de um documento do bucket
// "fiscal". Baixa o objeto pelo caminho registrado, calcula o SHA-256 aqui no servidor e grava a conferência com
// fis_trib_documento_conferir (só service_role executa). Sem conferência "confere" sobre o objeto atual, o documento não
// serve de prova para validar parâmetro tributário (docs/modulos/fiscal-difal.md, "Comprovação dos documentos").
//
// Quem chama: SÓ um usuário logado que enxerga o documento (RLS) e pode lançar no Fiscal (analista ou acima):
//   - automaticamente, logo depois do upload (enviarDocumento);
//   - pelo botão "Conferir arquivo" do documento.
// Corpo: { "documento_id": "<uuid de fis_documentos>" }. Resposta: { ok, resultado: "confere" | "diverge" }.
// O hash vem SÓ dos bytes lidos aqui; nada que o navegador mande é usado como hash.
//
// Deploy: só por scripts/publicar.mjs (docs/PUBLICACAO.md, seção 4.1).
import { createClient } from "jsr:@supabase/supabase-js@2";

const responder = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req) => {
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);
  const autorizacao = req.headers.get("Authorization") ?? "";
  if (!autorizacao) return responder({ erro: "Não autenticado." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const chaveAnonima = Deno.env.get("SUPABASE_ANON_KEY");
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chaveAnonima || !chaveServico) return responder({ erro: "Função mal configurada." }, 500);

  let corpo: { documento_id?: string } = {};
  try { corpo = await req.json(); } catch { /* vazio */ }
  if (!corpo.documento_id || !UUID.test(corpo.documento_id)) return responder({ erro: "Documento inválido." }, 400);

  const comoUsuario = createClient(url, chaveAnonima, { global: { headers: { Authorization: autorizacao } } });
  const { data: quem, error: erroUsuario } = await comoUsuario.auth.getUser();
  if (erroUsuario || !quem.user) return responder({ erro: "Sessão inválida." }, 401);
  // Lido COMO o usuário: se a RLS não deixa ver, para aqui.
  const { data: doc } = await comoUsuario.from("fis_documentos").select("id, empresa_id, arquivo_path").eq("id", corpo.documento_id).maybeSingle();
  if (!doc) return responder({ erro: "Documento não encontrado." }, 404);
  const { data: pode } = await comoUsuario.rpc("fis_pode", { p_acao: "lancar", p_empresa: doc.empresa_id });
  if (pode !== true) return responder({ erro: "Somente analista fiscal (ou acima) confere documentos." }, 403);
  if (!doc.arquivo_path) return responder({ erro: "Documento sem arquivo." }, 409);

  const banco = createClient(url, chaveServico, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: arquivo, error: erroArquivo } = await banco.storage.from("fiscal").download(doc.arquivo_path);
  if (erroArquivo || !arquivo) return responder({ erro: "Arquivo do documento não encontrado no bucket fiscal." }, 404);
  const bytes = await arquivo.arrayBuffer();
  const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));

  const { data: resultado, error } = await banco.rpc("fis_trib_documento_conferir", { p_documento: doc.id, p_sha256: sha256, p_tamanho: bytes.byteLength });
  if (error) return responder({ erro: error.message }, 409);
  return responder({ ok: true, resultado });
});
