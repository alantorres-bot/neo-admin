import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { lerPartes, lerTodasAsPartes } from "@/lib/modulos/financeiro/akf/parcial";
import { descreverAtraso, emCentavos, formatarMoeda, formatarValor } from "@/lib/modulos/financeiro/recebiveis/carteira";
import { sanitizarBusca } from "@/lib/nucleo/erros";
import { formatarData, hojeEmCuiaba } from "@/lib/nucleo/fila";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import {
  abertoNaAkf, clienteSemBoleto, disponivelParaAntecipar, ESTAGIOS_ANTECIPAVEIS, PORTADOR_AKF, vencidoNaAkf, type DadosAkf,
} from "@/supabase/functions/_shared/akf";
import { ROTULO_UNIDADE, type Unidade } from "@/supabase/functions/_shared/cobranca";
import { ListaPartes, TabelaAkf, type LinhaAkf, type LinhaParte } from "./componentes";
import { ROTULO_STATUS_SOLICITACAO, ehStatusSolicitacao } from "@/lib/modulos/financeiro/akf/solicitacao";

export const metadata: Metadata = { title: "AKF" };

const MODULO = "financeiro.akf";
const POR_PAGINA = 50;
const VISOES = ["na_akf", "vencidos", "disponiveis"] as const;
type Visao = (typeof VISOES)[number];
const ROTULO_VISAO: Record<Visao, string> = { na_akf: "Na AKF", vencidos: "Vencidos na AKF", disponiveis: "Disponíveis para antecipar" };
const EXPLICACAO: Record<Visao, string> = {
  na_akf: "Títulos cedidos à AKF e ainda em aberto: portador 998 no Consistem ou marcados à mão. Ficam fora da régua de cobrança de Recebíveis.",
  vencidos: "Títulos na AKF que já passaram do vencimento: o foco da cobrança junto à AKF.",
  disponiveis: "Títulos a vencer, ainda com a Neo, em estágio normal: podem entrar numa antecipação. Clientes \"sem boleto de factoring\" são operados 1 dia após o vencimento, sem boleto.",
};

const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

type LinhaResumo = { id: string; faixa: string; valor: number | string; contraparte_id: string; estagio: string; cedido: boolean; contestado: boolean; cod_portador: string | null; unidade: string };
type LinhaTitulo = {
  id: string; contraparte_id: string; documento: string; parcela: string; vencimento: string; valor: number | string; dias_atraso: number;
  faixa: string; cedido: boolean; cod_portador: string | null; unidade: string;
};

const dados = (l: { estagio: string; faixa: string; cedido: boolean; contestado?: boolean; cod_portador: string | null }): DadosAkf => ({
  estagio: l.estagio, faixa: l.faixa, cedido: l.cedido, contestado: l.contestado, codPortador: l.cod_portador,
});

export default async function PaginaAkf({ searchParams }: PageProps<"/financeiro/akf">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === MODULO);
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro")) notFound();
  const podeOperar = temAcesso(sessao.acesso, "financeiro", "operador");

  const parametros = await searchParams;
  const visaoPedida = primeiro(parametros.visao);
  const visao: Visao = (VISOES as readonly string[]).includes(visaoPedida) ? (visaoPedida as Visao) : "na_akf";
  const unidadePedida = primeiro(parametros.unidade);
  const unidade: Unidade | null = unidadePedida === "matriz" || unidadePedida === "contagem" ? unidadePedida : null;
  const busca = sanitizarBusca(primeiro(parametros.q));
  const localizar = sanitizarBusca(primeiro(parametros.localizar));
  const pagina = Math.max(1, Number.parseInt(primeiro(parametros.pagina), 10) || 1);

  const supabase = await criarClienteServidor();

  // Cada ida ao banco custa a latência da rede (~200 ms com o banco no Canadá): o que não depende de outra leitura sai junto, em
  // 3 ondas. Onda 1: resumo de TODA a carteira em aberto (PostgREST devolve até 1000 por vez), partes antecipadas, configuração e
  // os clientes achados pelas buscas.
  const lerResumo = async () => {
    const linhas: LinhaResumo[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await supabase
        .from("rec_vw_titulos")
        .select("id, faixa, valor, contraparte_id, estagio, cedido, contestado, cod_portador, unidade")
        .neq("faixa", "encerrado")
        .order("id")
        .range(de, de + 999);
      if (error) throw new Error(`Falha ao ler a carteira: ${error.message}`);
      linhas.push(...((data ?? []) as LinhaResumo[]));
      if (!data || data.length < 1000) break;
    }
    return linhas;
  };
  const clientesDaBusca = async (termo: string) => {
    if (!termo) return [] as string[];
    const { data } = await supabase.from("contrapartes").select("id")
      .or(`nome.ilike.%${termo}%,codigo_erp.ilike.%${termo}%,documento.ilike.%${termo}%`).limit(200);
    return (data ?? []).map((c) => c.id as string);
  };
  const lerNomes = async (ids: string[]) => {
    const nomes = new Map<string, string>();
    await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100)).map(async (lote) => {
      const { data } = await supabase.from("contrapartes").select("id, nome").in("id", lote);
      for (const c of data ?? []) nomes.set(c.id as string, c.nome as string);
    }));
    return nomes;
  };
  const [resumoLinhas, partesDoTitulo, { data: partesAtivasBrutas, error: erroPartes }, { data: cfgSemBoleto }, idsClientes, idsLoc] = await Promise.all([
    lerResumo(),
    lerTodasAsPartes(supabase),
    supabase.from("akf_desdobramentos").select("id, titulo_id, valor, vencimento, data_operacao, observacao").eq("status", "ativo").order("vencimento"),
    supabase.from("configuracoes").select("valor").eq("chave", "financeiro.akf.clientes_sem_boleto").maybeSingle(),
    clientesDaBusca(busca),
    clientesDaBusca(localizar),
  ]);
  const dasUnidades = { matriz: 0, contagem: 0 };
  for (const l of resumoLinhas) if (abertoNaAkf(dados(l)) || disponivelParaAntecipar(dados(l))) dasUnidades[l.unidade === "contagem" ? "contagem" : "matriz"]++;
  for (const l of resumoLinhas) if (partesDoTitulo.has(l.id)) dasUnidades[l.unidade === "contagem" ? "contagem" : "matriz"]++;
  const doRecorte = unidade ? resumoLinhas.filter((l) => l.unidade === unidade) : resumoLinhas;
  const soma = (filtro: (l: LinhaResumo) => boolean) => {
    const sel = doRecorte.filter(filtro);
    return { quantidade: sel.length, centavos: sel.reduce((x, l) => x + emCentavos(l.valor), 0) };
  };
  const totais: Record<Visao, { quantidade: number; centavos: number }> = {
    na_akf: soma((l) => abertoNaAkf(dados(l))),
    vencidos: soma((l) => vencidoNaAkf(dados(l))),
    disponiveis: soma((l) => disponivelParaAntecipar(dados(l))),
  };

  // Antecipações parciais (migration 0113): a parte na AKF entra em "Na AKF" (e em "Vencidos" se a parte já venceu) e o que
  // resta com a Neo continua em "Disponíveis", só com o valor restante.
  const hoje = hojeEmCuiaba();
  if (erroPartes) throw new Error(`Falha ao ler as antecipações parciais: ${erroPartes.message}`);
  const titulosAbertos = new Map(doRecorte.map((l) => [l.id, l]));
  const partesAtivas = (partesAtivasBrutas ?? []).filter((d) => titulosAbertos.has(d.titulo_id as string) && partesDoTitulo.has(d.titulo_id as string));
  for (const d of partesAtivas) {
    const centavos = emCentavos(d.valor as number | string);
    totais.na_akf.quantidade++;
    totais.na_akf.centavos += centavos;
    if ((d.vencimento as string) < hoje) {
      totais.vencidos.quantidade++;
      totais.vencidos.centavos += centavos;
    }
  }
  for (const l of doRecorte) {
    const parte = partesDoTitulo.get(l.id);
    if (parte && disponivelParaAntecipar(dados(l))) totais.disponiveis.centavos -= parte.akfCentavos;
  }

  // A vencer na AKF = o que está na AKF (títulos inteiros e partes) menos o que já venceu.
  const aVencerNaAkf = { quantidade: totais.na_akf.quantidade - totais.vencidos.quantidade, centavos: totais.na_akf.centavos - totais.vencidos.centavos };

  const termosSemBoleto = Array.isArray(cfgSemBoleto?.valor) ? (cfgSemBoleto.valor as unknown[]).filter((x): x is string => typeof x === "string") : [];

  // 2) Lista da visão escolhida (as regras de `akf.ts` escritas como filtro), paginada.
  let consulta = supabase
    .from("rec_vw_titulos")
    .select("id, contraparte_id, documento, parcela, vencimento, valor, dias_atraso, faixa, cedido, cod_portador, unidade", { count: "exact" })
    .neq("faixa", "encerrado")
    .order("vencimento")
    .order("documento");
  // "Disponíveis" pagina no banco. "Na AKF" e "Vencidos" misturam títulos inteiros e partes antecipadas: leem tudo (poucos itens) e paginam aqui.
  if (visao === "disponiveis") consulta = consulta.range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  else consulta = consulta.limit(1000);
  if (visao === "disponiveis") {
    consulta = consulta.eq("faixa", "a_vencer").eq("cedido", false).eq("contestado", false).in("estagio", [...ESTAGIOS_ANTECIPAVEIS])
      .or(`cod_portador.is.null,cod_portador.neq.${PORTADOR_AKF}`);
  } else {
    consulta = consulta.or(`cedido.eq.true,cod_portador.eq.${PORTADOR_AKF}`);
    if (visao === "vencidos") consulta = consulta.neq("faixa", "a_vencer");
  }
  if (unidade) consulta = consulta.eq("unidade", unidade);
  if (busca) {
    consulta = idsClientes.length > 0
      ? consulta.or(`documento.ilike.%${busca}%,contraparte_id.in.(${idsClientes.join(",")})`)
      : consulta.ilike("documento", `%${busca}%`);
  }
  // Busca de QUALQUER título em aberto (inclusive vencido e antigo) para antecipar uma parte ou marcá-lo inteiro na AKF.
  const consultaLoc = !localizar ? null : (() => {
    let c = supabase.from("rec_vw_titulos")
      .select("id, contraparte_id, documento, parcela, vencimento, valor, dias_atraso, faixa, cedido, cod_portador, unidade")
      .neq("faixa", "encerrado").order("vencimento", { ascending: false }).limit(30);
    if (unidade) c = c.eq("unidade", unidade);
    return idsLoc.length > 0 ? c.or(`documento.ilike.%${localizar}%,contraparte_id.in.(${idsLoc.join(",")})`) : c.ilike("documento", `%${localizar}%`);
  })();
  // Antecipações parciais ativas, com o título e o cliente (para a lista).
  const idsPartes = [...new Set(partesAtivas.map((d) => d.titulo_id as string))];
  const lerTitulosDasPartes = async () => {
    const m = new Map<string, { documento: string; contraparte_id: string; unidade: string }>();
    await Promise.all(Array.from({ length: Math.ceil(idsPartes.length / 100) }, (_, i) => idsPartes.slice(i * 100, (i + 1) * 100)).map(async (lote) => {
      const { data } = await supabase.from("rec_titulos").select("id, documento, parcela, contraparte_id, unidade").in("id", lote);
      for (const t of data ?? []) m.set(t.id as string, { documento: `${t.documento}${t.parcela !== "1" ? `/${t.parcela}` : ""}`, contraparte_id: t.contraparte_id as string, unidade: t.unidade as string });
    }));
    return m;
  };

  // Onda 2: a lista da visão, a busca de títulos e os títulos das partes antecipadas, ao mesmo tempo.
  const [{ data: titulosBrutos, count, error: erroLista }, resultadoLoc, tituloDaParte] = await Promise.all([
    consulta,
    consultaLoc ?? Promise.resolve(null),
    lerTitulosDasPartes(),
  ]);
  if (erroLista) throw new Error(`Falha ao ler os títulos: ${erroLista.message}`);
  if (resultadoLoc?.error) throw new Error(`Falha ao buscar títulos: ${resultadoLoc.error.message}`);
  const titulos = (titulosBrutos ?? []) as LinhaTitulo[];
  let total = count ?? 0;

  const idsDaPagina = [...new Set(titulos.map((t) => t.contraparte_id))];
  const loc = (resultadoLoc?.data ?? []) as LinhaTitulo[];
  const idsClLoc = [...new Set(loc.map((t) => t.contraparte_id))];
  const idsClientesPartes = [...new Set([...tituloDaParte.values()].map((t) => t.contraparte_id))];

  // Solicitações de antecipação em aberto (rascunho ou solicitada) dos títulos da página: "na solicitação nº N".
  const lerSolicitadas = async (ids: string[]) => {
    const m = new Map<string, { id: string; numero: number; rotulo: string }>();
    if (ids.length === 0) return m;
    const { data } = await supabase.from("akf_vw_titulos_solicitados").select("titulo_id, operacao_id, numero, status").in("titulo_id", ids.slice(0, 200));
    for (const s of data ?? []) {
      const status = String(s.status);
      m.set(s.titulo_id as string, { id: s.operacao_id as string, numero: Number(s.numero), rotulo: ehStatusSolicitacao(status) ? ROTULO_STATUS_SOLICITACAO[status].toLowerCase() : status });
    }
    return m;
  };

  // Onda 3: nomes dos clientes (da lista, da busca e das partes), antecipações parciais e solicitações abertas dos títulos da página e da busca.
  const [nomes, partesDaPagina, nomesLoc, partesLoc, nomesPartes, solicitadas] = await Promise.all([
    lerNomes(idsDaPagina),
    lerPartes(supabase, visao === "disponiveis" ? titulos.map((t) => t.id) : []),
    lerNomes(idsClLoc),
    lerPartes(supabase, loc.map((t) => t.id)),
    lerNomes(idsClientesPartes),
    lerSolicitadas(visao === "disponiveis" ? titulos.map((t) => t.id) : []),
  ]);

  const paraLinha = (t: LinhaTitulo, cliente: string, parte: Awaited<ReturnType<typeof lerPartes>> extends Map<string, infer P> ? P | undefined : never, comSemBoleto: boolean): LinhaAkf => {
    return {
      id: t.id,
      clienteId: t.contraparte_id,
      documento: `${t.documento}${t.parcela !== "1" ? `/${t.parcela}` : ""}`,
      cliente,
      unidade: t.unidade === "contagem" ? "contagem" : "matriz",
      vencimento: formatarData(t.vencimento),
      atraso: descreverAtraso(t.dias_atraso),
      vencido: t.dias_atraso > 0,
      valor: formatarValor(t.valor),
      portador: t.cod_portador ?? "—",
      naAkf: t.cedido || t.cod_portador === PORTADOR_AKF,
      semBoleto: comSemBoleto && clienteSemBoleto(cliente, termosSemBoleto),
      valorReais: Number(t.valor),
      vencimentoIso: t.vencimento,
      restante: parte ? formatarMoeda(parte.restanteCentavos) : null,
      naAkfParcial: parte ? formatarMoeda(parte.akfCentavos) : null,
      solicitacao: solicitadas.get(t.id) ?? null,
    };
  };
  let linhas: LinhaAkf[] = titulos.map((t) => paraLinha(t, nomes.get(t.contraparte_id) ?? "—", partesDaPagina.get(t.id), visao === "disponiveis"));

  const linhasLocalizadas: LinhaAkf[] = loc.map((t) => paraLinha(t, nomesLoc.get(t.contraparte_id) ?? "—", partesLoc.get(t.id), false));

  const linhasPartes: LinhaParte[] = partesAtivas.map((d) => {
    const t = tituloDaParte.get(d.titulo_id as string);
    const resumoParte = partesDoTitulo.get(d.titulo_id as string);
    return {
      id: d.id as string,
      tituloId: d.titulo_id as string,
      clienteId: t?.contraparte_id,
      documento: t?.documento ?? "—",
      cliente: t ? (nomesPartes.get(t.contraparte_id) ?? "—") : "—",
      unidade: t?.unidade === "contagem" ? "contagem" : "matriz",
      valor: formatarValor(d.valor as number | string),
      vencimento: formatarData(d.vencimento as string),
      vencida: (d.vencimento as string) < hoje,
      dataOperacao: formatarData(d.data_operacao as string),
      restante: resumoParte ? formatarMoeda(resumoParte.restanteCentavos) : "—",
      observacao: (d.observacao as string | null) ?? null,
      vencimentoIso: d.vencimento as string,
      valorReais: Number(d.valor),
    };
  });

  // As partes antecipadas entram nas listas "Na AKF" e "Vencidos na AKF" como títulos normais (valor e vencimento da parte),
  // contadas nos totais, nas quantidades e na paginação.
  if (visao !== "disponiveis") {
    const idsBusca = new Set(idsClientes);
    const termo = busca.toLowerCase();
    const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
    const linhasDasPartes: (LinhaAkf & { ordem: string })[] = [];
    for (const d of partesAtivas) {
      const t = tituloDaParte.get(d.titulo_id as string);
      if (!t) continue;
      if (visao === "vencidos" && (d.vencimento as string) >= hoje) continue;
      if (busca && !(t.documento.toLowerCase().includes(termo) || idsBusca.has(t.contraparte_id))) continue;
      const atraso = Math.max(diasEntre(hoje, d.vencimento as string), 0);
      const resumoParte = partesDoTitulo.get(d.titulo_id as string);
      linhasDasPartes.push({
        id: d.id as string,
        parteId: d.id as string,
        tituloId: d.titulo_id as string,
        clienteId: t.contraparte_id,
        documento: t.documento,
        cliente: nomesPartes.get(t.contraparte_id) ?? "—",
        unidade: t.unidade === "contagem" ? "contagem" : "matriz",
        vencimento: formatarData(d.vencimento as string),
        atraso: descreverAtraso(atraso),
        vencido: atraso > 0,
        valor: formatarValor(d.valor as number | string),
        portador: "parte",
        naAkf: true,
        semBoleto: false,
        valorReais: Number(d.valor),
        vencimentoIso: d.vencimento as string,
        restante: null,
        naAkfParcial: resumoParte ? `resta ${formatarMoeda(resumoParte.restanteCentavos)} com a Neo` : null,
        ordem: `${d.vencimento as string}|${t.documento}`,
      });
    }
    const todas = [...linhas.map((l) => ({ ...l, ordem: `${l.vencimentoIso}|${l.documento}` })), ...linhasDasPartes].sort((a, b) => a.ordem.localeCompare(b.ordem));
    total = todas.length;
    linhas = todas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map(({ ordem, ...resto }) => { void ordem; return resto; });
  }
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  const href = (extra: { visao?: Visao; unidade?: Unidade | null; pagina?: number }) => {
    const qs = new URLSearchParams();
    const v = extra.visao ?? visao;
    const u = extra.unidade === undefined ? unidade : extra.unidade;
    if (v !== "na_akf") qs.set("visao", v);
    if (u) qs.set("unidade", u);
    if (busca && extra.visao === undefined) qs.set("q", busca);
    if (extra.pagina && extra.pagina > 1) qs.set("pagina", String(extra.pagina));
    const texto = qs.toString();
    return `/financeiro/akf${texto ? `?${texto}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">AKF</h1>
          <div className="flex flex-wrap gap-2">
            {podeOperar && <Button size="sm" render={<Link href="/financeiro/akf/solicitar" />}>Solicitar antecipação</Button>}
            {podeOperar && <Button variant="outline" size="sm" render={<Link href="/financeiro/akf/prorrogar" />}>Solicitar prorrogação</Button>}
            {podeOperar && <Button variant="outline" size="sm" render={<Link href="/financeiro/akf/baixar-boleto" />}>Solicitar baixa de boleto</Button>}
            {podeOperar && <Button variant="outline" size="sm" render={<Link href="/financeiro/akf/recebimentos" />}>Recebimentos e repasses</Button>}
            <Button variant="outline" size="sm" render={<Link href="/financeiro/akf/comunicacoes" />}>Comunicações</Button>
            <Button variant="outline" size="sm" render={<Link href="/financeiro/akf/conferencia" />}>Conferir com a planilha da AKF</Button>
            <Button variant="outline" size="sm" render={<Link href="/financeiro/recebiveis/clientes" />}>Clientes e contatos</Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Títulos da Neo Formas cedidos à AKF Securitizadora (portador {PORTADOR_AKF} no Consistem) e títulos que ainda podem ser antecipados.
          A Carteira vem de Recebíveis: aqui só se separa o que está com a AKF.
        </p>
      </div>

      <nav aria-label="Unidade" className="flex flex-wrap gap-px overflow-hidden rounded-[3px] border border-grade bg-grade sm:w-fit">
        {([
          { u: null as Unidade | null, rotulo: "Todas as unidades", quantidade: dasUnidades.matriz + dasUnidades.contagem },
          { u: "matriz" as Unidade | null, rotulo: ROTULO_UNIDADE.matriz, quantidade: dasUnidades.matriz },
          { u: "contagem" as Unidade | null, rotulo: ROTULO_UNIDADE.contagem, quantidade: dasUnidades.contagem },
        ]).map((o) => {
          const ativa = o.u === unidade;
          return (
            <Link key={o.u ?? "todas"} href={href({ unidade: o.u, pagina: 1 })} aria-current={ativa ? "page" : undefined} className={`min-w-44 px-4 py-2 ${ativa ? "border-b-2 border-marca bg-white" : "bg-cabecalho hover:bg-white"}`}>
              <span className={`flex items-center justify-between gap-3 text-[13px] ${ativa ? "font-bold" : ""}`}>
                {o.rotulo}
                <span className="rounded-[3px] bg-white px-1.5 text-[11px] font-bold tabular-nums ring-1 ring-grade" title="Títulos na AKF ou disponíveis para antecipar">{o.quantidade}</span>
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card size="sm">
          <CardHeader><CardDescription>Na AKF{unidade ? ` — ${ROTULO_UNIDADE[unidade]}` : ""}</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(totais.na_akf.centavos)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">{totais.na_akf.quantidade} títulos em aberto</CardContent>
        </Card>
        <Card size="sm">
          <CardHeader><CardDescription>A vencer na AKF</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(aVencerNaAkf.centavos)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">{aVencerNaAkf.quantidade} títulos · {totais.na_akf.centavos > 0 ? Math.round((aVencerNaAkf.centavos / totais.na_akf.centavos) * 100) : 0}% do que está na AKF</CardContent>
        </Card>
        <Card size="sm">
          <CardHeader><CardDescription>Vencidos na AKF</CardDescription><CardTitle className="text-xl tabular-nums text-red-700">{formatarMoeda(totais.vencidos.centavos)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">{totais.vencidos.quantidade} títulos · {totais.na_akf.centavos > 0 ? Math.round((totais.vencidos.centavos / totais.na_akf.centavos) * 100) : 0}% do que está na AKF</CardContent>
        </Card>
        <Card size="sm">
          <CardHeader><CardDescription>Disponíveis para antecipar</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(totais.disponiveis.centavos)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">{totais.disponiveis.quantidade} títulos a vencer, ainda com a Neo</CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold">Antecipar um título (parcial ou inteiro)</h2>
          <p className="text-xs text-muted-foreground">
            Procure qualquer título em aberto, inclusive vencido e antigo, pelo documento, código ou nome do cliente. Em cada resultado: <strong>Antecipar parte</strong> (valor e vencimento da parte na AKF) ou marque e use <strong>Marcar como na AKF</strong> para o título inteiro.
          </p>
        </div>
        <form method="get" className="flex flex-wrap items-center gap-2" role="search">
          {unidade && <input type="hidden" name="unidade" value={unidade} />}
          {visao !== "na_akf" && <input type="hidden" name="visao" value={visao} />}
          <Input name="localizar" defaultValue={localizar} placeholder="Documento, código ou cliente" aria-label="Localizar título para antecipar" className="w-72" />
          <Button type="submit">Localizar</Button>
          {localizar && <Button variant="ghost" render={<Link href={href({ pagina: 1 })} />}>Limpar</Button>}
        </form>
        {localizar && (
          linhasLocalizadas.length === 0
            ? <p className="rounded-[3px] border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum título em aberto encontrado para &quot;{localizar}&quot;.</p>
            : (
              <>
                <TabelaAkf key={`loc-${localizar}-${linhasLocalizadas.map((l) => l.id + l.restante).join(",")}`} linhas={linhasLocalizadas} podeOperar={podeOperar} acao="marcar" />
                {linhasLocalizadas.length === 30 && <p className="text-xs text-muted-foreground">Mostrando os 30 mais recentes: refine a busca para ver outros.</p>}
              </>
            )
        )}
      </section>

      {visao === "disponiveis" && linhasPartes.length > 0 && (
        <section className="space-y-2">
          <div>
            <h2 className="text-base font-bold">Antecipações parciais na AKF ({linhasPartes.length})</h2>
            <p className="text-xs text-muted-foreground">
              Títulos antecipados só em parte. O Consistem continua com o título inteiro; aqui a parte na AKF (com o vencimento dela) conta em &quot;Na AKF&quot; e o que resta com a Neo continua em &quot;Disponíveis para antecipar&quot;, com o valor restante.
            </p>
          </div>
          <ListaPartes partes={linhasPartes} podeOperar={podeOperar} />
        </section>
      )}

      <section className="space-y-3">
        <nav aria-label="Visão" className="flex flex-wrap gap-px overflow-hidden rounded-[3px] border border-grade bg-grade">
          {VISOES.map((v) => {
            const ativa = v === visao;
            return (
              <Link key={v} href={href({ visao: v, pagina: 1 })} aria-current={ativa ? "page" : undefined} className={`min-w-44 flex-1 px-3 py-1.5 ${ativa ? "border-b-2 border-marca bg-white" : "bg-cabecalho hover:bg-white"}`}>
                <span className={`flex items-center justify-between gap-2 text-[12px] ${ativa ? "font-bold" : ""}`}>
                  {ROTULO_VISAO[v]}
                  <span className="rounded-[3px] bg-white px-1.5 text-[11px] font-bold tabular-nums ring-1 ring-grade">{totais[v].quantidade}</span>
                </span>
                <span className="block text-[11px] tabular-nums text-muted-foreground">{formatarMoeda(totais[v].centavos)}</span>
              </Link>
            );
          })}
        </nav>
        <p className="text-[12px] text-muted-foreground">{EXPLICACAO[visao]}</p>

        <form method="get" className="flex flex-wrap items-center gap-2" role="search">
          {visao !== "na_akf" && <input type="hidden" name="visao" value={visao} />}
          {unidade && <input type="hidden" name="unidade" value={unidade} />}
          <Input name="q" defaultValue={busca} placeholder="Cliente, código ou documento" aria-label="Buscar" className="w-64" />
          <Button type="submit" variant="secondary">Filtrar</Button>
          {busca && <Button variant="ghost" render={<Link href={href({ pagina: 1 }).replace(/[?&]q=[^&]*/, "")} />}>Limpar</Button>}
        </form>

        {linhas.length === 0 ? (
          <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">
            {busca ? "Nenhum título encontrado com essa busca." : visao === "disponiveis" ? "Nenhum título disponível para antecipar." : "Nenhum título da AKF em aberto nesta visão."}
          </p>
        ) : (
          <TabelaAkf key={`${visao}-${unidade}-${pagina}-${busca}-${linhas.map((l) => l.id).join(",")}`} linhas={linhas} podeOperar={podeOperar} acao={visao === "disponiveis" ? "marcar" : "retirar"} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{total} {total === 1 ? "título" : "títulos"}{busca ? " na busca" : ""}</span>
          {totalPaginas > 1 && (
            <span className="flex items-center gap-2">
              {pagina > 1 && <Button variant="outline" size="sm" render={<Link href={href({ pagina: pagina - 1 })} />}>Anterior</Button>}
              Página {pagina} de {totalPaginas}
              {pagina < totalPaginas && <Button variant="outline" size="sm" render={<Link href={href({ pagina: pagina + 1 })} />}>Próxima</Button>}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
