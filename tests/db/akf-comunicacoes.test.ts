import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { como, criarBanco, novoUsuario, type Linha } from "./harness";

// Central de Comunicações da AKF: núcleo (0190) e prorrogação (0191).
let db: PGlite;
let finConsulta: string, finOperador: string, outroOperador: string;
let empresa: string, cliente: string;
let contador = 0;

const q = (sql: string, p: unknown[] = []) => db.query<Linha>(sql, p);
const mais = async (dias: number) => (await q(`select ((now() at time zone 'America/Cuiaba')::date + $1::int)::text as d`, [dias])).rows[0].d as string;

/** Título a vencer em `dias` dias. `naAkf` = portador 998 (cedido pelo gatilho da 0112). Documento com 4 = Filial Contagem. */
async function titulo(opcoes: { valor?: number; dias?: number; naAkf?: boolean; contagem?: boolean } = {}) {
  const n = ++contador;
  return (await q(
    `insert into rec_titulos (empresa_id, contraparte_id, documento, parcela, emissao, vencimento, valor, estagio, cod_portador)
     values ($1, $2, $3, '1', (now() at time zone 'America/Cuiaba')::date - 30, (now() at time zone 'America/Cuiaba')::date + $4::int, $5, 'boleto_enviado', $6) returning id`,
    [empresa, cliente, `${opcoes.contagem ? "4" : "7"}${String(n).padStart(4, "0")}`, opcoes.dias ?? 20, opcoes.valor ?? 1000, opcoes.naAkf === false ? "91" : "998"],
  )).rows[0].id as string;
}
type ItemP = { titulo_id: string; parte_id?: string; vencimento_novo: string | null; justificativa?: string };
const prorrogar = (usuario: string, itens: ItemP[], motivo = "Cliente pediu nova programação de pagamento.", chave: string | null = null) =>
  como(db, usuario, () => q(`select akf_criar_prorrogacao($1::jsonb, $2, true, $3::uuid) as r`, [JSON.stringify(itens), motivo, chave])).then((r) => r.rows[0].r);

/** Leva a operação a "solicitada" como a Edge faz (mensagem com rascunho + akf_marcar_solicitada). */
async function rascunho(operacao: string) {
  const akf = (await q(`select id from contrapartes where nome = 'AKF Securitizadora'`)).rows[0].id;
  const msg = (await como(db, finOperador, () => q(
    `insert into mensagens (modulo, contraparte_id, canal, destinatario, assunto, corpo, status)
     values ('financeiro.akf', $1, 'email', 'kayza@akfsec.com.br', 'PRORROGAÇÃO', 'corpo', 'rascunho') returning id`, [akf],
  ))).rows[0].id;
  await como(db, "service", () => q(`update mensagens set id_externo = 'r-x' where id = $1`, [msg]));
  await como(db, "service", () => q(`select akf_marcar_solicitada($1::uuid, $2::uuid, $3::uuid, 'financeiro@neoformas.com.br', 't-1')`, [operacao, msg, finOperador]));
}
const status = async (id: string) => (await q(`select status from akf_operacoes where id = $1`, [id])).rows[0].status;

beforeAll(async () => {
  db = await criarBanco();
  await novoUsuario(db, "admin@neo.com");
  finConsulta = await novoUsuario(db, "consulta@neo.com", { financeiro: "consulta" });
  finOperador = await novoUsuario(db, "operador@neo.com", { financeiro: "operador" });
  outroOperador = await novoUsuario(db, "outro@neo.com", { financeiro: "operador" });
  empresa = (await q(`insert into empresas (razao_social, nome_curto) values ('Neo Teste Ltda', 'Neo') returning id`)).rows[0].id;
  cliente = (await q(`insert into contrapartes (nome, tipos, codigo_erp, documento) values ('FORTE CONSTRUTORA', '{cliente}', 'c1', '12345678000199') returning id`)).rows[0].id;
});

describe("0190: tipo e idempotência", () => {
  it("antecipação antiga continua tipo antecipação; a mesma chave devolve a mesma operação", async () => {
    const t = await titulo({ naAkf: false });
    const chave = "11111111-1111-4111-8111-111111111111";
    const a = (await como(db, finOperador, () => q(`select akf_criar_solicitacao($1::jsonb, null, null, $2::uuid) as r`, [JSON.stringify([{ titulo_id: t }]), chave]))).rows[0].r;
    const b = (await como(db, finOperador, () => q(`select akf_criar_solicitacao($1::jsonb, null, null, $2::uuid) as r`, [JSON.stringify([{ titulo_id: t }]), chave]))).rows[0].r;
    expect(b).toMatchObject({ id: a.id, numero: a.numero, repetida: true });
    expect((await q(`select tipo, tipo_rotulo, unidade from akf_operacoes where id = $1`, [a.id])).rows[0]).toEqual({ tipo: "antecipacao", tipo_rotulo: "antecipação", unidade: "matriz" });
    // outra pessoa com a mesma chave não pega a operação alheia
    await expect(como(db, outroOperador, () => q(`select akf_criar_solicitacao($1::jsonb, null, null, $2::uuid)`, [JSON.stringify([{ titulo_id: t }]), chave]))).rejects.toThrow(/Chave de formulário já usada/);
  });
});

describe("0191: akf_criar_prorrogacao", () => {
  it("só aceita título na AKF, com novo vencimento depois do atual, a partir de hoje e até 3 anos", async () => {
    const fora = await titulo({ naAkf: false });
    await expect(prorrogar(finOperador, [{ titulo_id: fora, vencimento_novo: await mais(40) }])).rejects.toThrow(/não está na carteira da AKF/);
    const t = await titulo({ dias: 20 });
    await expect(prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: null }])).rejects.toThrow(/Informe o novo vencimento/);
    await expect(prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: await mais(20) }])).rejects.toThrow(/deve ser depois do atual/);
    await expect(prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: await mais(20 + 365 * 3 + 2) }])).rejects.toThrow(/passa de 3 anos/);
    const vencido = await titulo({ dias: -10 });
    await expect(prorrogar(finOperador, [{ titulo_id: vencido, vencimento_novo: await mais(-1) }])).rejects.toThrow(/anterior a hoje/);
    await expect(prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: await mais(40) }], "x")).rejects.toThrow(/Informe o motivo/);
    await expect(prorrogar(finConsulta, [{ titulo_id: t, vencimento_novo: await mais(40) }])).rejects.toThrow(/Somente operador/);
    // nada ficou gravado pelas tentativas recusadas
    expect(Number((await q(`select count(*) as n from akf_operacao_titulos where titulo_id = $1`, [t])).rows[0].n)).toBe(0);
  });

  it("grava a prorrogação com vencimento atual e novo, sem mexer no título; não aceita duas abertas nem unidades misturadas", async () => {
    const t = await titulo({ dias: 20, valor: 2500 });
    const novo = await mais(50);
    const r = await prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: novo, justificativa: "condição comercial" }]);
    expect(r).toMatchObject({ itens: 1, total: 2500 });
    const o = (await q(`select tipo, status, unidade, motivo, cancelar_boleto from akf_operacoes where id = $1`, [r.id])).rows[0];
    expect(o).toEqual({ tipo: "prorrogacao", status: "rascunho", unidade: "matriz", motivo: "Cliente pediu nova programação de pagamento.", cancelar_boleto: true });
    const i = (await q(`select vencimento::text, vencimento_novo::text, valor_solicitado::float as v, justificativa, parte_id from akf_operacao_titulos where operacao_id = $1`, [r.id])).rows[0];
    expect(i).toEqual({ vencimento: await mais(20), vencimento_novo: novo, v: 2500, justificativa: "condição comercial", parte_id: null });
    expect((await q(`select vencimento::text from rec_titulos where id = $1`, [t])).rows[0].vencimento).toBe(await mais(20));
    await expect(prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: await mais(60) }])).rejects.toThrow(/já está em outra prorrogação em aberto/);
    const mg = await titulo({ contagem: true });
    await expect(prorrogar(finOperador, [{ titulo_id: await titulo(), vencimento_novo: novo }, { titulo_id: mg, vencimento_novo: novo }])).rejects.toThrow(/Uma prorrogação por unidade/);
  });

  it("parte antecipada: só a parte ativa de título que não está inteiro na AKF", async () => {
    const t = await titulo({ naAkf: false, valor: 3000 });
    const parte = (await q(`insert into akf_desdobramentos (titulo_id, valor, vencimento) values ($1, 1200, (now() at time zone 'America/Cuiaba')::date + 15) returning id`, [t])).rows[0].id;
    const r = await prorrogar(finOperador, [{ titulo_id: t, parte_id: parte, vencimento_novo: await mais(45) }]);
    const i = (await q(`select valor_solicitado::float as v, parcial, vencimento::text from akf_operacao_titulos where operacao_id = $1`, [r.id])).rows[0];
    expect(i).toEqual({ v: 1200, parcial: true, vencimento: await mais(15) });
    const inteiro = await titulo();
    const parte2 = (await q(`insert into akf_desdobramentos (titulo_id, valor, vencimento) values ($1, 100, current_date + 15) returning id`, [inteiro])).rows[0].id;
    await expect(prorrogar(finOperador, [{ titulo_id: inteiro, parte_id: parte2, vencimento_novo: await mais(45) }])).rejects.toThrow(/inteiro na AKF/);
  });
});

describe("0190/0191: ciclo da operação", () => {
  it("rascunho → solicitada → enviada → aprovada (com custas) → concluída sozinha quando o Consistem traz o vencimento", async () => {
    const t = await titulo({ dias: 20 });
    const novo = await mais(50);
    const r = await prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: novo }]);
    await expect(como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]))).rejects.toThrow(/não está com rascunho criado/);
    await rascunho(r.id);
    expect((await q(`select remetente, thread_gmail from akf_operacoes where id = $1`, [r.id])).rows[0]).toEqual({ remetente: "financeiro@neoformas.com.br", thread_gmail: "t-1" });
    await expect(como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada')`, [r.id]))).rejects.toThrow(/depois de marcar o e-mail como enviado/);
    await expect(como(db, finConsulta, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]))).rejects.toThrow(/Somente operador/);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]));
    expect(await status(r.id)).toBe("enviada");
    await expect(como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada', null, 10.555)`, [r.id]))).rejects.toThrow(/2 casas/);
    await como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada', 'Prorrogado conforme solicitado', 1411.78)`, [r.id]));
    expect((await q(`select status, custas::float as c from akf_operacoes where id = $1`, [r.id])).rows[0]).toEqual({ status: "aprovada", c: 1411.78 });
    // a sincronização do Consistem atualiza o vencimento → conclusão automática
    await q(`update rec_titulos set vencimento = $2::date where id = $1`, [t, novo]);
    const o = (await q(`select status, concluida_automatica, conclusao_obs from akf_operacoes where id = $1`, [r.id])).rows[0];
    expect(o).toEqual({ status: "concluida", concluida_automatica: true, conclusao_obs: "Novo vencimento confirmado pela sincronização do Consistem." });
    const tipos = (await q(`select tipo from interacoes where referencia_id = $1 order by criado_em`, [t])).rows.map((x) => x.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["akf_prorrogacao", "akf_solicitacao_rascunho", "akf_enviada", "akf_resposta", "akf_concluida"]));
    // encerrada: nada mais muda
    await expect(cancelar(r.id)).rejects.toThrow(/já está encerrada/);
  });

  it("aprovada depois de o Consistem já mostrar o vencimento conclui na hora; recusada exige motivo e encerra", async () => {
    const t = await titulo({ dias: 20 });
    const novo = await mais(30);
    const r = await prorrogar(finOperador, [{ titulo_id: t, vencimento_novo: novo }]);
    await rascunho(r.id);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]));
    await q(`update rec_titulos set vencimento = $2::date where id = $1`, [t, novo]);
    expect(await status(r.id)).toBe("enviada");
    await como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada')`, [r.id]));
    expect(await status(r.id)).toBe("concluida");

    const r2 = await prorrogar(finOperador, [{ titulo_id: await titulo(), vencimento_novo: novo }]);
    await rascunho(r2.id);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r2.id]));
    await expect(como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'recusada')`, [r2.id]))).rejects.toThrow(/motivo da recusa/);
    await como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'recusada', 'Cliente com restrição')`, [r2.id]));
    expect(await status(r2.id)).toBe("recusada");
    await expect(como(db, finOperador, () => q(`select akf_concluir_operacao($1::uuid, 'conferido no Consistem')`, [r2.id]))).rejects.toThrow(/Só operação enviada ou aprovada/);
  });

  it("parte antecipada aprovada só se conclui à mão, com justificativa", async () => {
    const t = await titulo({ naAkf: false, valor: 3000 });
    const parte = (await q(`insert into akf_desdobramentos (titulo_id, valor, vencimento) values ($1, 500, current_date + 15) returning id`, [t])).rows[0].id;
    const r = await prorrogar(finOperador, [{ titulo_id: t, parte_id: parte, vencimento_novo: await mais(40) }]);
    await rascunho(r.id);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]));
    await como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada')`, [r.id]));
    expect(await status(r.id)).toBe("aprovada");
    await expect(como(db, finOperador, () => q(`select akf_concluir_operacao($1::uuid, '')`, [r.id]))).rejects.toThrow(/justificativa/);
    await como(db, finOperador, () => q(`select akf_concluir_operacao($1::uuid, 'Conferido na planilha da AKF de 01/12.')`, [r.id]));
    expect((await q(`select status, concluida_automatica, conclusao_obs from akf_operacoes where id = $1`, [r.id])).rows[0])
      .toEqual({ status: "concluida", concluida_automatica: false, conclusao_obs: "Conferido na planilha da AKF de 01/12." });
  });

  it("transição inválida direta no banco é barrada; status não pula etapas", async () => {
    const r = await prorrogar(finOperador, [{ titulo_id: await titulo(), vencimento_novo: await mais(40) }]);
    await expect(como(db, finOperador, () => q(`update akf_operacoes set status = 'aprovada', enviada_em = now(), respondida_em = now() where id = $1`, [r.id]))).rejects.toThrow(/não pode passar de rascunho para aprovada/);
    await expect(como(db, finOperador, () => q(`update akf_operacoes set tipo = 'repasse' where id = $1`, [r.id]))).rejects.toThrow(/não mudam/);
  });
});

const cancelar = (id: string) => como(db, finOperador, () => q(`select akf_cancelar_solicitacao($1::uuid, 'Lançada por engano.')`, [id]));

describe("0193: akf_criar_baixa_boleto", () => {
  const baixar = (usuario: string, itens: { titulo_id: string; parte_id?: string }[], obs: string | null = null, chave: string | null = null) =>
    como(db, usuario, () => q(`select akf_criar_baixa_boleto($1::jsonb, $2, $3::uuid) as r`, [JSON.stringify(itens), obs, chave])).then((r) => r.rows[0].r);

  it("só título vencido que está na AKF; operador; uma unidade; não repete em baixa aberta; não mexe no título", async () => {
    const vencido = await titulo({ dias: -30, valor: 2100 });
    await expect(baixar(finConsulta, [{ titulo_id: vencido }])).rejects.toThrow(/Somente operador/);
    await expect(baixar(finOperador, [{ titulo_id: await titulo({ dias: 5 }) }])).rejects.toThrow(/ainda não venceu/);
    await expect(baixar(finOperador, [{ titulo_id: await titulo({ dias: -30, naAkf: false }) }])).rejects.toThrow(/não está na carteira da AKF/);
    await expect(baixar(finOperador, [{ titulo_id: vencido }, { titulo_id: await titulo({ dias: -10, contagem: true }) }])).rejects.toThrow(/Uma solicitação por unidade/);

    const chave = "33333333-3333-4333-8333-333333333333";
    const r = await baixar(finOperador, [{ titulo_id: vencido }], "cliente sem retorno", chave);
    expect(await baixar(finOperador, [{ titulo_id: vencido }], "cliente sem retorno", chave)).toMatchObject({ id: r.id, repetida: true });
    expect((await q(`select tipo, status, unidade, observacao from akf_operacoes where id = $1`, [r.id])).rows[0]).toEqual({ tipo: "boleto", status: "rascunho", unidade: "matriz", observacao: "cliente sem retorno" });
    expect((await q(`select valor_solicitado::float as v, parcial, vencimento::text from akf_operacao_titulos where operacao_id = $1`, [r.id])).rows[0]).toEqual({ v: 2100, parcial: false, vencimento: await mais(-30) });
    expect((await q(`select estagio, cedido, cod_portador from rec_titulos where id = $1`, [vencido])).rows[0]).toEqual({ estagio: "boleto_enviado", cedido: true, cod_portador: "998" });
    expect((await q(`select count(*)::int as n from interacoes where referencia_id = $1 and tipo = 'akf_baixa_boleto'`, [vencido])).rows[0].n).toBe(1);
    await expect(baixar(finOperador, [{ titulo_id: vencido }])).rejects.toThrow(/já está em outra baixa de boleto em aberto/);
    // prorrogação aberta do mesmo título não impede a baixa (tipos diferentes), e o ciclo comum vale: conclui à mão
    await rascunho(r.id);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [r.id]));
    await como(db, finOperador, () => q(`select akf_concluir_operacao($1::uuid, 'AKF enviou o comprovante de baixa.')`, [r.id]));
    expect(await status(r.id)).toBe("concluida");
  });

  it("parte antecipada vencida: vale a parte, com o valor e o vencimento dela", async () => {
    const t = await titulo({ naAkf: false, valor: 3000, dias: -40 });
    const parte = (await q(`insert into akf_desdobramentos (titulo_id, valor, vencimento) values ($1, 1200, (now() at time zone 'America/Cuiaba')::date - 5) returning id`, [t])).rows[0].id;
    const r = await baixar(finOperador, [{ titulo_id: t, parte_id: parte }]);
    expect((await q(`select valor_solicitado::float as v, parcial, vencimento::text from akf_operacao_titulos where operacao_id = $1`, [r.id])).rows[0]).toEqual({ v: 1200, parcial: true, vencimento: await mais(-5) });
  });
});

describe("0192: recebimentos e repasse", () => {
  let conta: string;
  const receber = (usuario: string, t: string, valor: number, opcoes: { parte?: string; dias?: number; obs?: string } = {}) =>
    como(db, usuario, () => q(`select akf_registrar_recebimento($1::uuid, $2::uuid, (now() at time zone 'America/Cuiaba')::date + $3::int, $4, 'pix', null, $5) as r`,
      [t, opcoes.parte ?? null, opcoes.dias ?? 0, valor, opcoes.obs ?? null])).then((r) => r.rows[0].r);
  const repassar = (ids: string[], valor: number, justificativa: string | null = null, chave: string | null = null) =>
    como(db, finOperador, () => q(`select akf_criar_repasse($1::uuid[], $2, (now() at time zone 'America/Cuiaba')::date, $3::uuid, $4, true, null, $5::uuid) as r`,
      [ids, valor, conta, justificativa, chave])).then((r) => r.rows[0].r);
  const realizar = (op: string, valor: number, justificativa: string | null = null) =>
    como(db, finOperador, () => q(`select akf_registrar_repasse_realizado($1::uuid, (now() at time zone 'America/Cuiaba')::date, $2, $3)`, [op, valor, justificativa]));
  const recStatus = async (id: string) => (await q(`select status, operacao_id from akf_recebimentos where id = $1`, [id])).rows[0];
  const comprovante = (op: string) =>
    q(`insert into anexos (modulo, referencia_tabela, referencia_id, arquivo_path, nome_arquivo, tipo) values ('financeiro.akf', 'akf_operacoes', $1, 'x/comp.pdf', 'comp.pdf', 'comprovante')`, [op]);

  beforeAll(async () => {
    conta = (await q(`insert into fin_contas_bancarias (empresa_id, cod_conta_bancaria, descricao) values ($1, '1', 'BB MATRIZ') returning id`, [empresa])).rows[0].id;
  });

  it("registra recebimento só de título na AKF (pago no Consistem também vale), parcial e múltiplo, com saldo pendente", async () => {
    await expect(receber(finOperador, await titulo({ naAkf: false }), 100)).rejects.toThrow(/não está na carteira da AKF/);
    await expect(receber(finConsulta, await titulo(), 100)).rejects.toThrow(/Somente operador/);
    const t = await titulo({ valor: 1000 });
    await expect(receber(finOperador, t, 100, { dias: 1 })).rejects.toThrow(/Data do depósito/);
    const a = await receber(finOperador, t, 400);
    expect(a).toMatchObject({ recebido_total: 400, valor_titulo: 1000, pendente: 600, aviso: null });
    await q(`update rec_titulos set estagio = 'pago', data_pagamento = current_date where id = $1`, [t]); // o Consistem baixou (998, tipo 3)
    const b = await receber(finOperador, t, 400);
    expect(b.aviso).toMatch(/mesma data e valor/);
    await expect(receber(finOperador, t, 300)).rejects.toThrow(/passa do valor/);
    const c = await receber(finOperador, t, 300, { obs: "juros pagos pelo cliente" });
    expect(c.pendente).toBe(0);
    expect((await q(`select valor::float as v, recebido_total::float as tot, cliente_cnpj from akf_vw_recebimentos where id = $1`, [c.id])).rows[0])
      .toEqual({ v: 300, tot: 1100, cliente_cnpj: "12345678000199" });
    // ninguém grava direto na tabela (só pelas funções)
    expect((await como(db, finOperador, () => q(`update akf_recebimentos set valor = 1 where id = $1`, [a.id]))).affectedRows).toBe(0);
  });

  it("comunica o repasse: trava diferença sem justificativa, uma unidade, recebimento numa comunicação só; idempotente; conclui com a transferência", async () => {
    const r1 = await receber(finOperador, await titulo({ valor: 500 }), 500);
    const r2 = await receber(finOperador, await titulo({ valor: 800 }), 300);
    const mg = await receber(finOperador, await titulo({ contagem: true }), 100);
    await expect(repassar([r1.id, mg.id], 600)).rejects.toThrow(/Um repasse por unidade/);
    await expect(repassar([r1.id, r2.id], 790)).rejects.toThrow(/difere da soma/);
    const chave = "22222222-2222-4222-8222-222222222222";
    const just = "Desconto de R$ 10,00 de tarifa combinado com a AKF.";
    const op = await repassar([r1.id, r2.id], 790, just, chave);
    expect(op).toMatchObject({ itens: 2, total: 800, valor: 790 });
    expect((await repassar([r1.id, r2.id], 790, just, chave)).repetida).toBe(true);
    expect(await recStatus(r1.id)).toEqual({ status: "recebido", operacao_id: op.id });
    await expect(repassar([r1.id], 500)).rejects.toThrow(/já está em outra comunicação/);
    await expect(como(db, finOperador, () => q(`select akf_cancelar_recebimento($1::uuid, 'lançado por engano')`, [r1.id]))).rejects.toThrow(/cancele a comunicação antes/);
    const itens = (await q(`select valor_solicitado::float as v, parcial, valor_restante::float as pend, data_referencia is not null as dep from akf_operacao_titulos where operacao_id = $1`, [op.id])).rows;
    expect(itens).toEqual(expect.arrayContaining([{ v: 300, parcial: true, pend: 500, dep: true }, { v: 500, parcial: false, pend: 0, dep: true }]));
    expect((await q(`select valor::float as v, sem_comunicacao::float as s from akf_vw_saldo_repassar where unidade = 'contagem'`)).rows[0]).toEqual({ v: 100, s: 100 });

    await rascunho(op.id);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [op.id]));
    expect((await recStatus(r1.id)).status).toBe("comunicado");
    await expect(como(db, finOperador, () => q(`select akf_registrar_resposta($1::uuid, 'aprovada')`, [op.id]))).rejects.toThrow(/Repasse não tem aprovação/);
    await expect(como(db, finOperador, () => q(`select akf_concluir_operacao($1::uuid, 'feito por fora')`, [op.id]))).rejects.toThrow(/registrar a transferência/);
    await expect(realizar(op.id, 790)).rejects.toThrow(/difere da soma/);
    await expect(realizar(op.id, 800)).rejects.toThrow(/Anexe o comprovante/);
    await comprovante(op.id);
    await realizar(op.id, 800);
    expect((await q(`select status, concluida_automatica from akf_operacoes where id = $1`, [op.id])).rows[0]).toEqual({ status: "concluida", concluida_automatica: true });
    expect((await recStatus(r2.id)).status).toBe("repassado");
    expect((await q(`select tem_comprovante, valor_realizado::float as v from akf_vw_repasses where operacao_id = $1`, [op.id])).rows[0]).toEqual({ tem_comprovante: true, v: 800 });
  });

  it("transferência antes do envio: conclui ao marcar enviado; cancelar a comunicação devolve os recebimentos", async () => {
    const r1 = await receber(finOperador, await titulo({ valor: 200 }), 200);
    const op = await repassar([r1.id], 200);
    await rascunho(op.id);
    await realizar(op.id, 200, "Comprovante vai no próprio e-mail.");
    expect(await status(op.id)).toBe("solicitada");
    await expect(cancelar(op.id)).rejects.toThrow(/não pode ser cancelada/);
    await como(db, finOperador, () => q(`select akf_marcar_enviada($1::uuid)`, [op.id]));
    expect(await status(op.id)).toBe("concluida");
    expect((await recStatus(r1.id)).status).toBe("repassado");

    const r2 = await receber(finOperador, await titulo({ valor: 300 }), 300);
    const op2 = await repassar([r2.id], 300);
    await cancelar(op2.id);
    expect(await recStatus(r2.id)).toEqual({ status: "recebido", operacao_id: null });
    await como(db, finOperador, () => q(`select akf_cancelar_recebimento($1::uuid, 'Lançado no título errado.')`, [r2.id]));
    expect((await recStatus(r2.id)).status).toBe("cancelado");
  });
});
