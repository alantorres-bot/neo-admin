import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { como, criarBanco, novoUsuario, type Linha } from "./harness";

let db: PGlite;
let finConsulta: string, finOperador: string;
let empresa: string;

const q = (sql: string, p: unknown[] = []) => db.query<Linha>(sql, p);
const rpc = (usuario: string, sql: string, p: unknown[] = []) => como(db, usuario, () => q(sql, p));
const servico = (sql: string, p: unknown[] = []) => como(db, "service", () => q(sql, p));
const estab = async (padrao: string) => (await q(`select id from crt_estabelecimentos where padrao = $1`, [padrao])).rows[0].id as string;
const reservar = (u: string, nome: string, est: string | null = null, cat = 17, grupo = 22, item = 3) =>
  rpc(u, `select crt_reservar_cadastro_fornecedor($1, $2, $3, $4, $5, $6) as id`, [empresa, nome, cat, grupo, item, est]);

beforeAll(async () => {
  db = await criarBanco();
  await novoUsuario(db, "admin@neo.com");
  finConsulta = await novoUsuario(db, "consulta@neo.com", { financeiro: "consulta" });
  finOperador = await novoUsuario(db, "operador@neo.com", { financeiro: "operador" });
  empresa = (await q(`insert into empresas (razao_social, nome_curto, codigo_erp) values ('Neo', 'Neo', '1') returning id`)).rows[0].id;
  await q(`insert into cap_fornecedores (empresa_id, cod_fornecedor, nome, nome_fantasia) values ($1, '928', 'GOOGLE SUITE', null)`, [empresa]);
});

describe("configuração e marketplace (0140)", () => {
  it("endereço único dos 'Outros' e Mercado Livre como marketplace", async () => {
    const cfg = (await q(`select valor from configuracoes where chave = 'financeiro.cartao.fornecedor_outros'`)).rows[0].valor;
    expect(cfg).toMatchObject({ endereco: "RUA CANADA", numero: "277", bairro: "SANTA ROSA", cep: "78040050", codCategoria: 17, codGrupo: 22 });
    expect((await q(`select padrao from crt_estabelecimentos where marketplace order by padrao`)).rows.map((r) => r.padrao)).toEqual(["EBAZAR", "MERCADO*MERCADOLIVRE", "MERCADOLIVRE"]);
  });
});

describe("cadastrar fornecedor 'Outros'", () => {
  it("chave desligada, consulta, nome existente e marketplace são recusados", async () => {
    await expect(reservar(finOperador, "NUVIAGENS")).rejects.toThrow(/desligado/);
    await q(`update configuracoes set valor = 'true'::jsonb where chave = 'financeiro.cartao.lancar_no_erp'`);
    await expect(reservar(finConsulta, "NUVIAGENS")).rejects.toThrow(/Somente operador/);
    await expect(reservar(finOperador, "google suite")).rejects.toThrow(/928 · GOOGLE SUITE/);
    await expect(reservar(finOperador, "MERCADO LIVRE", await estab("MERCADOLIVRE"))).rejects.toThrow(/Marketplace/);
    await expect(reservar(finOperador, "X")).rejects.toThrow(/2 a 60/);
    await expect(reservar(finOperador, "LOJA", null, 0, 22)).rejects.toThrow(/categoria/);
    await expect(reservar(finOperador, "LOJA", null, 17, 22, 13)).rejects.toThrow(/conta de fluxo ativa/);   // 22/13 está inativa
  });
  it("monta o corpo tipo 3 com o endereço fixo; o mesmo nome não entra duas vezes; cadastrado vai para o espelho e para a sugestão", async () => {
    const nuv = await estab("NUVIAGENS");
    const id = (await reservar(finOperador, "  nuviagens  turismo ", nuv, 18, 13, 6)).rows[0].id;
    const r = (await q(`select nome, payload from crt_fornecedores_cadastrados where id = $1`, [id])).rows[0];
    expect(r.nome).toBe("NUVIAGENS TURISMO");
    expect(r.payload).toEqual({ nome: "NUVIAGENS TURISMO", nomeFantasia: "NUVIAGENS TURISMO", situacao: 1, classificacao: 3, codCategoria: 18, codGrupo: 13, item: 6,
      endereco: "RUA CANADA", numero: "277", bairro: "SANTA ROSA", cep: "78040050", cidade: "CUIABA", estado: "MT", inscEstadual: "ISENTO", codIbge: "5103403" });
    await expect(reservar(finOperador, "Nuviagens Turismo")).rejects.toThrow(/já está sendo/);
    await expect(rpc(finOperador, `select crt_iniciar_cadastro_fornecedor($1)`, [id])).rejects.toThrow(/permission denied/);
    await servico(`select crt_iniciar_cadastro_fornecedor($1)`, [id]);
    await servico(`select crt_concluir_cadastro_fornecedor($1, '1500', '{"codFornecedor":1500}'::jsonb, null)`, [id]);
    expect((await q(`select nome from cap_fornecedores where empresa_id = $1 and cod_fornecedor = '1500'`, [empresa])).rows[0].nome).toBe("NUVIAGENS TURISMO");
    expect((await q(`select lancamento_erp from crt_estabelecimentos where id = $1`, [nuv])).rows[0].lancamento_erp.codFornecedor).toBe(1500);
    await expect(servico(`update crt_fornecedores_cadastrados set nome = 'X' where id = $1`, [id])).rejects.toThrow(/imutável/);
    await expect(servico(`delete from crt_fornecedores_cadastrados where id = $1`, [id])).rejects.toThrow(/não podem ser excluídos/);
  });
  it("erro do Consistem libera nova tentativa; sem resposta é resolvido à mão", async () => {
    const a = (await reservar(finOperador, "POSTO SAO JOSE")).rows[0].id;
    await servico(`select crt_iniciar_cadastro_fornecedor($1)`, [a]);
    await servico(`select crt_concluir_cadastro_fornecedor($1, null, null, 'Consistem HTTP 400: grupo inválido')`, [a]);
    const b = (await reservar(finOperador, "POSTO SAO JOSE")).rows[0].id;
    await servico(`select crt_iniciar_cadastro_fornecedor($1)`, [b]);
    await expect(rpc(finOperador, `select crt_resolver_cadastro_fornecedor($1, '77', '')`, [b])).rejects.toThrow(/conferido/);
    await rpc(finOperador, `select crt_resolver_cadastro_fornecedor($1, '1501', 'achei no Consistem')`, [b]);
    expect((await q(`select situacao, cod_fornecedor from crt_fornecedores_cadastrados where id = $1`, [b])).rows[0]).toEqual({ situacao: "cadastrado", cod_fornecedor: "1501" });
  });
  it("ligar estabelecimento a fornecedor existente; marketplace não liga", async () => {
    const google = await estab("GOOGLE");
    await expect(rpc(finConsulta, `select crt_ligar_fornecedor($1, '928')`, [google])).rejects.toThrow(/Somente operador/);
    await rpc(finOperador, `select crt_ligar_fornecedor($1, '928')`, [google]);
    expect((await q(`select lancamento_erp from crt_estabelecimentos where id = $1`, [google])).rows[0].lancamento_erp).toMatchObject({ codFornecedor: 928 });
    await expect(rpc(finOperador, `select crt_ligar_fornecedor($1, '624')`, [await estab("MERCADOLIVRE")])).rejects.toThrow(/Marketplace/);
  });
});

describe("próximo código (0142)", () => {
  it("maior código do espelho + 1, só para a service role", async () => {
    expect((await servico(`select crt_proximo_codigo_fornecedor($1) as n`, [empresa])).rows[0].n).toBe(1502);
    await expect(rpc(finOperador, `select crt_proximo_codigo_fornecedor($1)`, [empresa])).rejects.toThrow(/permission denied/);
  });
});

describe("listas do Consistem (0143)", () => {
  it("plano de 22/12/2026 (0194): 270 contas, 234 ativas; locadoras em 13/5; textos recalculados", async () => {
    expect((await q(`select count(*)::int as n, count(*) filter (where ativa)::int as ativas from cap_contas_fluxo`)).rows[0]).toEqual({ n: 270, ativas: 234 });
    expect((await q(`select padrao, lancamento_erp -> 'grupoContaFluxoCaixa' as g, lancamento_erp -> 'contaFluxoCaixa' as i, conta_fluxo from crt_estabelecimentos where padrao in ('LOCADORA', 'LOCALIZA', 'MOVIDA', 'UNIDAS') order by padrao`)).rows)
      .toEqual(["LOCADORA", "LOCALIZA", "MOVIDA", "UNIDAS"].map((padrao) => ({ padrao, g: 13, i: 5, conta_fluxo: "Viagens e Lobby" })));
    expect((await q(`select e.padrao from crt_estabelecimentos e where conta_fluxo_recusa(e.lancamento_erp - 'codFornecedor') is not null and e.lancamento_erp ? 'grupoContaFluxoCaixa'`)).rows).toEqual([]);
    expect((await q(`select count(*)::int as n from crt_cartoes where lancamento_encargos ? 'contaFluxoCaixa'`)).rows[0].n).toBe(0);
  });
  it("categorias e contas de fluxo carregadas; alimentação 12/6; marketplace sem conta", async () => {
    expect((await q(`select count(*)::int as n from cap_categorias_fornecedor`)).rows[0].n).toBe(27);
    expect((await q(`select descricao from cap_contas_fluxo where grupo = 22 and item = 26`)).rows[0].descricao).toBe("Rep. Locação a Terceiro");
    expect((await q(`select lancamento_erp from crt_estabelecimentos where padrao = 'PADARIA'`)).rows[0].lancamento_erp).toMatchObject({ grupoContaFluxoCaixa: 12, contaFluxoCaixa: 6 });
    expect((await q(`select lancamento_erp from crt_estabelecimentos where padrao = 'MERCADOLIVRE'`)).rows[0].lancamento_erp).toBeNull();
  });
});

describe("fornecedores genéricos por tipo (0144)", () => {
  it("cada estabelecimento sugere o fornecedor e a conta do seu tipo; genéricos deixam de ser por compra", async () => {
    const erp = async (p: string) => (await q(`select lancamento_erp, fornecedor_por_compra from crt_estabelecimentos where padrao = $1`, [p])).rows[0];
    expect(await erp("HOTEL")).toMatchObject({ lancamento_erp: { codFornecedor: 1372, grupoContaFluxoCaixa: 13, contaFluxoCaixa: 7 }, fornecedor_por_compra: false });
    expect((await erp("LATAM")).lancamento_erp).toMatchObject({ codFornecedor: 1374, grupoContaFluxoCaixa: 13, contaFluxoCaixa: 6, contaContabilDebito: 3338 });
    expect((await erp("SEM PARAR")).lancamento_erp).toMatchObject({ codFornecedor: 1373, contaFluxoCaixa: 8 });
    expect((await erp("GOOGLE")).lancamento_erp).toMatchObject({ codFornecedor: 928 });
    expect((await erp("DROGARIA")).lancamento_erp).toEqual({ codFornecedor: 1381, grupoContaFluxoCaixa: 12, contaFluxoCaixa: 24 });
    expect((await erp("MERCADOLIVRE")).lancamento_erp).toBeNull();
    expect((await q(`select count(*)::int as n from crt_estabelecimentos where fornecedor_por_compra`)).rows[0].n).toBe(0);
  });
});

describe("texto da conta de fluxo (0145)", () => {
  it("o texto segue a conta codificada, inclusive em alterações", async () => {
    const txt = async (p: string) => (await q(`select conta_fluxo from crt_estabelecimentos where padrao = $1`, [p])).rows[0].conta_fluxo;
    expect(await txt("UBER")).toBe("Viagens e Lobby");
    expect(await txt("SEM PARAR")).toBe("Pedágios");
    expect(await txt("CORREIOS")).toBe("Correios e Malotes");
    expect(await txt("MERCADOLIVRE")).toBeNull();
    await q(`update crt_estabelecimentos set lancamento_erp = lancamento_erp || '{"grupoContaFluxoCaixa": 13, "contaFluxoCaixa": 6}' where padrao = 'UBER'`);
    expect(await txt("UBER")).toBe("Passagens");
  });
});
