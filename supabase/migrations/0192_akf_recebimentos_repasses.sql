-- =========================================================
-- Neo Admin — 0192 Módulo AKF: recebimentos e comunicação de repasse (Fase 1c da Central de Comunicações)
-- Problema do histórico: a AKF recebe PIX/TED da Neo e pergunta "a que nota se refere?". Aqui:
--  - akf_recebimentos: dinheiro de título (ou parte) da AKF que entrou na conta da Neo. Registrado À MÃO (o Consistem baixa
--    o pago direto igual à liquidação da AKF: portador 998, tipo 3; não dá para distinguir sozinho). Parcial e múltiplo.
--  - Status do recebimento: recebido → comunicado (e-mail do repasse marcado como enviado) → repassado (transferência
--    registrada e e-mail enviado). Volta a recebido se a comunicação for cancelada. cancelado = lançado por engano.
--  - akf_repasses: 1:1 com a operação tipo 'repasse'. Guarda o valor e a conta previstos (vão no e-mail) e, depois, a
--    transferência realizada (data, valor, comprovante em anexos ou justificativa). O app não faz transferência.
--  - Operação de repasse conclui sozinha quando está enviada E a transferência foi registrada (em qualquer ordem).
--  - akf_vw_saldo_repassar: recebido e ainda não repassado, por unidade (base da pendência da Fila do dia, Fase 2a).
-- Recebimento e repasse só mudam pelas funções abaixo (security definer, com checagem explícita de permissão).
-- Nada aqui altera rec_titulos nem o Consistem.
-- =========================================================

-- 1) Recebimentos -------------------------------------------------------------------------------------------------------
create table akf_recebimentos (
  id uuid primary key default gen_random_uuid(),
  titulo_id uuid not null references rec_titulos(id),
  parte_id uuid references akf_desdobramentos(id),
  contraparte_id uuid references contrapartes(id),
  unidade text not null check (unidade in ('matriz', 'contagem')),
  data_deposito date not null,
  valor numeric(14,2) not null check (valor > 0),
  forma text not null check (forma in ('pix', 'ted', 'boleto_neo', 'deposito', 'outra')),
  conta_id uuid references fin_contas_bancarias(id),     -- conta da Neo que recebeu (opcional)
  observacao text,
  status text not null default 'recebido' check (status in ('recebido', 'comunicado', 'repassado', 'cancelado')),
  operacao_id uuid references akf_operacoes(id),          -- comunicação de repasse em que está (aberta ou concluída)
  criado_por uuid references perfis(id) default auth.uid(),
  criado_em timestamptz not null default now(),
  comunicado_em timestamptz,
  repassado_em timestamptz,
  cancelado_em timestamptz,
  cancelado_por uuid references perfis(id),
  motivo_cancelamento text,
  constraint cancelamento_registrado check (status <> 'cancelado' or (cancelado_em is not null and motivo_cancelamento is not null)),
  constraint comunicacao_registrada check (status not in ('comunicado', 'repassado') or (operacao_id is not null and comunicado_em is not null)),
  constraint repasse_registrado check (status <> 'repassado' or repassado_em is not null)
);
create index idx_akf_recebimentos_titulo on akf_recebimentos (titulo_id);
create index idx_akf_recebimentos_aberto on akf_recebimentos (unidade) where status in ('recebido', 'comunicado');

alter table akf_recebimentos enable row level security;
create policy akf_recebimentos_ler on akf_recebimentos for select to authenticated using (tem_acesso_area('financeiro'));
create trigger trg_akf_recebimentos_sem_delete before delete on akf_recebimentos for each row execute function fn_bloquear_delete();
create trigger trg_aud_akf_recebimentos after insert or update or delete on akf_recebimentos for each row execute function fn_auditoria();

-- 2) Repasses (1:1 com a operação tipo repasse) -------------------------------------------------------------------------
create table akf_repasses (
  id uuid primary key default gen_random_uuid(),
  operacao_id uuid not null unique references akf_operacoes(id),
  data_prevista date not null,
  valor_previsto numeric(14,2) not null check (valor_previsto > 0),
  conta_id uuid not null references fin_contas_bancarias(id),
  justificativa_diferenca text,                           -- valor ≠ soma dos recebimentos (ex.: encargos descontados)
  pedido_isencao boolean not null default false,          -- pede à AKF isenção de juros e multa
  data_realizada date,
  valor_realizado numeric(14,2) check (valor_realizado is null or valor_realizado > 0),
  justificativa_realizado text,
  realizado_em timestamptz,
  realizado_por uuid references perfis(id),
  constraint realizado_completo check ((realizado_em is null) = (data_realizada is null) and (realizado_em is null) = (valor_realizado is null))
);
alter table akf_repasses enable row level security;
create policy akf_repasses_ler on akf_repasses for select to authenticated using (tem_acesso_area('financeiro'));
create trigger trg_akf_repasses_sem_delete before delete on akf_repasses for each row execute function fn_bloquear_delete();
create trigger trg_aud_akf_repasses after insert or update or delete on akf_repasses for each row execute function fn_auditoria();

-- 3) Itens: no repasse, cada recebimento é uma linha (o mesmo título pode aparecer duas vezes) ---------------------------
alter table akf_operacao_titulos add column recebimento_id uuid references akf_recebimentos(id);
drop index uq_akf_operacao_titulo_inteiro;
drop index uq_akf_operacao_parte;
create unique index uq_akf_operacao_titulo_inteiro on akf_operacao_titulos (operacao_id, titulo_id) where parte_id is null and recebimento_id is null;
create unique index uq_akf_operacao_parte on akf_operacao_titulos (operacao_id, parte_id) where parte_id is not null and recebimento_id is null;
create unique index uq_akf_operacao_recebimento on akf_operacao_titulos (operacao_id, recebimento_id) where recebimento_id is not null;

-- 4) Views -------------------------------------------------------------------------------------------------------------
create view akf_vw_recebimentos with (security_invoker = true) as
select r.id, r.titulo_id, r.parte_id, r.contraparte_id, r.unidade, r.data_deposito, r.valor, r.forma, r.conta_id, cb.descricao as conta_descricao,
       r.observacao, r.status, r.operacao_id, o.numero as operacao_numero, o.status as operacao_status,
       r.criado_por, p.nome as criado_por_nome, r.criado_em, r.comunicado_em, r.repassado_em, r.cancelado_em, r.motivo_cancelamento,
       t.documento || case when t.parcela <> '1' then '/' || t.parcela else '' end as documento,
       c.nome as cliente_nome, c.documento as cliente_cnpj,
       coalesce(d.valor, t.valor) as valor_titulo,
       coalesce(d.vencimento, t.vencimento) as vencimento,
       (select coalesce(sum(x.valor), 0) from akf_recebimentos x
         where x.titulo_id = r.titulo_id and x.parte_id is not distinct from r.parte_id and x.status <> 'cancelado') as recebido_total
  from akf_recebimentos r
  join rec_titulos t on t.id = r.titulo_id
  left join contrapartes c on c.id = r.contraparte_id
  left join akf_desdobramentos d on d.id = r.parte_id
  left join akf_operacoes o on o.id = r.operacao_id
  left join fin_contas_bancarias cb on cb.id = r.conta_id
  left join perfis p on p.id = r.criado_por;

-- Recebido e ainda não repassado (aguardando repasse = recebido ou comunicado), por unidade.
create view akf_vw_saldo_repassar with (security_invoker = true) as
select unidade, count(*)::int as recebimentos, sum(valor) as valor, min(data_deposito) as deposito_mais_antigo,
       sum(valor) filter (where status = 'recebido') as sem_comunicacao
  from akf_recebimentos
 where status in ('recebido', 'comunicado')
 group by unidade;

create view akf_vw_repasses with (security_invoker = true) as
select rp.*, cb.descricao as conta_descricao, cb.agencia as conta_agencia, cb.conta as conta_numero, pr.nome as realizado_por_nome,
       (select coalesce(sum(t.valor_solicitado), 0) from akf_operacao_titulos t where t.operacao_id = rp.operacao_id) as total_recebimentos,
       exists (select 1 from anexos a where a.referencia_tabela = 'akf_operacoes' and a.referencia_id = rp.operacao_id and a.tipo = 'comprovante') as tem_comprovante
  from akf_repasses rp
  join fin_contas_bancarias cb on cb.id = rp.conta_id
  left join perfis pr on pr.id = rp.realizado_por;

-- 5) Registrar recebimento -----------------------------------------------------------------------------------------------
create function akf_registrar_recebimento(p_titulo uuid, p_parte uuid, p_data date, p_valor numeric, p_forma text,
                                          p_conta uuid default null, p_observacao text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Cuiaba')::date;
  v_t record;
  v_p record;
  v_doc text;
  v_base numeric;
  v_ja numeric;
  v_obs text := nullif(trim(coalesce(p_observacao, '')), '');
  v_id uuid;
  v_aviso text;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode registrar recebimento de título da AKF.';
  end if;
  select t.id, t.documento, t.parcela, t.contraparte_id, t.valor, t.estagio, t.cedido, t.cod_portador, t.unidade
    into v_t from rec_titulos t where t.id = p_titulo;
  if not found then
    raise exception 'Título não encontrado.';
  end if;
  v_doc := v_t.documento || case when v_t.parcela <> '1' then '/' || v_t.parcela else '' end;
  -- Pago continua valendo: o Consistem baixa o pago direto à Neo como liquidação (998, tipo 3).
  if v_t.estagio in ('renegociado', 'cancelado') then
    raise exception 'O título % está %.', v_doc, v_t.estagio;
  end if;
  if p_parte is null then
    if not (v_t.cedido or v_t.cod_portador = '998') then
      raise exception 'O título % não está na carteira da AKF: o recebimento aqui é só de título (ou parte) antecipado.', v_doc;
    end if;
    v_base := v_t.valor;
  else
    select d.id, d.valor into v_p from akf_desdobramentos d where d.id = p_parte and d.titulo_id = p_titulo;
    if not found then
      raise exception 'A parte antecipada informada não é do título %.', v_doc;
    end if;
    v_base := v_p.valor;
  end if;
  if p_data is null or p_data > v_hoje or p_data < v_hoje - 365 then
    raise exception 'Data do depósito: até hoje e no máximo 1 ano atrás.';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor <> round(p_valor, 2) then
    raise exception 'Valor recebido: positivo, com até 2 casas decimais.';
  end if;
  if p_forma is null or p_forma not in ('pix', 'ted', 'boleto_neo', 'deposito', 'outra') then
    raise exception 'Forma de recebimento inválida.';
  end if;
  if p_conta is not null and not exists (select 1 from fin_contas_bancarias where id = p_conta) then
    raise exception 'Conta bancária não encontrada.';
  end if;

  perform 1 from rec_titulos where id = p_titulo for update;   -- dois registros ao mesmo tempo não passam juntos do valor
  select coalesce(sum(valor), 0) into v_ja from akf_recebimentos
   where titulo_id = p_titulo and parte_id is not distinct from p_parte and status <> 'cancelado';
  if v_ja + p_valor > v_base and coalesce(length(v_obs), 0) < 5 then
    raise exception 'Recebido no título % passa do valor (R$ % de R$ %): explique na observação (ex.: juros pagos pelo cliente).', v_doc,
      translate(to_char(v_ja + p_valor, 'FM999,999,999,990.00'), ',.', '.,'), translate(to_char(v_base, 'FM999,999,999,990.00'), ',.', '.,');
  end if;
  if exists (select 1 from akf_recebimentos where titulo_id = p_titulo and data_deposito = p_data and valor = p_valor and status <> 'cancelado') then
    v_aviso := 'Já havia recebimento do título ' || v_doc || ' com a mesma data e valor. Confira se não é duplicidade.';
  end if;

  insert into akf_recebimentos (titulo_id, parte_id, contraparte_id, unidade, data_deposito, valor, forma, conta_id, observacao, criado_por)
  values (p_titulo, p_parte, v_t.contraparte_id, v_t.unidade, p_data, p_valor, p_forma, p_conta, v_obs, auth.uid())
  returning id into v_id;

  insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
  values ('financeiro.akf', v_t.contraparte_id, 'rec_titulos', p_titulo, 'interno', 'akf_recebimento',
          'Recebido pela Neo (título na AKF' || case when p_parte is not null then ', parte antecipada' else '' end || '): R$ '
          || translate(to_char(p_valor, 'FM999,999,999,990.00'), ',.', '.,') || ' em ' || to_char(p_data, 'DD/MM/YYYY')
          || '. Aguardando repasse à AKF.', auth.uid());

  return jsonb_build_object('id', v_id, 'recebido_total', v_ja + p_valor, 'valor_titulo', v_base, 'pendente', greatest(v_base - v_ja - p_valor, 0), 'aviso', v_aviso);
end $$;
revoke all on function akf_registrar_recebimento(uuid, uuid, date, numeric, text, uuid, text) from public, anon;
grant execute on function akf_registrar_recebimento(uuid, uuid, date, numeric, text, uuid, text) to authenticated;

-- 6) Cancelar recebimento (lançado por engano): só se ainda não está numa comunicação ------------------------------------
create function akf_cancelar_recebimento(p_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_r record;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode cancelar recebimento.';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Informe o motivo do cancelamento.';
  end if;
  select r.*, o.numero as op_numero into v_r from akf_recebimentos r left join akf_operacoes o on o.id = r.operacao_id where r.id = p_id for update of r;
  if not found then
    raise exception 'Recebimento não encontrado.';
  end if;
  if v_r.status <> 'recebido' or v_r.operacao_id is not null then
    raise exception 'O recebimento está no repasse nº %: cancele a comunicação antes.', v_r.op_numero;
  end if;
  update akf_recebimentos set status = 'cancelado', cancelado_em = now(), cancelado_por = auth.uid(), motivo_cancelamento = trim(p_motivo) where id = p_id;
  insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
  values ('financeiro.akf', v_r.contraparte_id, 'rec_titulos', v_r.titulo_id, 'interno', 'akf_recebimento_cancelado',
          'Recebimento de R$ ' || translate(to_char(v_r.valor, 'FM999,999,999,990.00'), ',.', '.,') || ' de ' || to_char(v_r.data_deposito, 'DD/MM/YYYY')
          || ' cancelado. ' || trim(p_motivo), auth.uid());
  return jsonb_build_object('id', p_id);
end $$;
revoke all on function akf_cancelar_recebimento(uuid, text) from public, anon;
grant execute on function akf_cancelar_recebimento(uuid, text) to authenticated;

-- 7) Comunicar repasse: recebimentos ainda não comunicados + valor e conta da transferência ------------------------------
create function akf_criar_repasse(p_recebimentos uuid[], p_valor numeric, p_data date, p_conta uuid, p_justificativa text default null,
                                  p_isencao boolean default false, p_observacao text default null, p_chave uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Cuiaba')::date;
  v_repetida jsonb;
  v_qtd int;
  v_ok int;
  v_unidades int;
  v_unidade text;
  v_soma numeric;
  v_just text := nullif(trim(coalesce(p_justificativa, '')), '');
  v_numero int;
  v_id uuid;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode comunicar repasse à AKF.';
  end if;
  v_repetida := akf_operacao_da_chave(p_chave, 'repasse');
  if v_repetida is not null then
    return v_repetida;
  end if;
  if p_recebimentos is null or cardinality(p_recebimentos) = 0 then
    raise exception 'Marque pelo menos um recebimento.';
  end if;
  if cardinality(p_recebimentos) > 100 then
    raise exception 'No máximo 100 recebimentos por repasse.';
  end if;
  select count(distinct x) into v_qtd from unnest(p_recebimentos) x;
  if v_qtd <> cardinality(p_recebimentos) then
    raise exception 'O mesmo recebimento aparece mais de uma vez.';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor <> round(p_valor, 2) then
    raise exception 'Valor do repasse: positivo, com até 2 casas decimais.';
  end if;
  if p_data is null or p_data < v_hoje - 30 or p_data > v_hoje + 30 then
    raise exception 'Data do repasse: até 30 dias antes ou depois de hoje.';
  end if;
  if p_conta is null or not exists (select 1 from fin_contas_bancarias where id = p_conta) then
    raise exception 'Escolha a conta de onde sai o repasse.';
  end if;

  lock table akf_operacoes in share row exclusive mode;
  perform 1 from akf_recebimentos where id = any(p_recebimentos) for update;
  select count(*), count(distinct unidade), min(unidade), coalesce(sum(valor), 0) into v_ok, v_unidades, v_unidade, v_soma
    from akf_recebimentos where id = any(p_recebimentos) and status = 'recebido' and operacao_id is null;
  if v_ok <> v_qtd then
    raise exception 'Algum recebimento já está em outra comunicação, foi repassado ou cancelado. Atualize a página.';
  end if;
  if v_unidades <> 1 then
    raise exception 'Um repasse por unidade: separe Matriz e Filial Contagem.';
  end if;
  if p_valor <> v_soma and coalesce(length(v_just), 0) < 5 then
    raise exception 'O repasse (R$ %) difere da soma dos recebimentos (R$ %): explique a diferença.',
      translate(to_char(p_valor, 'FM999,999,999,990.00'), ',.', '.,'), translate(to_char(v_soma, 'FM999,999,999,990.00'), ',.', '.,');
  end if;

  select coalesce(max(numero), 0) + 1 into v_numero from akf_operacoes;
  insert into akf_operacoes (numero, data, tipo, unidade, chave, observacao, criado_por)
  values (v_numero, p_data, 'repasse', v_unidade, p_chave, nullif(trim(coalesce(p_observacao, '')), ''), auth.uid())
  returning id into v_id;
  insert into akf_repasses (operacao_id, data_prevista, valor_previsto, conta_id, justificativa_diferenca, pedido_isencao)
  values (v_id, p_data, p_valor, p_conta, case when p_valor <> v_soma then v_just end, coalesce(p_isencao, false));

  insert into akf_operacao_titulos (operacao_id, titulo_id, parte_id, recebimento_id, contraparte_id, documento, cliente_nome, vencimento,
                                    valor_titulo, valor_restante, valor_solicitado, parcial, data_referencia, observacao, ordem)
  select v_id, r.titulo_id, r.parte_id, r.id, r.contraparte_id, r.documento, coalesce(r.cliente_nome, '—'), r.vencimento,
         r.valor_titulo, greatest(r.valor_titulo - r.recebido_total, 0), r.valor, r.recebido_total < r.valor_titulo, r.data_deposito, r.observacao,
         row_number() over (order by r.data_deposito, r.documento)
    from akf_vw_recebimentos r where r.id = any(p_recebimentos);

  update akf_recebimentos set operacao_id = v_id where id = any(p_recebimentos);

  perform akf_registrar_interacoes(v_id, 'akf_repasse', 'interno',
    'Incluído na comunicação de repasse nº ' || v_numero || ' (repasse de R$ ' || translate(to_char(p_valor, 'FM999,999,999,990.00'), ',.', '.,')
    || ' em ' || to_char(p_data, 'DD/MM/YYYY') || ').');

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'itens', v_qtd, 'total', v_soma, 'valor', p_valor);
end $$;
revoke all on function akf_criar_repasse(uuid[], numeric, date, uuid, text, boolean, text, uuid) from public, anon;
grant execute on function akf_criar_repasse(uuid[], numeric, date, uuid, text, boolean, text, uuid) to authenticated;

-- 8) Transferência realizada (com comprovante em anexos, tipo 'comprovante', ou justificativa) ---------------------------
create function akf_registrar_repasse_realizado(p_operacao uuid, p_data date, p_valor numeric, p_justificativa text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Cuiaba')::date;
  v_op record;
  v_rp record;
  v_soma numeric;
  v_just text := nullif(trim(coalesce(p_justificativa, '')), '');
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode registrar o repasse.';
  end if;
  select id, numero, status, tipo into v_op from akf_operacoes where id = p_operacao for update;
  if not found or v_op.tipo <> 'repasse' then
    raise exception 'Comunicação de repasse não encontrada.';
  end if;
  if v_op.status not in ('rascunho', 'solicitada', 'enviada') then
    raise exception 'O repasse nº % está % e não aceita mais registro.', v_op.numero, v_op.status;
  end if;
  select * into v_rp from akf_repasses where operacao_id = p_operacao for update;
  if v_rp.realizado_em is not null then
    raise exception 'A transferência do repasse nº % já foi registrada.', v_op.numero;
  end if;
  if p_data is null or p_data > v_hoje or p_data < v_hoje - 60 then
    raise exception 'Data da transferência: até hoje e no máximo 60 dias atrás.';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor <> round(p_valor, 2) then
    raise exception 'Valor transferido: positivo, com até 2 casas decimais.';
  end if;
  select coalesce(sum(valor_solicitado), 0) into v_soma from akf_operacao_titulos where operacao_id = p_operacao;
  if p_valor <> v_soma and coalesce(length(v_just), 0) < 5 then
    raise exception 'O valor transferido (R$ %) difere da soma dos recebimentos (R$ %): explique a diferença.',
      translate(to_char(p_valor, 'FM999,999,999,990.00'), ',.', '.,'), translate(to_char(v_soma, 'FM999,999,999,990.00'), ',.', '.,');
  end if;
  if not exists (select 1 from anexos where referencia_tabela = 'akf_operacoes' and referencia_id = p_operacao and tipo = 'comprovante')
     and coalesce(length(v_just), 0) < 5 then
    raise exception 'Anexe o comprovante da transferência ou explique por que não há comprovante.';
  end if;

  update akf_repasses set data_realizada = p_data, valor_realizado = p_valor, justificativa_realizado = v_just,
         realizado_em = now(), realizado_por = auth.uid()
   where operacao_id = p_operacao;
  perform akf_registrar_interacoes(p_operacao, 'akf_repasse_realizado', 'interno',
    'Repasse nº ' || v_op.numero || ' transferido à AKF em ' || to_char(p_data, 'DD/MM/YYYY') || ': R$ '
    || translate(to_char(p_valor, 'FM999,999,999,990.00'), ',.', '.,') || '.');
  if v_op.status = 'enviada' then
    update akf_operacoes set status = 'concluida', concluida_em = now(), concluida_por = auth.uid(), concluida_automatica = true,
           conclusao_obs = 'Comunicação enviada e transferência registrada.'
     where id = p_operacao;
  end if;
  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero);
end $$;
revoke all on function akf_registrar_repasse_realizado(uuid, date, numeric, text) from public, anon;
grant execute on function akf_registrar_repasse_realizado(uuid, date, numeric, text) to authenticated;

-- 9) Status dos recebimentos acompanha a operação de repasse ------------------------------------------------------------
create function fn_akf_repasse_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'enviada' then
    update akf_recebimentos set status = 'comunicado', comunicado_em = now() where operacao_id = new.id and status = 'recebido';
    -- transferência já registrada antes do envio: conclui agora (dispara este gatilho de novo, com 'concluida')
    if exists (select 1 from akf_repasses where operacao_id = new.id and realizado_em is not null) then
      update akf_operacoes set status = 'concluida', concluida_em = now(), concluida_por = auth.uid(), concluida_automatica = true,
             conclusao_obs = 'Comunicação enviada e transferência registrada.'
       where id = new.id;
    end if;
  elsif new.status = 'concluida' then
    update akf_recebimentos set status = 'repassado', repassado_em = now() where operacao_id = new.id and status = 'comunicado';
  elsif new.status = 'cancelada' then
    update akf_recebimentos set status = 'recebido', operacao_id = null, comunicado_em = null where operacao_id = new.id and status in ('recebido', 'comunicado');
  end if;
  return null;
end $$;
create trigger trg_akf_repasse_status after update of status on akf_operacoes
  for each row when (new.tipo = 'repasse' and new.status is distinct from old.status) execute function fn_akf_repasse_status();

-- Cancelar repasse com transferência registrada não faz sentido: o dinheiro já saiu.
create or replace function fn_akf_repasse_nao_cancela() returns trigger language plpgsql as $$
begin
  if exists (select 1 from akf_repasses where operacao_id = new.id and realizado_em is not null) then
    raise exception 'A transferência do repasse nº % já foi registrada: a comunicação não pode ser cancelada.', new.numero;
  end if;
  return new;
end $$;
create trigger trg_akf_repasse_nao_cancela before update of status on akf_operacoes
  for each row when (new.tipo = 'repasse' and new.status = 'cancelada' and old.status <> 'cancelada') execute function fn_akf_repasse_nao_cancela();

-- 10) Atividades (Central de Gestão) ------------------------------------------------------------------------------------
insert into atividade_regras (codigo, nome, area, modulo, fonte, tabela, gatilho, campo, valor, condicao, autor_coluna, descricao, link) values
  ('fin.akf.recebimento', 'Registrou recebimento de título da AKF', 'financeiro', 'financeiro.akf', 'interacoes', 'interacoes', 'insert', null, null,
   '{"tipo":"akf_recebimento","referencia_tabela":"rec_titulos"}', null, '{descricao}', '/financeiro/recebiveis/{referencia_id}')
on conflict (codigo) do nothing;
