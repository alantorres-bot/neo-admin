# Fiscal > DIFAL: base tributária (Central de Inteligência Tributária)

Planejamento: `docs/planejamento-central-inteligencia-tributaria.md`.
Fase 0: `docs/fase-0-*.md`, com o painel em `docs/fase-0-painel-pendencias.md`.

**Esta especificação cobre só a Fase 1:** base tributária, motor e cálculo com snapshot.

## Decisões registradas

| Código | Decisão | Aprovada por | Data | Observação |
|---|---|---|---|---|
| **D-1** | **O Neo Admin é o dono dos parâmetros tributários e do motor de DIFAL.** A Vigilância Fiscal será **consumidora** dos parâmetros validados, por API versionada (fase futura; nada muda nela agora). O **Consistem** é a fonte operacional das NF-e de saída e dos XMLs autorizados. A **validação tributária é exclusiva do contador autorizado** (papel `contador` em `fis_membros`), com evidência documental ou fonte oficial. A **GNRE** começa como fluxo assistido, sem emissão automática nem certificado instalado | Alan | 02/12/2026 | Autoriza só a implantação estrutural da Fase 1 no Neo Admin. **Não autoriza** mudar a Vigilância, publicar, executar em produção nem validar parâmetro automaticamente |

Decisões ainda abertas (D-2 a D-11): `docs/fase-0-pendencias-e-decisoes.md` §3.

## Banco (migration 0208)

| Objeto | Para quê |
|---|---|
| `fis_trib_ufs` | As 27 UFs (nome e código IBGE). Nenhum dado tributário é carregado |
| `fis_trib_fontes` | Lei, decreto, convênio, portal, parecer ou resposta do contador; `texto_oficial` indica leitura no diário oficial; `documento_id` aponta a cópia em `fis_documentos` |
| `fis_trib_parametros` | Por UF e vigência: `aliquota_interna`, `fcp` (com `ncm_prefixo` opcional; o mais específico vence), `metodo_calculo` (M1, M2 ou M3) e `fcp_no_divisor`. Situações: `pesquisada`, `pendente`, `controvertida`, `validada`, `revogada` |
| `fis_trib_parametros_fontes` | Fontes de cada parâmetro (pesquisa ou validação) |
| `fis_difal_calculos` | Cada cálculo, com a entrada, o snapshot dos parâmetros, o resultado e a versão do motor. Imutável |

**Regras garantidas no banco**, valendo também para o service role:
- Parâmetro novo nasce `pesquisada`, `pendente` ou `controvertida`, e sempre com pelo menos uma fonte.
- `validada` só por `fis_trib_parametro_validar`, que exige:
  - papel `contador`;
  - fonte com documento anexado ou texto oficial;
  - evidência descrita;
  - nenhum outro validado com vigência sobreposta.

  Nem admin nem revisor validam.
- Parâmetro validado não muda de valor. Para corrigir, revoga-se o antigo (revisor, contador ou admin) e cadastra-se um novo
  (`substitui_id`).
- Nada é apagado. A auditoria (`fn_auditoria`) registra quem cadastrou, alterou e validou, e cada passo vai para `fis_decisoes`
  (alvo `trib_parametro`).
- O banco decide se o cálculo é provisório: basta um parâmetro do snapshot não estar validado. Cálculo com contexto `nfe` exige
  todos validados, e o snapshot precisa conferir com a situação atual dos parâmetros.
- **RLS:** leitura para quem tem acesso ao Fiscal; nenhuma escrita direta, tudo passa pelas funções (`fis_trib_fonte_registrar`,
  `fis_trib_parametro_registrar`, `fis_trib_parametro_status`, `fis_trib_parametro_validar`, `fis_difal_calculo_registrar`).
- **Reversão:** `docs/fase-1-preparacao/0208_reverter.sql`. Só vale enquanto não houver dado real, porque registros de prova não se
  apagam.

## Código (`lib/modulos/fiscal/difal/`)

| Arquivo | Papel |
|---|---|
| `motor.ts` | M1, M2 e M3 (fórmulas no cabeçalho do arquivo); conta exata e arredondamento meio para cima no fim; M2 recusado sobre NF emitida |
| `parametros.ts` | Parâmetro vigente, cálculo com parâmetros (sem validação completa, só simulação) e snapshot; adaptadores do banco (`parametroDaLinha`, `registroDoCalculo`) |
| `auditoria-nfe.ts`, `recuperacao.ts`, `sped-fluxo.ts` | Preparados para F3 e F6. Sem tela e sem tabela; **não estão em uso** |

## Testes

- `lib/modulos/fiscal/difal/*.test.ts`: motor com o exemplo de referência exato, parâmetros, auditoria, recuperação e SPED.
- `tests/db/fis-difal-parametros.test.ts`: regras do banco, papéis, RLS, ponta a ponta (banco → motor → cálculo gravado) e
  reversão.

## Fora desta fase

Telas, carga de parâmetros reais, F2 (ingestão de NF-e), F3, F4 (simulador), F5, F6 e a API para a Vigilância.
