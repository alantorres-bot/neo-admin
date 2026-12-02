-- Reversão da migration 0208 (só enquanto não houver parâmetro validado nem cálculo gravado em produção;
-- depois disso, registros de prova não são apagados — regra global 4).
drop function if exists fis_difal_calculo_registrar(jsonb);
drop function if exists fis_trib_parametro_validar(uuid, uuid, text);
drop function if exists fis_trib_parametro_status(uuid, fis_trib_status, text);
drop function if exists fis_trib_parametro_registrar(jsonb);
drop function if exists fis_trib_fonte_registrar(jsonb);
drop table if exists fis_difal_calculos;
drop table if exists fis_trib_parametros_fontes;
drop table if exists fis_trib_parametros;
drop function if exists fis_trib_parametros_regras();
drop type if exists fis_trib_status;
drop table if exists fis_trib_fontes;
drop table if exists fis_trib_ufs;
