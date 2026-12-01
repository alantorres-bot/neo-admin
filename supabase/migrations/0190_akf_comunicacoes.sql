-- =========================================================
-- Neo Admin — 0190 Módulo AKF: núcleo da Central de Comunicações (Fase 1a da evolução, docs/planejamento-evolucao-central-akf.md)
-- A solicitação de antecipação (0130) vira um caso de uma estrutura comum de operações com a AKF:
--  - akf_operacoes ganha o TIPO (antecipacao | prorrogacao | repasse | relatorio_mensal | boleto | outra), a unidade, a chave de
--    idempotência (gerada pela tela; repetir a gravação devolve a mesma operação), o remetente e a conversa do Gmail, o envio
--    confirmado pela pessoa, a resposta da AKF (aprovada/recusada, custas INFORMADAS pela AKF) e a conclusão (automática ou à mão,
--    com justificativa).
--  - Status: rascunho (em montagem) → solicitada (rascunho criado no Gmail; valor que já existia) → enviada (a pessoa confirmou o
--    envio) → aprovada | recusada → concluida. cancelada em qualquer status aberto. Os 24 registros atuais continuam válidos.
--  - akf_operacao_titulos ganha a parte antecipada (desdobramento), o novo vencimento, a justificativa por título e a data de
--    referência (data do depósito no repasse). A unicidade passa a ser por título inteiro, por parte (e, na 0192, por recebimento).
--  - Funções: akf_marcar_enviada, akf_registrar_resposta, akf_concluir_operacao; akf_criar_solicitacao aceita a chave;
--    akf_marcar_solicitada guarda remetente e conversa; akf_cancelar_solicitacao vale para qualquer tipo aberto.
--  - Atividades (Central de Gestão) por tipo e links para a Central (/financeiro/akf/comunicacoes).
-- Nada aqui altera rec_titulos nem o Consistem. Nada é enviado: o e-mail continua sendo rascunho.
-- =========================================================

-- 1) Cabeçalho --------------------------------------------------------------------------------------------------------
alter table akf_operacoes add column tipo text not null default 'antecipacao'
  check (tipo in ('antecipacao', 'prorrogacao', 'repasse', 'relatorio_mensal', 'boleto', 'outra'));
alter table akf_operacoes add column tipo_rotulo text generated always as (
  case tipo when 'antecipacao' then 'antecipação' when 'prorrogacao' then 'prorrogação' when 'repasse' then 'repasse'
            when 'relatorio_mensal' then 'relatório mensal' when 'boleto' then 'boleto' else 'comunicação' end) stored;
alter table akf_operacoes add column unidade text check (unidade in ('matriz', 'contagem'));
alter table akf_operacoes add column chave uuid unique;
alter table akf_operacoes add column motivo text;
alter table akf_operacoes add column remetente text;
alter table akf_operacoes add column thread_gmail text;
alter table akf_operacoes add column enviada_em timestamptz;
alter table akf_operacoes add column enviada_por uuid references perfis(id);
alter table akf_operacoes add column respondida_em timestamptz;
alter table akf_operacoes add column respondida_por uuid references perfis(id);
alter table akf_operacoes add column resposta_obs text;
alter table akf_operacoes add column custas numeric(14,2) check (custas is null or custas >= 0);
alter table akf_operacoes add column concluida_em timestamptz;
alter table akf_operacoes add column concluida_por uuid references perfis(id);
alter table akf_operacoes add column conclusao_obs text;
alter table akf_operacoes add column concluida_automatica boolean not null default false;

alter table akf_operacoes drop constraint akf_operacoes_status_check;
alter table akf_operacoes add constraint akf_operacoes_status_check
  check (status in ('rascunho', 'solicitada', 'enviada', 'aprovada', 'recusada', 'concluida', 'cancelada'));
alter table akf_operacoes add constraint envio_registrado
  check (status not in ('enviada', 'aprovada', 'recusada', 'concluida') or enviada_em is not null);
alter table akf_operacoes add constraint resposta_registrada
  check (status not in ('aprovada', 'recusada') or respondida_em is not null);
alter table akf_operacoes add constraint conclusao_registrada
  check (status <> 'concluida' or concluida_em is not null);
create index idx_akf_operacoes_tipo_status on akf_operacoes (tipo, status);

-- 2) Itens -------------------------------------------------------------------------------------------------------------
alter table akf_operacao_titulos add column parte_id uuid references akf_desdobramentos(id);
alter table akf_operacao_titulos add column vencimento_novo date;
alter table akf_operacao_titulos add column justificativa text;
alter table akf_operacao_titulos add column data_referencia date;
alter table akf_operacao_titulos drop constraint akf_operacao_titulos_operacao_id_titulo_id_key;
create unique index uq_akf_operacao_titulo_inteiro on akf_operacao_titulos (operacao_id, titulo_id) where parte_id is null;
create unique index uq_akf_operacao_parte on akf_operacao_titulos (operacao_id, parte_id) where parte_id is not null;

-- 3) Transições do cabeçalho -------------------------------------------------------------------------------------------
-- Campos de identidade não mudam; a exclusão da lista (0133) continua igual; status só anda pelas transições abaixo.
create or replace function fn_akf_operacoes_regras() returns trigger language plpgsql as $$
begin
  if new.numero <> old.numero or new.data <> old.data or new.criado_por is distinct from old.criado_por or new.criado_em <> old.criado_em
     or new.tipo <> old.tipo or new.unidade is distinct from old.unidade or new.chave is distinct from old.chave then
    raise exception 'Número, data, tipo, unidade e autor da operação não mudam.';
  end if;

  if new.excluida_em is distinct from old.excluida_em or new.excluida_por is distinct from old.excluida_por
     or new.motivo_exclusao is distinct from old.motivo_exclusao then
    if old.excluida_em is not null then
      raise exception 'A solicitação nº % já foi excluída da lista.', old.numero;
    end if;
    if old.status <> 'cancelada' then
      raise exception 'Só solicitação cancelada pode ser excluída da lista. Cancele a nº % antes.', old.numero;
    end if;
    if not tem_acesso_area('financeiro', 'gestor') then
      raise exception 'Somente gestor do Financeiro (ou acima) pode excluir uma solicitação da lista.';
    end if;
    -- tipo_rotulo é coluna gerada: no gatilho BEFORE ela ainda vem nula no NEW.
    if (to_jsonb(new) - 'excluida_em' - 'excluida_por' - 'motivo_exclusao' - 'tipo_rotulo') <> (to_jsonb(old) - 'excluida_em' - 'excluida_por' - 'motivo_exclusao' - 'tipo_rotulo') then
      raise exception 'Ao excluir da lista, nada mais da solicitação pode mudar.';
    end if;
    new.excluida_em := now();
    new.excluida_por := auth.uid();
    new.motivo_exclusao := coalesce(nullif(trim(new.motivo_exclusao), ''), 'Excluída da lista');
    return new;
  end if;

  if old.status = 'cancelada' then
    raise exception 'A solicitação nº % está cancelada e não pode mais ser alterada.', old.numero;
  end if;
  if old.status in ('recusada', 'concluida') then
    raise exception 'A operação nº % já está encerrada (%).', old.numero, old.status;
  end if;
  if old.status = 'solicitada' and new.status = 'rascunho' then
    raise exception 'A solicitação nº % já foi solicitada à AKF; não volta a rascunho.', old.numero;
  end if;
  if new.status <> old.status and not (
       (old.status = 'rascunho'   and new.status in ('solicitada', 'cancelada'))
    or (old.status = 'solicitada' and new.status in ('enviada', 'cancelada'))
    or (old.status = 'enviada'    and new.status in ('aprovada', 'recusada', 'concluida', 'cancelada'))
    or (old.status = 'aprovada'   and new.status in ('concluida', 'cancelada'))) then
    raise exception 'A operação nº % não pode passar de % para %.', old.numero, old.status, new.status;
  end if;
  return new;
end $$;

-- 4) Views -------------------------------------------------------------------------------------------------------------
create or replace view akf_vw_operacoes with (security_invoker = true) as
select o.id, o.numero, o.data, o.status, o.observacao, o.assunto, o.corpo, o.mensagem_id, o.criado_em, o.solicitada_em, o.cancelada_em, o.motivo_cancelamento,
       o.criado_por, o.solicitada_por, o.cancelada_por, pc.nome as criado_por_nome, ps.nome as solicitada_por_nome, pk.nome as cancelada_por_nome,
       m.id_externo as rascunho_gmail, m.destinatario, m.cc,
       (select count(*)::int from akf_operacao_titulos t where t.operacao_id = o.id) as itens,
       (select coalesce(sum(t.valor_solicitado), 0) from akf_operacao_titulos t where t.operacao_id = o.id) as total,
       (select count(*)::int from akf_operacao_titulos t where t.operacao_id = o.id and t.parcial) as parciais,
       (select count(*)::int from akf_operacao_titulos t where t.operacao_id = o.id and t.sem_boleto) as sem_boleto,
       o.excluida_em, o.excluida_por, o.motivo_exclusao, px.nome as excluida_por_nome,
       o.tipo, o.tipo_rotulo, o.unidade, o.chave, o.motivo, o.remetente, o.thread_gmail,
       o.enviada_em, o.enviada_por, pe.nome as enviada_por_nome,
       o.respondida_em, o.respondida_por, pr.nome as respondida_por_nome, o.resposta_obs, o.custas,
       o.concluida_em, o.concluida_por, pf.nome as concluida_por_nome, o.conclusao_obs, o.concluida_automatica,
       (select string_agg(distinct t.cliente_nome, ', ') from akf_operacao_titulos t where t.operacao_id = o.id) as clientes,
       (select string_agg(t.documento, ', ' order by t.ordem) from akf_operacao_titulos t where t.operacao_id = o.id) as documentos
  from akf_operacoes o
  left join perfis pc on pc.id = o.criado_por
  left join perfis ps on ps.id = o.solicitada_por
  left join perfis pk on pk.id = o.cancelada_por
  left join perfis px on px.id = o.excluida_por
  left join perfis pe on pe.id = o.enviada_por
  left join perfis pr on pr.id = o.respondida_por
  left join perfis pf on pf.id = o.concluida_por
  left join mensagens m on m.id = o.mensagem_id;

-- Título (ou parte) numa operação ABERTA de qualquer tipo.
create view akf_vw_titulos_em_operacao with (security_invoker = true) as
select t.titulo_id, t.parte_id, o.id as operacao_id, o.numero, o.tipo, o.status, t.valor_solicitado, t.parcial, t.vencimento_novo
  from akf_operacao_titulos t
  join akf_operacoes o on o.id = t.operacao_id
 where o.status in ('rascunho', 'solicitada', 'enviada', 'aprovada');

-- Compatibilidade: a antecipação aberta (as telas e akf_criar_solicitacao usam esta view).
create or replace view akf_vw_titulos_solicitados with (security_invoker = true) as
select t.titulo_id, o.id as operacao_id, o.numero, o.status, t.valor_solicitado, t.parcial
  from akf_operacao_titulos t
  join akf_operacoes o on o.id = t.operacao_id
 where o.tipo = 'antecipacao' and o.status in ('rascunho', 'solicitada', 'enviada', 'aprovada');

-- 5) Idempotência: mesma chave devolve a operação já gravada (do mesmo autor e tipo) -------------------------------------
create function akf_operacao_da_chave(p_chave uuid, p_tipo text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
begin
  if p_chave is null then
    return null;
  end if;
  select o.id, o.numero, o.tipo, o.criado_por,
         (select count(*)::int from akf_operacao_titulos t where t.operacao_id = o.id) as itens,
         (select coalesce(sum(t.valor_solicitado), 0) from akf_operacao_titulos t where t.operacao_id = o.id) as total
    into v_op from akf_operacoes o where o.chave = p_chave;
  if not found then
    return null;
  end if;
  if v_op.tipo <> p_tipo or v_op.criado_por is distinct from auth.uid() then
    raise exception 'Chave de formulário já usada em outra operação. Recarregue a página e monte de novo.';
  end if;
  return jsonb_build_object('id', v_op.id, 'numero', v_op.numero, 'itens', v_op.itens, 'total', v_op.total, 'repetida', true);
end $$;
revoke all on function akf_operacao_da_chave(uuid, text) from public, anon;
grant execute on function akf_operacao_da_chave(uuid, text) to authenticated;

-- 6) Antecipação: mesma função de 0130, agora com a chave de idempotência (e a regra de "título em solicitação aberta"
--    pela view nova). Tudo o mais igual.
drop function akf_criar_solicitacao(jsonb, text, date);
create function akf_criar_solicitacao(p_itens jsonb, p_observacao text default null, p_data date default null, p_chave uuid default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Cuiaba')::date;
  v_data date := coalesce(p_data, v_hoje);
  v_id uuid;
  v_numero int;
  v_item jsonb;
  v_titulo record;
  v_valor numeric;
  v_restante numeric;
  v_parcial boolean;
  v_doc text;
  v_ordem int := 0;
  v_total numeric := 0;
  v_qtd int;
  v_aberta int;
  v_repetida jsonb;
  v_unidades int;
  v_unidade text;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode montar uma solicitação de antecipação.';
  end if;
  v_repetida := akf_operacao_da_chave(p_chave, 'antecipacao');
  if v_repetida is not null then
    return v_repetida;
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Marque pelo menos um título.';
  end if;
  if jsonb_array_length(p_itens) > 100 then
    raise exception 'No máximo 100 títulos por solicitação.';
  end if;
  if v_data < v_hoje - 30 or v_data > v_hoje + 30 then
    raise exception 'A data da solicitação deve ficar até 30 dias antes ou depois de hoje.';
  end if;
  select count(distinct x ->> 'titulo_id') into v_qtd from jsonb_array_elements(p_itens) as x;
  if v_qtd <> jsonb_array_length(p_itens) then
    raise exception 'O mesmo título aparece mais de uma vez.';
  end if;

  -- A antecipação aceita títulos das duas unidades (como antes); a unidade fica gravada quando todos são da mesma.
  select count(distinct r.unidade), min(r.unidade) into v_unidades, v_unidade
    from rec_titulos r where r.id in (select (x ->> 'titulo_id')::uuid from jsonb_array_elements(p_itens) as x);

  lock table akf_operacoes in share row exclusive mode;
  select coalesce(max(numero), 0) + 1 into v_numero from akf_operacoes;
  insert into akf_operacoes (numero, data, observacao, tipo, chave, unidade)
  values (v_numero, v_data, nullif(trim(coalesce(p_observacao, '')), ''), 'antecipacao', p_chave, case when v_unidades = 1 then v_unidade end)
  returning id into v_id;

  for v_item in
    select x from jsonb_array_elements(p_itens) as x
  loop
    select t.id, t.documento, t.parcela, t.contraparte_id, t.vencimento, t.valor, t.estagio, t.cedido, t.contestado, t.cod_portador, c.nome as cliente
      into v_titulo
      from rec_titulos t join contrapartes c on c.id = t.contraparte_id
     where t.id = (v_item ->> 'titulo_id')::uuid;
    if not found then
      raise exception 'Título não encontrado (ou você não tem acesso a ele).';
    end if;
    v_doc := v_titulo.documento || case when v_titulo.parcela <> '1' then '/' || v_titulo.parcela else '' end;

    if v_titulo.estagio in ('pago', 'renegociado', 'cancelado') then
      raise exception 'O título % já está encerrado.', v_doc;
    end if;
    if v_titulo.cedido or v_titulo.cod_portador = '998' then
      raise exception 'O título % já está na AKF.', v_doc;
    end if;
    if v_titulo.contestado then
      raise exception 'O título % está contestado pelo cliente.', v_doc;
    end if;
    if v_titulo.estagio not in ('importado', 'aguardando_boleto', 'boleto_enviado', 'confirmado_cliente') then
      raise exception 'O título % não está em estágio antecipável (%).', v_doc, v_titulo.estagio;
    end if;
    if v_titulo.vencimento < v_hoje then
      raise exception 'O título % já venceu: título vencido não é antecipável.', v_doc;
    end if;
    select count(*) into v_aberta from akf_vw_titulos_solicitados s where s.titulo_id = v_titulo.id and s.operacao_id <> v_id;
    if v_aberta > 0 then
      raise exception 'O título % já está em outra solicitação em aberto (nº %).', v_doc,
        (select min(s.numero) from akf_vw_titulos_solicitados s where s.titulo_id = v_titulo.id and s.operacao_id <> v_id);
    end if;

    select v_titulo.valor - coalesce(sum(d.valor), 0) into v_restante from akf_desdobramentos d where d.titulo_id = v_titulo.id and d.status = 'ativo';
    v_valor := coalesce(nullif(v_item ->> 'valor', '')::numeric, v_restante);
    if v_valor <= 0 then
      raise exception 'Informe o valor a solicitar do título %.', v_doc;
    end if;
    if v_valor <> round(v_valor, 2) then
      raise exception 'O valor do título % tem no máximo 2 casas decimais.', v_doc;
    end if;
    if v_valor > v_restante then
      raise exception 'O valor solicitado do título % (R$ %) passa do que resta com a Neo (R$ %).', v_doc,
        translate(to_char(v_valor, 'FM999,999,999,990.00'), ',.', '.,'), translate(to_char(v_restante, 'FM999,999,999,990.00'), ',.', '.,');
    end if;
    v_parcial := v_valor < v_restante;

    v_ordem := v_ordem + 1;
    insert into akf_operacao_titulos (operacao_id, titulo_id, contraparte_id, documento, cliente_nome, vencimento, valor_titulo, valor_restante,
                                      valor_solicitado, parcial, sem_boleto, observacao, ordem)
    values (v_id, v_titulo.id, v_titulo.contraparte_id, v_doc, v_titulo.cliente, v_titulo.vencimento, v_titulo.valor, v_restante,
            v_valor, v_parcial, coalesce((v_item ->> 'sem_boleto')::boolean, false), nullif(trim(coalesce(v_item ->> 'observacao', '')), ''), v_ordem);
    v_total := v_total + v_valor;

    insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
    values ('financeiro.akf', v_titulo.contraparte_id, 'rec_titulos', v_titulo.id, 'interno', 'akf_solicitacao',
            'Incluído na solicitação de antecipação nº ' || v_numero || ': R$ ' || translate(to_char(v_valor, 'FM999,999,999,990.00'), ',.', '.,')
            || case when v_parcial then ' (parcial; restava R$ ' || translate(to_char(v_restante, 'FM999,999,999,990.00'), ',.', '.,') || ')' else '' end
            || case when coalesce((v_item ->> 'sem_boleto')::boolean, false) then '. Operar 01 dia após o vencimento, sem boleto' else '' end || '.',
            auth.uid());
  end loop;

  update akf_operacao_titulos t set ordem = n.ordem
    from (select id, row_number() over (order by vencimento, documento) as ordem from akf_operacao_titulos where operacao_id = v_id) n
   where t.id = n.id and t.ordem <> n.ordem;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'itens', v_ordem, 'total', v_total);
end $$;
revoke all on function akf_criar_solicitacao(jsonb, text, date, uuid) from public, anon;
grant execute on function akf_criar_solicitacao(jsonb, text, date, uuid) to authenticated;

-- 7) Rascunho criado (Edge Function) — guarda remetente e conversa; vale para qualquer tipo ------------------------------
drop function akf_marcar_solicitada(uuid, uuid, uuid);
create function akf_marcar_solicitada(p_operacao uuid, p_mensagem uuid, p_usuario uuid default null, p_remetente text default null, p_thread text default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
  v_msg record;
  v_quem uuid := coalesce(p_usuario, auth.uid());
begin
  select id, numero, status, tipo, tipo_rotulo into v_op from akf_operacoes where id = p_operacao;
  if not found then
    raise exception 'Solicitação não encontrada (ou você não tem acesso a ela).';
  end if;
  if v_op.status <> 'rascunho' then
    raise exception 'A solicitação nº % não está em rascunho.', v_op.numero;
  end if;
  select id, modulo, status, id_externo, assunto, corpo into v_msg from mensagens where id = p_mensagem;
  if not found or v_msg.modulo <> 'financeiro.akf' then
    raise exception 'Mensagem da solicitação não encontrada.';
  end if;
  if v_msg.id_externo is null then
    raise exception 'A mensagem ainda não tem o rascunho do Gmail.';
  end if;

  update akf_operacoes
     set status = 'solicitada', mensagem_id = p_mensagem, assunto = v_msg.assunto, corpo = v_msg.corpo,
         solicitada_em = now(), solicitada_por = v_quem, remetente = nullif(trim(coalesce(p_remetente, '')), ''), thread_gmail = nullif(p_thread, '')
   where id = p_operacao;

  insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
  select 'financeiro.akf', t.contraparte_id, 'rec_titulos', t.titulo_id, 'email', 'akf_solicitacao_rascunho',
         case when v_op.tipo = 'antecipacao'
              then 'Solicitação de antecipação nº ' || v_op.numero || ': rascunho do e-mail à AKF criado no Gmail. Aguardando conferência e envio.'
              else 'Comunicação de ' || v_op.tipo_rotulo || ' à AKF nº ' || v_op.numero || ': rascunho do e-mail criado no Gmail. Aguardando conferência e envio.' end,
         v_quem
    from akf_operacao_titulos t where t.operacao_id = p_operacao;

  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero);
end $$;
revoke all on function akf_marcar_solicitada(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function akf_marcar_solicitada(uuid, uuid, uuid, text, text) to authenticated, service_role;

-- Interação em cada título da operação (uma linha por título distinto).
create function akf_registrar_interacoes(p_operacao uuid, p_tipo text, p_canal canal, p_descricao text) returns void
language sql security invoker set search_path = public as $$
  insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
  select distinct on (t.titulo_id) 'financeiro.akf', t.contraparte_id, 'rec_titulos', t.titulo_id, p_canal, p_tipo, p_descricao, auth.uid()
    from akf_operacao_titulos t where t.operacao_id = p_operacao
   order by t.titulo_id;
$$;
revoke all on function akf_registrar_interacoes(uuid, text, canal, text) from public, anon;
grant execute on function akf_registrar_interacoes(uuid, text, canal, text) to authenticated, service_role;

-- 8) E-mail enviado (a pessoa confirma: o Neo Admin não vê a caixa de saída) --------------------------------------------
create function akf_marcar_enviada(p_operacao uuid) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
  v_n int;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode registrar o envio.';
  end if;
  select id, numero, status, tipo_rotulo into v_op from akf_operacoes where id = p_operacao;
  if not found then
    raise exception 'Operação não encontrada (ou você não tem acesso a ela).';
  end if;
  if v_op.status <> 'solicitada' then
    raise exception 'A operação nº % não está com rascunho criado (situação: %).', v_op.numero, v_op.status;
  end if;
  update akf_operacoes set status = 'enviada', enviada_em = now(), enviada_por = auth.uid() where id = p_operacao;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'Você não tem permissão para alterar a operação.';
  end if;
  perform akf_registrar_interacoes(p_operacao, 'akf_enviada', 'email',
    'E-mail de ' || v_op.tipo_rotulo || ' nº ' || v_op.numero || ' enviado à AKF (confirmado no Neo Admin).');
  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero);
end $$;
revoke all on function akf_marcar_enviada(uuid) from public, anon;
grant execute on function akf_marcar_enviada(uuid) to authenticated;

-- 9) Resposta da AKF: aprovada | recusada; custas SÓ como a AKF informou (nada é calculado) ------------------------------
create function akf_registrar_resposta(p_operacao uuid, p_resposta text, p_obs text default null, p_custas numeric default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode registrar a resposta da AKF.';
  end if;
  if p_resposta not in ('aprovada', 'recusada') then
    raise exception 'Resposta inválida: use aprovada ou recusada.';
  end if;
  if p_custas is not null and (p_custas < 0 or p_custas <> round(p_custas, 2)) then
    raise exception 'Custas: valor positivo com até 2 casas decimais.';
  end if;
  if p_resposta = 'recusada' and length(trim(coalesce(p_obs, ''))) < 5 then
    raise exception 'Informe o que a AKF respondeu (motivo da recusa).';
  end if;
  select id, numero, status, tipo, tipo_rotulo into v_op from akf_operacoes where id = p_operacao;
  if not found then
    raise exception 'Operação não encontrada (ou você não tem acesso a ela).';
  end if;
  if v_op.tipo = 'repasse' then
    raise exception 'Repasse não tem aprovação da AKF: registre o repasse realizado.';
  end if;
  if v_op.status <> 'enviada' then
    raise exception 'Registre a resposta depois de marcar o e-mail como enviado (operação nº %: %).', v_op.numero, v_op.status;
  end if;
  update akf_operacoes
     set status = p_resposta, respondida_em = now(), respondida_por = auth.uid(),
         resposta_obs = nullif(trim(coalesce(p_obs, '')), ''), custas = p_custas
   where id = p_operacao;
  perform akf_registrar_interacoes(p_operacao, 'akf_resposta', 'email',
    'AKF ' || case when p_resposta = 'aprovada' then 'aprovou' else 'recusou' end || ' a ' || v_op.tipo_rotulo || ' nº ' || v_op.numero
    || case when p_custas is not null then '. Custas informadas pela AKF: R$ ' || translate(to_char(p_custas, 'FM999,999,999,990.00'), ',.', '.,') else '' end
    || case when nullif(trim(coalesce(p_obs, '')), '') is not null then '. ' || trim(p_obs) else '' end || '.');
  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero, 'status', p_resposta);
end $$;
revoke all on function akf_registrar_resposta(uuid, text, text, numeric) from public, anon;
grant execute on function akf_registrar_resposta(uuid, text, text, numeric) to authenticated;

-- 10) Conclusão à mão, com justificativa (a automática vem da fonte oficial: ver 0191) ----------------------------------
create function akf_concluir_operacao(p_operacao uuid, p_justificativa text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode concluir a operação.';
  end if;
  if length(trim(coalesce(p_justificativa, ''))) < 5 then
    raise exception 'Informe a justificativa da conclusão (ex.: o que confirmou o resultado).';
  end if;
  select id, numero, status, tipo, tipo_rotulo into v_op from akf_operacoes where id = p_operacao;
  if not found then
    raise exception 'Operação não encontrada (ou você não tem acesso a ela).';
  end if;
  if v_op.tipo = 'repasse' then
    raise exception 'O repasse é concluído ao registrar a transferência realizada.';
  end if;
  if v_op.status not in ('enviada', 'aprovada') then
    raise exception 'Só operação enviada ou aprovada pode ser concluída (nº %: %).', v_op.numero, v_op.status;
  end if;
  update akf_operacoes
     set status = 'concluida', concluida_em = now(), concluida_por = auth.uid(), conclusao_obs = trim(p_justificativa), concluida_automatica = false
   where id = p_operacao;
  perform akf_registrar_interacoes(p_operacao, 'akf_concluida', 'interno',
    initcap(v_op.tipo_rotulo) || ' nº ' || v_op.numero || ' concluída. ' || trim(p_justificativa));
  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero);
end $$;
revoke all on function akf_concluir_operacao(uuid, text) from public, anon;
grant execute on function akf_concluir_operacao(uuid, text) to authenticated;

-- 11) Cancelar: qualquer tipo, em qualquer status aberto ------------------------------------------------------------------
create or replace function akf_cancelar_solicitacao(p_operacao uuid, p_motivo text)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_op record;
  v_atualizados int;
begin
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Informe o motivo do cancelamento.';
  end if;
  select id, numero, status, mensagem_id, tipo, tipo_rotulo into v_op from akf_operacoes where id = p_operacao;
  if not found then
    raise exception 'Solicitação não encontrada (ou você não tem acesso a ela).';
  end if;
  if v_op.status = 'cancelada' then
    raise exception 'A solicitação nº % já está cancelada.', v_op.numero;
  end if;
  if v_op.status in ('recusada', 'concluida') then
    raise exception 'A operação nº % já está encerrada (%).', v_op.numero, v_op.status;
  end if;

  update akf_operacoes
     set status = 'cancelada', cancelada_em = now(), cancelada_por = auth.uid(), motivo_cancelamento = trim(p_motivo)
   where id = p_operacao;
  get diagnostics v_atualizados = row_count;
  if v_atualizados <> 1 then
    raise exception 'Você não tem permissão para cancelar (é preciso ser operador do Financeiro).';
  end if;
  if v_op.mensagem_id is not null then
    update mensagens set status = 'descartada' where id = v_op.mensagem_id and status = 'rascunho';
  end if;

  perform akf_registrar_interacoes(p_operacao, 'akf_solicitacao_cancelada', 'interno',
    case when v_op.tipo = 'antecipacao' then 'Solicitação de antecipação nº ' || v_op.numero || ' cancelada. '
         else initcap(v_op.tipo_rotulo) || ' nº ' || v_op.numero || ' cancelada. ' end || trim(p_motivo));

  return jsonb_build_object('id', p_operacao, 'numero', v_op.numero);
end $$;

-- 12) Atividades (Central de Gestão) e links da Central ------------------------------------------------------------------
update atividade_regras set condicao = '{"tipo":"antecipacao"}', link = '/financeiro/akf/comunicacoes/{id}' where codigo = 'fin.akf.solicitou';
update atividade_regras set nome = 'Cancelou operação com a AKF', descricao = 'Cancelou a {tipo_rotulo} nº {numero}: {motivo_cancelamento}',
       link = '/financeiro/akf/comunicacoes/{id}' where codigo = 'fin.akf.cancelou';
insert into atividade_regras (codigo, nome, area, modulo, fonte, tabela, gatilho, campo, valor, condicao, autor_coluna, descricao, link) values
  ('fin.akf.rascunho_prorrogacao', 'Preparou prorrogação à AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'solicitada',
   '{"tipo":"prorrogacao"}', 'solicitada_por', 'Preparou o e-mail de prorrogação nº {numero} à AKF', '/financeiro/akf/comunicacoes/{id}'),
  ('fin.akf.rascunho_repasse', 'Preparou comunicação de repasse à AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'solicitada',
   '{"tipo":"repasse"}', 'solicitada_por', 'Preparou o e-mail de repasse nº {numero} à AKF', '/financeiro/akf/comunicacoes/{id}'),
  ('fin.akf.enviou', 'Enviou e-mail à AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'enviada', null, 'enviada_por',
   'Enviou à AKF a {tipo_rotulo} nº {numero}', '/financeiro/akf/comunicacoes/{id}'),
  ('fin.akf.aprovada', 'Registrou aprovação da AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'aprovada', null, 'respondida_por',
   'AKF aprovou a {tipo_rotulo} nº {numero}', '/financeiro/akf/comunicacoes/{id}'),
  ('fin.akf.recusada', 'Registrou recusa da AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'recusada', null, 'respondida_por',
   'AKF recusou a {tipo_rotulo} nº {numero}: {resposta_obs}', '/financeiro/akf/comunicacoes/{id}'),
  ('fin.akf.concluiu', 'Concluiu operação com a AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'concluida', null, 'concluida_por',
   'Concluiu a {tipo_rotulo} nº {numero}', '/financeiro/akf/comunicacoes/{id}')
on conflict (codigo) do nothing;
