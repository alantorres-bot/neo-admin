-- =========================================================
-- Neo Admin — 0191 Módulo AKF: solicitação de prorrogação (Fase 1b da Central de Comunicações)
-- Só entra título (ou parte antecipada) que ESTÁ na AKF — a regra vale aqui, no banco, não só na tela:
--  - título inteiro: cedido ou portador 998, em aberto (não pago/renegociado/cancelado);
--  - parte (akf_desdobramentos): ativa, de título em aberto que não está inteiro na AKF.
-- Novo vencimento: depois do vencimento atual, a partir de hoje e até 3 anos do vencimento atual. Uma unidade por operação.
-- Um título/parte não fica em duas prorrogações abertas. A prorrogação NÃO altera rec_titulos, as partes nem o Consistem.
-- Conclusão: automática quando a prorrogação está APROVADA e a sincronização do Consistem traz, em todos os títulos inteiros,
-- o vencimento pedido (gatilho em rec_titulos). Prorrogação com parte antecipada só se conclui à mão, com justificativa (o
-- Consistem não conhece as partes; a conferência com a planilha da AKF é a fonte delas).
-- =========================================================

alter table akf_operacoes add column cancelar_boleto boolean;

create function akf_criar_prorrogacao(p_itens jsonb, p_motivo text, p_cancelar_boleto boolean default true, p_chave uuid default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Cuiaba')::date;
  v_id uuid;
  v_numero int;
  v_item jsonb;
  v_titulo record;
  v_parte record;
  v_parte_id uuid;
  v_novo date;
  v_atual date;
  v_valor numeric;
  v_doc text;
  v_unidade text;
  v_ordem int := 0;
  v_total numeric := 0;
  v_qtd int;
  v_aberta int;
  v_repetida jsonb;
begin
  if auth.uid() is null or not tem_acesso_area('financeiro', 'operador') then
    raise exception 'Somente operador do Financeiro (ou acima) pode solicitar prorrogação à AKF.';
  end if;
  v_repetida := akf_operacao_da_chave(p_chave, 'prorrogacao');
  if v_repetida is not null then
    return v_repetida;
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Marque pelo menos um título.';
  end if;
  if jsonb_array_length(p_itens) > 100 then
    raise exception 'No máximo 100 títulos por solicitação.';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Informe o motivo da prorrogação.';
  end if;
  select count(distinct (x ->> 'titulo_id') || '/' || coalesce(x ->> 'parte_id', '')) into v_qtd from jsonb_array_elements(p_itens) as x;
  if v_qtd <> jsonb_array_length(p_itens) then
    raise exception 'O mesmo título aparece mais de uma vez.';
  end if;

  lock table akf_operacoes in share row exclusive mode;
  select coalesce(max(numero), 0) + 1 into v_numero from akf_operacoes;

  for v_item in select x from jsonb_array_elements(p_itens) as x
  loop
    select t.id, t.documento, t.parcela, t.contraparte_id, t.vencimento, t.valor, t.estagio, t.cedido, t.cod_portador, t.unidade, c.nome as cliente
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
    v_parte_id := nullif(v_item ->> 'parte_id', '')::uuid;

    if v_parte_id is null then
      if not (v_titulo.cedido or v_titulo.cod_portador = '998') then
        raise exception 'O título % não está na carteira da AKF: só se prorroga título (ou parte) antecipado.', v_doc;
      end if;
      v_atual := v_titulo.vencimento;
      v_valor := v_titulo.valor;
    else
      select d.id, d.valor, d.vencimento, d.status into v_parte from akf_desdobramentos d where d.id = v_parte_id and d.titulo_id = v_titulo.id;
      if not found or v_parte.status <> 'ativo' then
        raise exception 'A parte antecipada do título % não está ativa na AKF.', v_doc;
      end if;
      if v_titulo.cedido or v_titulo.cod_portador = '998' then
        raise exception 'O título % está inteiro na AKF: prorrogue o título, não a parte.', v_doc;
      end if;
      v_atual := v_parte.vencimento;
      v_valor := v_parte.valor;
    end if;

    if v_unidade is null then
      v_unidade := v_titulo.unidade;
      insert into akf_operacoes (numero, tipo, motivo, cancelar_boleto, chave, unidade)
      values (v_numero, 'prorrogacao', trim(p_motivo), coalesce(p_cancelar_boleto, true), p_chave, v_unidade)
      returning id into v_id;
    elsif v_unidade <> v_titulo.unidade then
      raise exception 'Uma prorrogação por unidade: o título % é da %, os demais da %.', v_doc,
        case v_titulo.unidade when 'contagem' then 'Filial Contagem' else 'Matriz' end, case v_unidade when 'contagem' then 'Filial Contagem' else 'Matriz' end;
    end if;

    v_novo := nullif(v_item ->> 'vencimento_novo', '')::date;
    if v_novo is null then
      raise exception 'Informe o novo vencimento do título %.', v_doc;
    end if;
    if v_novo <= v_atual then
      raise exception 'O novo vencimento do título % (%) deve ser depois do atual (%).', v_doc, to_char(v_novo, 'DD/MM/YYYY'), to_char(v_atual, 'DD/MM/YYYY');
    end if;
    if v_novo < v_hoje then
      raise exception 'O novo vencimento do título % não pode ser anterior a hoje.', v_doc;
    end if;
    if v_novo > v_atual + interval '3 years' then
      raise exception 'O novo vencimento do título % passa de 3 anos do vencimento atual.', v_doc;
    end if;

    select count(*) into v_aberta from akf_vw_titulos_em_operacao s
     where s.tipo = 'prorrogacao' and s.titulo_id = v_titulo.id and s.parte_id is not distinct from v_parte_id and s.operacao_id is distinct from v_id;
    if v_aberta > 0 then
      raise exception 'O título % já está em outra prorrogação em aberto (nº %).', v_doc,
        (select min(s.numero) from akf_vw_titulos_em_operacao s where s.tipo = 'prorrogacao' and s.titulo_id = v_titulo.id and s.parte_id is not distinct from v_parte_id and s.operacao_id is distinct from v_id);
    end if;

    v_ordem := v_ordem + 1;
    insert into akf_operacao_titulos (operacao_id, titulo_id, parte_id, contraparte_id, documento, cliente_nome, vencimento, vencimento_novo,
                                      valor_titulo, valor_restante, valor_solicitado, parcial, justificativa, ordem)
    values (v_id, v_titulo.id, v_parte_id, v_titulo.contraparte_id, v_doc, v_titulo.cliente, v_atual, v_novo,
            v_titulo.valor, v_valor, v_valor, v_parte_id is not null, nullif(trim(coalesce(v_item ->> 'justificativa', '')), ''), v_ordem);
    v_total := v_total + v_valor;

    insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
    values ('financeiro.akf', v_titulo.contraparte_id, 'rec_titulos', v_titulo.id, 'interno', 'akf_prorrogacao',
            'Incluído na solicitação de prorrogação nº ' || v_numero || case when v_parte_id is not null then ' (parte antecipada)' else '' end
            || ': vencimento ' || to_char(v_atual, 'DD/MM/YYYY') || ' → ' || to_char(v_novo, 'DD/MM/YYYY') || '. O vencimento só muda quando a AKF confirmar e o Consistem for atualizado.',
            auth.uid());
  end loop;

  update akf_operacao_titulos t set ordem = n.ordem
    from (select id, row_number() over (order by vencimento, documento) as ordem from akf_operacao_titulos where operacao_id = v_id) n
   where t.id = n.id and t.ordem <> n.ordem;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'itens', v_ordem, 'total', v_total);
end $$;
revoke all on function akf_criar_prorrogacao(jsonb, text, boolean, uuid) from public, anon;
grant execute on function akf_criar_prorrogacao(jsonb, text, boolean, uuid) to authenticated;

-- Conclusão automática: prorrogação aprovada, sem partes, com todos os títulos já no vencimento pedido (fonte: Consistem).
create function akf_verificar_prorrogacao(p_operacao uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_op record;
  v_pendentes int;
begin
  select id, numero, status, tipo into v_op from akf_operacoes where id = p_operacao;
  if not found or v_op.tipo <> 'prorrogacao' or v_op.status <> 'aprovada' then
    return false;
  end if;
  select count(*) into v_pendentes
    from akf_operacao_titulos i join rec_titulos r on r.id = i.titulo_id
   where i.operacao_id = p_operacao and (i.parte_id is not null or r.vencimento is distinct from i.vencimento_novo);
  if v_pendentes > 0 then
    return false;
  end if;
  update akf_operacoes
     set status = 'concluida', concluida_em = now(), concluida_por = auth.uid(), concluida_automatica = true,
         conclusao_obs = 'Novo vencimento confirmado pela sincronização do Consistem.'
   where id = p_operacao;
  insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
  select distinct on (i.titulo_id) 'financeiro.akf', i.contraparte_id, 'rec_titulos', i.titulo_id, 'interno', 'akf_concluida',
         'Prorrogação nº ' || v_op.numero || ' concluída: o Consistem já mostra o vencimento ' || to_char(i.vencimento_novo, 'DD/MM/YYYY') || '.', auth.uid()
    from akf_operacao_titulos i where i.operacao_id = p_operacao order by i.titulo_id;
  return true;
end $$;
revoke all on function akf_verificar_prorrogacao(uuid) from public, anon;

-- A sincronização mudou o vencimento de um título: confere as prorrogações aprovadas que o incluem.
create function fn_akf_prorrogacao_vencimento() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_op uuid;
begin
  for v_op in
    select distinct i.operacao_id from akf_operacao_titulos i join akf_operacoes o on o.id = i.operacao_id
     where i.titulo_id = new.id and o.tipo = 'prorrogacao' and o.status = 'aprovada'
  loop
    perform akf_verificar_prorrogacao(v_op);
  end loop;
  return null;
end $$;
create trigger trg_akf_prorrogacao_vencimento after update of vencimento on rec_titulos
  for each row when (new.vencimento is distinct from old.vencimento) execute function fn_akf_prorrogacao_vencimento();

-- Aprovada depois de o Consistem já estar atualizado: conclui na hora.
create function fn_akf_prorrogacao_aprovada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform akf_verificar_prorrogacao(new.id);
  return null;
end $$;
create trigger trg_akf_prorrogacao_aprovada after update of status on akf_operacoes
  for each row when (new.tipo = 'prorrogacao' and new.status = 'aprovada' and old.status <> 'aprovada') execute function fn_akf_prorrogacao_aprovada();
