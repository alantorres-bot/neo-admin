// Edge Function fis-trib-documento-conferir (0208): a MESMA lógica de produção (tratarConferencia, em
// supabase/functions/_shared/fis-trib-conferencia.ts) contra o banco real das migrations (PGlite) e um Storage SIMULADO que
// imita o storage-api: os bytes ficam na chave "<nome>/<version>", cada envio gera uma version nova (UUID) e sobrescrever
// mantém o id da linha. Ganchos trocam/apagam o arquivo antes, durante e depois do download para provar a corrida.
// Tokens, usuários, empresas e bytes são FICTÍCIOS.
import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { como, criarBanco, novoUsuario, type Linha } from "./harness";
import { sha256Hex, tratarConferencia, type DepsConferencia } from "../../supabase/functions/_shared/fis-trib-conferencia";

let db: PGlite;
let admin: string, semFiscal: string, leitor: string, analista: string, revisor: string, contador: string, restrito: string;
let empresaA: string, empresaB: string;
const q = (sql: string, p: unknown[] = []) => db.query<Linha>(sql, p);
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const tokens = new Map<string, string>();                   // "Bearer tok-..." -> uid (o Auth simulado)
const token = (uid: string) => { const t = `Bearer tok-${uid}`; tokens.set(t, uid); return t; };

// ───────────── Storage simulado (storage-api): linha em storage.objects + bytes em "<nome>/<version>" ─────────────
const blobs = new Map<string, Uint8Array>();
async function enviar(caminho: string, bytes: Uint8Array) {
  const versao = randomUUID();
  blobs.set(`${caminho}/${versao}`, bytes);
  const meta = JSON.stringify({ size: bytes.byteLength });
  const r = await q(`update storage.objects set version = $2, metadata = $3 where bucket_id = 'fiscal' and name = $1`, [caminho, versao, meta]);
  if (!r.affectedRows) await q(`insert into storage.objects (bucket_id, name, owner, version, metadata) values ('fiscal', $1, $2, $3, $4)`, [caminho, analista, versao, meta]);
}
const apagar = (caminho: string) => q(`delete from storage.objects where bucket_id = 'fiscal' and name = $1`, [caminho]);
const objeto = async (caminho: string) => (await q(`select id, version from storage.objects where bucket_id = 'fiscal' and name = $1`, [caminho])).rows[0];

/** Documento registrado com o SHA-256 de `registrado` e o arquivo `bytes` no bucket. */
async function novoDoc(bytes: Uint8Array, o: { registrado?: Uint8Array; empresa?: string; ficticio?: boolean; semArquivo?: boolean } = {}) {
  const caminho = `fiscal.creditos/${o.empresa ?? empresaA}/${randomUUID()}-fonte.pdf`;
  const id = (await q(`insert into fis_documentos (tipo, titulo, empresa_id, arquivo_path, nome_arquivo, tamanho_bytes, sha256, ficticio)
    values ('parecer', 'Documento fictício', $1, $2, 'fonte.pdf', $3, $4, $5) returning id`,
    [o.empresa ?? empresaA, o.semArquivo ? null : caminho, bytes.byteLength, sha(o.registrado ?? bytes), o.ficticio ?? o.semArquivo ?? false])).rows[0].id as string;  // sem arquivo, o banco só admite fictício
  if (!o.semArquivo) await enviar(caminho, bytes);
  return { id, caminho };
}
const conferencias = async (doc: string) =>
  (await q(`select resultado, sha256_calculado, tamanho_bytes, objeto_id, objeto_versao from fis_trib_documentos_conferencias where documento_id = $1 order by ordem`, [doc])).rows;

// ───────────── Dependências: as mesmas operações que index.ts faz no Supabase ─────────────
type Ganchos = {
  antesDoDownload?: () => Promise<unknown>; duranteDownload?: () => Promise<unknown>; antesDoRegistro?: () => Promise<unknown>;
  falharDownload?: boolean; falharRegistro?: string; truncar?: boolean;
};
const chamadas = { baixar: [] as string[], conferir: [] as Record<string, unknown>[] };
function deps(g: Ganchos = {}): DepsConferencia {
  const servico = async <T,>(fn: () => Promise<T>) => como(db, "service", fn);
  return {
    usuario: async (a) => tokens.get(a) ?? null,
    documentoComoUsuario: async (a, id) => (await como(db, tokens.get(a)!, () => q(`select id, empresa_id, arquivo_path from fis_documentos where id = $1`, [id]))).rows[0] as never ?? null,
    podeLancar: async (a, empresa) => (await como(db, tokens.get(a)!, () => q(`select fis_pode('lancar', $1) r`, [empresa]))).rows[0].r === true,
    objetoAtual: async (doc) => {
      try { return { ok: true, dados: (await servico(() => q(`select fis_trib_documento_objeto($1) o`, [doc]))).rows[0].o }; }
      catch (e) { return { ok: false, erro: (e as Error).message }; }
    },
    baixar: async (caminho) => {
      chamadas.baixar.push(caminho);
      if (g.falharDownload) throw new Error("Storage indisponível (simulado)");
      await g.antesDoDownload?.();
      const atual = await objeto(caminho);                    // o storage-api lê a linha e serve "<nome>/<version>"
      const bytes = atual ? blobs.get(`${caminho}/${atual.version}`) ?? null : null;
      await g.duranteDownload?.();                            // troca enquanto os bytes ainda estão chegando
      return bytes && g.truncar ? bytes.slice(0, -1) : bytes;
    },
    conferir: async (args) => {
      chamadas.conferir.push(args);
      await g.antesDoRegistro?.();
      if (g.falharRegistro) return { ok: false, erro: g.falharRegistro };
      try {
        return { ok: true, dados: (await servico(() => q(`select fis_trib_documento_conferir($1, $2, $3, $4, $5, $6) r`,
          [args.p_documento, args.p_sha256, args.p_tamanho, args.p_objeto_id, args.p_objeto_versao, args.p_objeto_atualizado_em]))).rows[0].r };
      } catch (e) { return { ok: false, erro: (e as Error).message }; }
    },
  };
}
const pedir = (quem: string | null, corpo: unknown, g: Ganchos = {}, method = "POST") =>
  tratarConferencia({ method, autorizacao: quem ? token(quem) : null, corpo }, deps(g));
const conferirDoc = (doc: string, g: Ganchos = {}) => pedir(analista, { documento_id: doc }, g);

const BYTES = new TextEncoder().encode("Parecer FICTICIO de teste da conferencia de bytes (0208)");
const OUTROS = new TextEncoder().encode("Outro arquivo FICTICIO, com bytes diferentes");

beforeAll(async () => {
  db = await criarBanco();
  admin = await novoUsuario(db, "admin@neo.com");
  semFiscal = await novoUsuario(db, "sem-fiscal@neo.com", { financeiro: "operador" });
  leitor = await novoUsuario(db, "leitor@neo.com", { fiscal: "consulta" });
  analista = await novoUsuario(db, "analista@neo.com", { fiscal: "operador" });
  revisor = await novoUsuario(db, "revisor@neo.com", { fiscal: "gestor" });
  contador = await novoUsuario(db, "contador@neo.com", { fiscal: "gestor" });
  restrito = await novoUsuario(db, "restrito@neo.com", { fiscal: "operador" });
  empresaA = (await q(`insert into empresas (razao_social, nome_curto, cnpj) values ('Empresa A (FICTÍCIA)', 'A', '11.222.333/0001-81') returning id`)).rows[0].id;
  empresaB = (await q(`insert into empresas (razao_social, nome_curto, cnpj) values ('Empresa B (FICTÍCIA)', 'B', '11.444.777/0001-61') returning id`)).rows[0].id;
  await como(db, admin, () => q(`select fis_definir_membro($1, 'contador', null)`, [contador]));
  await como(db, admin, () => q(`select fis_definir_membro($1, 'revisor', null)`, [revisor]));
  await como(db, admin, () => q(`select fis_definir_membro($1, 'analista', $2::uuid[])`, [restrito, `{${empresaA}}`]));
});

describe("Edge fis-trib-documento-conferir: autenticação e autorização", () => {
  it("método diferente de POST: 405, nada é lido", async () => {
    chamadas.baixar.length = 0;
    expect((await pedir(analista, { documento_id: randomUUID() }, {}, "GET")).status).toBe(405);
    expect(chamadas.baixar).toEqual([]);
  });
  it("sem Authorization: 401", async () => {
    expect(await pedir(null, { documento_id: randomUUID() })).toMatchObject({ status: 401, corpo: { erro: "Não autenticado." } });
  });
  it("token inválido: 401", async () => {
    const { id } = await novoDoc(BYTES);
    expect(await tratarConferencia({ method: "POST", autorizacao: "Bearer forjado", corpo: { documento_id: id } }, deps()))
      .toMatchObject({ status: 401, corpo: { erro: "Sessão inválida." } });
    expect(await conferencias(id)).toEqual([]);
  });
  it("UUID inválido ou corpo vazio: 400", async () => {
    expect((await pedir(analista, { documento_id: "1; drop table x" })).status).toBe(400);
    expect((await pedir(analista, null)).status).toBe(400);
  });
  it("usuário sem acesso ao Fiscal: a RLS não mostra o documento (404) e nada é baixado", async () => {
    const { id } = await novoDoc(BYTES);
    chamadas.baixar.length = 0;
    expect((await pedir(semFiscal, { documento_id: id })).status).toBe(404);
    expect(chamadas.baixar).toEqual([]);
  });
  it("usuário que lê o Fiscal mas não pode lançar: 403", async () => {
    const { id } = await novoDoc(BYTES);
    expect((await pedir(leitor, { documento_id: id })).status).toBe(403);
    expect(await conferencias(id)).toEqual([]);
  });
  it("analista autorizado: confere", async () => {
    const { id } = await novoDoc(BYTES);
    expect(await pedir(analista, { documento_id: id })).toEqual({ status: 200, corpo: { ok: true, resultado: "confere" } });
  });
  it("revisor e contador (nível superior): conferem", async () => {
    for (const quem of [revisor, contador]) {
      const { id } = await novoDoc(BYTES);
      expect((await pedir(quem, { documento_id: id })).corpo.resultado).toBe("confere");
    }
  });
  it("documento inexistente: 404", async () => {
    expect((await pedir(analista, { documento_id: randomUUID() })).status).toBe(404);
  });
  it("documento sem arquivo (o banco só o admite fictício): 409 sem baixar nada", async () => {
    const { id } = await novoDoc(BYTES, { semArquivo: true });
    chamadas.baixar.length = 0;
    expect(await pedir(analista, { documento_id: id })).toMatchObject({ status: 409, corpo: { erro: "Documento sem arquivo." } });
    expect(chamadas.baixar).toEqual([]);
  });
  it("documento fictício: recusado pelo banco", async () => {
    const { id } = await novoDoc(BYTES, { ficticio: true });
    expect(await pedir(analista, { documento_id: id })).toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/fictício/) } });
    expect(await conferencias(id)).toEqual([]);
  });
});

describe("Edge fis-trib-documento-conferir: integridade dos bytes", () => {
  it("hash calculado dos bytes baixados (não do registro) e tamanho real gravados na conferência", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    await conferirDoc(id);
    const o = await objeto(caminho);
    expect(await conferencias(id)).toEqual([{ resultado: "confere", sha256_calculado: sha(BYTES), tamanho_bytes: BYTES.byteLength, objeto_id: o.id, objeto_versao: o.version }]);
    expect(await sha256Hex(BYTES)).toBe(sha(BYTES));
  });
  it("hash divergente: registra 'diverge' e a pendência continua", async () => {
    const { id } = await novoDoc(BYTES, { registrado: OUTROS });
    expect((await conferirDoc(id)).corpo.resultado).toBe("diverge");
    expect((await conferencias(id))[0]).toMatchObject({ resultado: "diverge", sha256_calculado: sha(BYTES) });
    expect((await como(db, leitor, () => q(`select fis_trib_documento_pendencia($1) r`, [id]))).rows[0].r).toMatch(/não confere/);
  });
  it("arquivo ausente do bucket: recusado antes do download", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    await apagar(caminho);
    chamadas.baixar.length = 0;
    expect(await conferirDoc(id)).toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/não existe no bucket fiscal/) } });
    expect(chamadas.baixar).toEqual([]);
  });
  it("linha no banco mas bytes ausentes no Storage: 404, nada registrado", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    blobs.delete(`${caminho}/${(await objeto(caminho)).version}`);
    expect((await conferirDoc(id)).status).toBe(404);
    expect(await conferencias(id)).toEqual([]);
  });
  it("falha no download: 502, nada registrado", async () => {
    const { id } = await novoDoc(BYTES);
    expect((await conferirDoc(id, { falharDownload: true })).status).toBe(502);
    expect(await conferencias(id)).toEqual([]);
  });
  it("falha na chamada RPC: erro devolvido, sem sucesso", async () => {
    const { id } = await novoDoc(BYTES);
    expect(await conferirDoc(id, { falharRegistro: "conexão perdida (simulado)" })).toEqual({ status: 409, corpo: { erro: "conexão perdida (simulado)" } });
    expect(await conferencias(id)).toEqual([]);
  });
  it("bytes baixados com tamanho diferente do objeto no Storage (download truncado): recusado", async () => {
    const { id } = await novoDoc(BYTES);
    expect(await conferirDoc(id, { truncar: true })).toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/diferem do tamanho/) } });
    expect(await conferencias(id)).toEqual([]);
  });
});

describe("Edge fis-trib-documento-conferir: manipulação", () => {
  it("hash, caminho e bucket mandados no corpo são ignorados: vale o caminho do banco e o hash dos bytes", async () => {
    const { id, caminho } = await novoDoc(BYTES, { registrado: OUTROS });
    chamadas.baixar.length = 0; chamadas.conferir.length = 0;
    const r = await pedir(analista, { documento_id: id, sha256: sha(OUTROS), p_sha256: sha(OUTROS), caminho: "outro/arquivo.pdf", bucket: "publico" });
    expect(r.corpo.resultado).toBe("diverge");                 // o hash "certo" do corpo não fez conferir
    expect(chamadas.baixar).toEqual([caminho]);
    expect(chamadas.conferir[0].p_sha256).toBe(sha(BYTES));
  });
  it("documento de outra empresa, para usuário restrito a uma empresa: 404 (RLS)", async () => {
    const { id } = await novoDoc(BYTES, { empresa: empresaB });
    expect((await pedir(restrito, { documento_id: id })).status).toBe(404);
    const { id: daA } = await novoDoc(BYTES, { empresa: empresaA });
    expect((await pedir(restrito, { documento_id: daA })).corpo.resultado).toBe("confere");
  });
  it("usuário autenticado não chama as RPCs restritas diretamente (nem o contador)", async () => {
    const { id } = await novoDoc(BYTES);
    const o = await objeto((await q(`select arquivo_path p from fis_documentos where id = $1`, [id])).rows[0].p);
    for (const quem of [analista, contador, admin]) {
      await expect(como(db, quem, () => q(`select fis_trib_documento_conferir($1, $2, $3, $4, $5, now())`, [id, sha(BYTES), BYTES.byteLength, o.id, o.version])))
        .rejects.toThrow(/permission denied/);
      await expect(como(db, quem, () => q(`select fis_trib_documento_objeto($1)`, [id]))).rejects.toThrow(/permission denied/);
    }
    await expect(como(db, "anon", () => q(`select fis_trib_documento_objeto($1)`, [id]))).rejects.toThrow(/permission denied/);
  });
  it("o gateway da função exige JWT (supabase/config.toml), além da conferência interna", () => {
    const toml = readFileSync(join(process.cwd(), "supabase", "config.toml"), "utf8");
    expect(/\[functions\.fis-trib-documento-conferir\]\s*\nverify_jwt\s*=\s*true/.test(toml)).toBe(true);
  });
});

describe("Edge fis-trib-documento-conferir: arquivo trocado no meio da conferência", () => {
  it("arquivo não alterado: confere", async () => {
    const { id } = await novoDoc(BYTES);
    expect((await conferirDoc(id)).corpo.resultado).toBe("confere");
  });
  it("substituído ANTES de a função ler a identidade: confere os bytes novos (diverge do registro) e grava a versão nova", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    await enviar(caminho, OUTROS);
    expect((await conferirDoc(id)).corpo.resultado).toBe("diverge");
    expect((await conferencias(id))[0]).toMatchObject({ sha256_calculado: sha(OUTROS), objeto_versao: (await objeto(caminho)).version });
  });
  it("substituído entre a leitura da identidade e o download: recusado, nada registrado", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    expect(await conferirDoc(id, { antesDoDownload: () => enviar(caminho, BYTES) }))
      .toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/mudou no bucket durante a conferência/) } });
    expect(await conferencias(id)).toEqual([]);
  });
  it("substituído DURANTE o download (mesmo com bytes idênticos): recusado", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    expect((await conferirDoc(id, { duranteDownload: () => enviar(caminho, BYTES) })).status).toBe(409);
    expect(await conferencias(id)).toEqual([]);
  });
  it("bytes antigos + metadados novos: troca depois do download e antes do registro é recusada", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    // o cenário do risco: baixou os bytes certos; antes do registro, alguém pôs OUTRO arquivo no lugar
    expect(await conferirDoc(id, { antesDoRegistro: () => enviar(caminho, OUTROS) }))
      .toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/mudou no bucket/) } });
    expect(await conferencias(id)).toEqual([]);
  });
  it("excluído durante a conferência: recusado", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    expect(await conferirDoc(id, { duranteDownload: () => apagar(caminho) }))
      .toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/não existe no bucket fiscal/) } });
    expect(await conferencias(id)).toEqual([]);
  });
  it("recriado no mesmo caminho com nova identidade (mesmos bytes): recusado", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    const antes = (await objeto(caminho)).id;
    const r = await conferirDoc(id, { antesDoRegistro: async () => { await apagar(caminho); await enviar(caminho, BYTES); } });
    expect((await objeto(caminho)).id).not.toBe(antes);
    expect(r.status).toBe(409);
    expect(await conferencias(id)).toEqual([]);
  });
  it("conferência antiga não valida depois da troca; conferência nova legítima valida, sem apagar o histórico", async () => {
    const { id, caminho } = await novoDoc(BYTES);
    expect((await conferirDoc(id)).corpo.resultado).toBe("confere");
    const fonte = (await como(db, analista, () => q(`select fis_trib_fonte_registrar($1::jsonb) r`,
      [JSON.stringify({ tipo: "parecer", referencia: "Parecer fictício de teste", documento_id: id })]))).rows[0].r;
    const param = (await como(db, analista, () => q(`select fis_trib_parametro_registrar($1::jsonb) r`,
      [JSON.stringify({ uf: "RR", tipo: "fcp", percentual: 1, vigencia_inicio: "2030-01-01", fontes: [fonte] })]))).rows[0].r;
    const validar = () => como(db, contador, () => q(`select fis_trib_parametro_validar($1, $2, 'Conferido no documento (teste fictício)')`, [param, fonte]));

    await como(db, "service", () => enviar(caminho, BYTES));    // sobrescrito pelo serviço depois da conferência
    await expect(validar()).rejects.toThrow(/mudou no bucket depois da conferência/);

    expect((await conferirDoc(id)).corpo.resultado).toBe("confere");
    await validar();
    expect((await q(`select status::text s from fis_trib_parametros where id = $1`, [param])).rows[0].s).toBe("validada");
    const hist = await conferencias(id);
    expect(hist).toHaveLength(2);                              // a anterior continua lá
    expect(hist[0].objeto_versao).not.toBe(hist[1].objeto_versao);
    const dec = (await q(`select dados from fis_decisoes where alvo_id = $1 and decisao = 'validada'`, [param])).rows[0].dados;
    expect(dec.versao).toBe((await objeto(caminho)).version);
  });
});
