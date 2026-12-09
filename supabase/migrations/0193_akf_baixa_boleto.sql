-- =========================================================
-- Neo Admin — 0193 Módulo AKF: solicitação de baixa de boleto (cliente não pagou; o título vai a cartório)
-- Usa o tipo 'boleto', que a 0190 já previa. Pede à AKF a baixa do boleto ANTES de o título ir a cartório, para o cliente não
-- conseguir mais pagar o boleto depois do apontamento.
-- Só entra título (ou parte antecipada) que ESTÁ na AKF, em aberto e VENCIDO — regra no banco, como na prorrogação (0191).
-- Uma unidade por operação; um título/parte não fica em duas baixas abertas.
-- Não altera rec_titulos, as partes nem o Consistem, e não registra o envio a cartório (isso segue fora daqui).
-- Ciclo comum da 0190: rascunho → solicitada → enviada → aprovada | recusada → concluída à mão, com justificativa
-- (ex.: comprovante de baixa recebido da AKF, anexado à operação).
-- =========================================================

create function akf_criar_baixa_boleto(p_itens jsonb, p_observacao text default null, p_chave uuid default null)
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
  v_vencimento date;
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
    raise exception 'Somente operador do Financeiro (ou acima) pode solicitar baixa de boleto à AKF.';
  end if;
  v_repetida := akf_operacao_da_chave(p_chave, 'boleto');
  if v_repetida is not null then
    return v_repetida;
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Marque pelo menos um título.';
  end if;
  if jsonb_array_length(p_itens) > 100 then
    raise exception 'No máximo 100 títulos por solicitação.';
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
        raise exception 'O título % não está na carteira da AKF: o boleto dele não é da AKF.', v_doc;
      end if;
      v_vencimento := v_titulo.vencimento;
      v_valor := v_titulo.valor;
    else
      select d.id, d.valor, d.vencimento, d.status into v_parte from akf_desdobramentos d where d.id = v_parte_id and d.titulo_id = v_titulo.id;
      if not found or v_parte.status <> 'ativo' then
        raise exception 'A parte antecipada do título % não está ativa na AKF.', v_doc;
      end if;
      if v_titulo.cedido or v_titulo.cod_portador = '998' then
        raise exception 'O título % está inteiro na AKF: peça a baixa do título, não da parte.', v_doc;
      end if;
      v_vencimento := v_parte.vencimento;
      v_valor := v_parte.valor;
    end if;
    if v_vencimento >= v_hoje then
      raise exception 'O título % ainda não venceu (%): a baixa do boleto para cartório é só de título vencido.', v_doc, to_char(v_vencimento, 'DD/MM/YYYY');
    end if;

    if v_unidade is null then
      v_unidade := v_titulo.unidade;
      insert into akf_operacoes (numero, tipo, observacao, chave, unidade)
      values (v_numero, 'boleto', nullif(trim(coalesce(p_observacao, '')), ''), p_chave, v_unidade)
      returning id into v_id;
    elsif v_unidade <> v_titulo.unidade then
      raise exception 'Uma solicitação por unidade: o título % é da %, os demais da %.', v_doc,
        case v_titulo.unidade when 'contagem' then 'Filial Contagem' else 'Matriz' end, case v_unidade when 'contagem' then 'Filial Contagem' else 'Matriz' end;
    end if;

    select count(*) into v_aberta from akf_vw_titulos_em_operacao s
     where s.tipo = 'boleto' and s.titulo_id = v_titulo.id and s.parte_id is not distinct from v_parte_id and s.operacao_id is distinct from v_id;
    if v_aberta > 0 then
      raise exception 'O título % já está em outra baixa de boleto em aberto (nº %).', v_doc,
        (select min(s.numero) from akf_vw_titulos_em_operacao s where s.tipo = 'boleto' and s.titulo_id = v_titulo.id and s.parte_id is not distinct from v_parte_id and s.operacao_id is distinct from v_id);
    end if;

    v_ordem := v_ordem + 1;
    insert into akf_operacao_titulos (operacao_id, titulo_id, parte_id, contraparte_id, documento, cliente_nome, vencimento,
                                      valor_titulo, valor_restante, valor_solicitado, parcial, ordem)
    values (v_id, v_titulo.id, v_parte_id, v_titulo.contraparte_id, v_doc, v_titulo.cliente, v_vencimento,
            v_titulo.valor, v_valor, v_valor, v_parte_id is not null, v_ordem);
    v_total := v_total + v_valor;

    insert into interacoes (modulo, contraparte_id, referencia_tabela, referencia_id, canal, tipo, descricao, usuario_id)
    values ('financeiro.akf', v_titulo.contraparte_id, 'rec_titulos', v_titulo.id, 'interno', 'akf_baixa_boleto',
            'Incluído na solicitação de baixa de boleto nº ' || v_numero || case when v_parte_id is not null then ' (parte antecipada)' else '' end
            || ': título não pago, a encaminhar a cartório. O boleto só está baixado quando a AKF confirmar.',
            auth.uid());
  end loop;

  update akf_operacao_titulos t set ordem = n.ordem
    from (select id, row_number() over (order by vencimento, documento) as ordem from akf_operacao_titulos where operacao_id = v_id) n
   where t.id = n.id and t.ordem <> n.ordem;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'itens', v_ordem, 'total', v_total);
end $$;
revoke all on function akf_criar_baixa_boleto(jsonb, text, uuid) from public, anon;
grant execute on function akf_criar_baixa_boleto(jsonb, text, uuid) to authenticated;

-- Atividade (Central de Gestão): as de envio, resposta e conclusão da 0190 já valem para qualquer tipo.
insert into atividade_regras (codigo, nome, area, modulo, fonte, tabela, gatilho, campo, valor, condicao, autor_coluna, descricao, link) values
  ('fin.akf.rascunho_boleto', 'Preparou baixa de boleto à AKF', 'financeiro', 'financeiro.akf', 'auditoria', 'akf_operacoes', 'muda_para', 'status', 'solicitada',
   '{"tipo":"boleto"}', 'solicitada_por', 'Preparou o e-mail de baixa de boleto nº {numero} à AKF', '/financeiro/akf/comunicacoes/{id}')
on conflict (codigo) do nothing;
