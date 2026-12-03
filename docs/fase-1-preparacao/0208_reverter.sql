-- Reversão da migration 0208. ABORTA (nada é apagado) se existir qualquer fonte, parâmetro, vínculo, cálculo ou decisão de
-- parâmetro, ou conferência de documento: são evidências (regra global 4). As 27 UFs são estruturais e não impedem a reversão.
-- A extensão btree_gist fica instalada (pode ser usada por outros objetos).
do $$
declare v_dados text;
begin
  select string_agg(format('%s: %s', t, n), ', ') into v_dados from (
    select 'fis_trib_fontes' t, count(*) n from fis_trib_fontes
    union all select 'fis_trib_parametros', count(*) from fis_trib_parametros
    union all select 'fis_trib_parametros_fontes', count(*) from fis_trib_parametros_fontes
    union all select 'fis_difal_calculos', count(*) from fis_difal_calculos
    union all select 'fis_trib_documentos_conferencias', count(*) from fis_trib_documentos_conferencias
    union all select 'fis_decisoes (trib_parametro)', count(*) from fis_decisoes where alvo = 'trib_parametro'
  ) x where n > 0;
  if v_dados is not null then
    raise exception 'Reversão da 0208 recusada: há dados que são evidência (%). Nada foi apagado.', v_dados;
  end if;
  if (select count(*) from fis_trib_ufs) <> 27 then raise exception 'Reversão da 0208 recusada: fis_trib_ufs foi alterada.'; end if;

  drop function fis_difal_calculo_integro(uuid);
  drop function fis_difal_calculo_registrar(jsonb);
  drop function fis_trib_parametro_validar(uuid, uuid, text);
  drop function fis_trib_parametro_status(uuid, fis_trib_status, text);
  drop function fis_trib_parametro_registrar(jsonb);
  drop function fis_trib_fonte_registrar(jsonb);
  drop function fis_difal_hash(fis_difal_calculos);
  drop table fis_difal_calculos;
  drop function fis_difal_calculos_conferir();
  drop function fis_difal_montar(text, jsonb);
  drop function fis_trib_parametro_json(fis_trib_parametros);
  drop function fis_trib_vigente(text, text, text, date, boolean);
  drop function fis_difal_calcular(bigint, numeric, numeric, numeric, text, boolean);
  drop trigger trg_fis_documentos_trib_em_uso on fis_documentos;
  drop function fis_trib_documento_em_uso();
  drop table fis_trib_parametros_fontes;
  drop table fis_trib_parametros;
  drop function fis_trib_parametro_tem_fonte();
  drop function fis_trib_parametros_regras();
  drop function fis_trib_decisao_nesta_transacao(uuid, text);
  drop type fis_trib_status;
  drop function fis_trib_documento_pendencia(uuid);
  drop function fis_trib_documento_conferir(uuid, text, bigint, uuid, text, timestamptz);
  drop function fis_trib_documento_objeto(uuid);
  drop function fis_trib_objeto_atual(text);
  drop table fis_trib_documentos_conferencias;
  drop table fis_trib_fontes;
  drop table fis_trib_ufs;
end $$;
