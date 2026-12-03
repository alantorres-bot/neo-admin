// Lógica da Edge Function fis-trib-documento-conferir (0208), separada para ser testada no Vitest com dependências simuladas
// e com o banco real das migrations (tests/db/fis-trib-documento-conferir.test.ts). Não importa nada de Deno nem de rede.
//
// Ordem (a mesma em produção e nos testes):
//   1. POST com Authorization; corpo só { documento_id } — hash, caminho ou bucket mandados pelo navegador são ignorados.
//   2. Usuário da sessão; documento lido COMO o usuário (RLS); fis_pode('lancar') na empresa do documento.
//   3. Service role: identidade do objeto ANTES do download (fis_trib_documento_objeto: caminho, id, versão, updated_at).
//   4. Download pelo caminho que veio do banco; SHA-256 e tamanho calculados aqui, dos bytes baixados.
//   5. fis_trib_documento_conferir com a identidade do passo 3: o banco recusa se o objeto mudou no meio.

export type RespostaConferencia = { status: number; corpo: { ok?: true; resultado?: string; erro?: string } };
export type ObjetoObservado = { caminho: string; objeto_id: string; versao: string; atualizado_em: string };
type Rpc<T> = { ok: true; dados: T } | { ok: false; erro: string };

export type DepsConferencia = {
  /** uid do usuário da sessão (token validado no Auth) ou null. */
  usuario: (autorizacao: string) => Promise<string | null>;
  /** Documento lido com o token do usuário: null quando a RLS não deixa ver ou não existe. */
  documentoComoUsuario: (autorizacao: string, id: string) => Promise<{ id: string; empresa_id: string; arquivo_path: string | null } | null>;
  /** fis_pode('lancar', empresa) com o token do usuário. */
  podeLancar: (autorizacao: string, empresa: string) => Promise<boolean>;
  /** service role: fis_trib_documento_objeto. */
  objetoAtual: (documento: string) => Promise<Rpc<ObjetoObservado>>;
  /** service role: bytes do bucket "fiscal". null = objeto não existe; exceção = falha do Storage. */
  baixar: (caminho: string) => Promise<Uint8Array | null>;
  /** service role: fis_trib_documento_conferir. */
  conferir: (args: { p_documento: string; p_sha256: string; p_tamanho: number; p_objeto_id: string; p_objeto_versao: string; p_objeto_atualizado_em: string }) => Promise<Rpc<string>>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const r = (status: number, corpo: RespostaConferencia["corpo"]): RespostaConferencia => ({ status, corpo });

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function tratarConferencia(req: { method: string; autorizacao: string | null; corpo: unknown }, d: DepsConferencia): Promise<RespostaConferencia> {
  if (req.method !== "POST") return r(405, { erro: "Método não permitido." });
  const autorizacao = req.autorizacao ?? "";
  if (!autorizacao) return r(401, { erro: "Não autenticado." });
  const documento = (req.corpo as { documento_id?: unknown } | null)?.documento_id;
  if (typeof documento !== "string" || !UUID.test(documento)) return r(400, { erro: "Documento inválido." });

  if (!(await d.usuario(autorizacao))) return r(401, { erro: "Sessão inválida." });
  const doc = await d.documentoComoUsuario(autorizacao, documento);
  if (!doc) return r(404, { erro: "Documento não encontrado." });
  if (!(await d.podeLancar(autorizacao, doc.empresa_id))) return r(403, { erro: "Somente analista fiscal (ou acima) confere documentos." });
  if (!doc.arquivo_path) return r(409, { erro: "Documento sem arquivo." });

  const obj = await d.objetoAtual(doc.id);
  if (!obj.ok) return r(409, { erro: obj.erro });
  let bytes: Uint8Array | null;
  try { bytes = await d.baixar(obj.dados.caminho); } catch { return r(502, { erro: "Falha ao baixar o arquivo do bucket fiscal. Nada foi registrado." }); }
  if (!bytes) return r(404, { erro: "Arquivo do documento não encontrado no bucket fiscal." });
  if (bytes.byteLength === 0) return r(409, { erro: "Arquivo vazio no bucket fiscal." });

  const c = await d.conferir({
    p_documento: doc.id, p_sha256: await sha256Hex(bytes), p_tamanho: bytes.byteLength,
    p_objeto_id: obj.dados.objeto_id, p_objeto_versao: obj.dados.versao, p_objeto_atualizado_em: obj.dados.atualizado_em,
  });
  if (!c.ok) return r(409, { erro: c.erro });
  return r(200, { ok: true, resultado: c.dados });
}
