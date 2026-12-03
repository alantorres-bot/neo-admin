// Edge Function do Fiscal (Central de Inteligência Tributária, migration 0208): CONFERE os bytes de um documento do bucket
// "fiscal". Lógica e ordem dos passos em ../_shared/fis-trib-conferencia.ts (testada em tests/db/fis-trib-documento-conferir.test.ts);
// aqui só a ligação com o Supabase. Sem conferência "confere" sobre o objeto atual, o documento não serve de prova para
// validar parâmetro tributário (docs/modulos/fiscal-difal.md, "Comprovação dos documentos").
//
// Quem chama: usuário logado que enxerga o documento (RLS) e pode lançar no Fiscal (analista ou acima), logo depois do
// upload (enviarDocumento) ou pelo botão "Conferir arquivo". O gateway também exige JWT (supabase/config.toml).
// Corpo: { "documento_id": "<uuid>" }. Resposta: { ok, resultado: "confere" | "diverge" } ou { erro }.
//
// Deploy: só por scripts/publicar.mjs (docs/PUBLICACAO.md, seção 4.1).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { tratarConferencia, type DepsConferencia } from "../_shared/fis-trib-conferencia.ts";

const responder = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const chaveAnonima = Deno.env.get("SUPABASE_ANON_KEY");
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chaveAnonima || !chaveServico) return responder({ erro: "Função mal configurada." }, 500);

  const comoUsuario = (autorizacao: string) => createClient(url, chaveAnonima, { global: { headers: { Authorization: autorizacao } } });
  const banco = createClient(url, chaveServico, { auth: { autoRefreshToken: false, persistSession: false } });
  const deps: DepsConferencia = {
    usuario: async (a) => (await comoUsuario(a).auth.getUser()).data.user?.id ?? null,
    documentoComoUsuario: async (a, id) =>
      (await comoUsuario(a).from("fis_documentos").select("id, empresa_id, arquivo_path").eq("id", id).maybeSingle()).data,
    podeLancar: async (a, empresa) => (await comoUsuario(a).rpc("fis_pode", { p_acao: "lancar", p_empresa: empresa })).data === true,
    objetoAtual: async (documento) => {
      const { data, error } = await banco.rpc("fis_trib_documento_objeto", { p_documento: documento });
      return error ? { ok: false, erro: error.message } : { ok: true, dados: data };
    },
    baixar: async (caminho) => {
      const { data, error } = await banco.storage.from("fiscal").download(caminho);
      if (error) {
        const status = (error as { status?: number; statusCode?: string }).status ?? Number((error as { statusCode?: string }).statusCode);
        if (status === 404 || status === 400) return null;
        throw error;
      }
      return new Uint8Array(await data.arrayBuffer());
    },
    conferir: async (args) => {
      const { data, error } = await banco.rpc("fis_trib_documento_conferir", args);
      return error ? { ok: false, erro: error.message } : { ok: true, dados: data };
    },
  };
  let corpo: unknown = null;
  try { corpo = await req.json(); } catch { /* vazio: tratarConferencia responde 400 */ }
  const r = await tratarConferencia({ method: req.method, autorizacao: req.headers.get("Authorization"), corpo }, deps);
  return responder(r.corpo, r.status);
});
